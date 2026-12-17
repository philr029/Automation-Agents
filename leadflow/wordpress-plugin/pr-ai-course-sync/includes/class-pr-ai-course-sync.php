<?php
/**
 * Course Sync: a `prai_course` post type kept in step with `catalog/courses`.
 *
 * Safety rules
 *  - Only posts this plugin created (meta `_prai_managed`) are ever touched.
 *  - A title or body an editor changed in WordPress is left alone unless "Overwrite manual edits" is on.
 *  - A course that is no longer published on the platform is set to draft, never deleted.
 *  - When the platform cannot be reached, or its answer is stale or empty, nothing changes at all.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Course_Sync extends PRAI_Connect_Addon {
	const TYPE  = 'prai_course';
	const ROUTE = 'catalog/courses';
	/** Platform fields stored as post meta `_prai_<field>` and refreshed on every sync. */
	const META  = array( 'code' => 'Course code', 'qualification' => 'Qualification', 'accreditation' => 'Accreditation', 'duration' => 'Duration (days)', 'delivery' => 'Delivery', 'category' => 'Category', 'entry_requirements' => 'Entry requirements', 'outcomes' => 'What you will learn' );

	protected $slug       = 'pr-ai-course-sync';
	protected $version    = PRAI_COURSE_SYNC_VERSION;
	protected $name       = 'PR AI Course Sync';
	protected $capability = 'catalog';

	protected function fields() {
		return array(
			'slug'             => array( 'type' => 'text', 'label' => 'Address of the courses section', 'default' => 'courses', 'description' => 'For example “courses” gives /courses/ and /courses/course-name/.' ),
			'overwrite'        => array( 'type' => 'checkbox', 'label' => 'Overwrite manual edits', 'default' => 0, 'description' => 'Off: a title or body changed in WordPress is kept and the course is counted as skipped. On: the platform text replaces it.' ),
			'show_details'     => array( 'type' => 'checkbox', 'label' => 'Show course details under the body', 'default' => 1, 'description' => 'Adds the details list to each course page automatically. Turn off if you place [prai_course_details] yourself.' ),
			'delete_on_remove' => array( 'type' => 'checkbox', 'label' => 'Delete course pages when this plugin is deleted', 'default' => 0, 'description' => 'Off: course pages are kept when the plugin is deleted.' ),
		);
	}

	protected function boot() {
		add_action( 'init', array( $this, 'register_type' ) );
		add_action( 'prai_course_sync_cron', array( $this, 'cron' ) );
		add_action( 'admin_post_' . $this->action( 'sync' ), array( $this, 'sync_now' ) );
		add_shortcode( 'prai_courses', array( $this, 'shortcode_list' ) );
		add_shortcode( 'prai_course_details', array( $this, 'shortcode_details' ) );
		add_filter( 'the_content', array( $this, 'append_details' ) );
	}

	protected function after_save( $old, $new ) {
		if ( ( $old['slug'] ?? '' ) !== ( $new['slug'] ?? '' ) ) {
			update_option( 'prai_course_sync_flush', 1, false );
		}
	}

	public function register_type() {
		$slug = sanitize_title( (string) $this->setting( 'slug' ) );
		register_post_type(
			self::TYPE,
			array(
				'labels'       => array( 'name' => 'Courses', 'singular_name' => 'Course', 'edit_item' => 'Edit course', 'add_new_item' => 'Add course' ),
				'public'       => true,
				'has_archive'  => true,
				'show_in_rest' => true,
				'menu_icon'    => 'dashicons-welcome-learn-more',
				'supports'     => array( 'title', 'editor', 'excerpt', 'thumbnail', 'revisions' ),
				'rewrite'      => array( 'slug' => '' !== $slug ? $slug : 'courses' ),
			)
		);
		if ( get_option( 'prai_course_sync_flush' ) ) {
			delete_option( 'prai_course_sync_flush' );
			flush_rewrite_rules();
		}
	}

	/** Platform text is plain text: escape it, then turn line breaks into paragraphs. */
	private static function body( $text ) {
		return wpautop( esc_html( trim( (string) $text ) ) );
	}

	/** @return WP_Post[] Every post this plugin created, keyed by platform course id. */
	private function managed() {
		$out = array();
		foreach ( get_posts( array( 'post_type' => self::TYPE, 'post_status' => 'any', 'numberposts' => -1, 'meta_key' => '_prai_managed', 'meta_value' => '1' ) ) as $post ) { // phpcs:ignore WordPress.DB.SlowDBQuery
			$out[ (string) get_post_meta( $post->ID, '_prai_course_id', true ) ] = $post;
		}
		return $out;
	}

	/**
	 * Work out what a sync would do, without doing it.
	 *
	 * @return array{ok:bool,error:string,result:array,rows:array<int,array<string,mixed>>}
	 */
	public function plan( $ttl = 300 ) {
		$result = $this->fetch( self::ROUTE, $ttl );
		$items  = is_array( $result['data']['items'] ?? null ) ? $result['data']['items'] : null;
		$plan   = array( 'ok' => false, 'error' => '', 'result' => $result, 'rows' => array() );
		if ( $result['stale'] || null === $items ) {
			$plan['error'] = 'The platform could not be asked for the current courses' . ( '' !== $result['error'] ? ' (' . $result['error'] . ')' : '' ) . '. Nothing was changed.';
			return $plan;
		}
		if ( empty( $items ) ) {
			$plan['error'] = 'The platform returned no published courses. To be safe nothing was changed; set course pages to draft by hand if that is intended.';
			return $plan;
		}
		$plan['ok'] = true;
		$managed    = $this->managed();
		$overwrite  = ! empty( $this->setting( 'overwrite' ) );
		$seen       = array();
		foreach ( $items as $item ) {
			$id    = is_array( $item ) ? sanitize_text_field( (string) ( $item['id'] ?? '' ) ) : '';
			$title = is_array( $item ) ? sanitize_text_field( (string) ( $item['title'] ?? '' ) ) : '';
			if ( '' === $id || '' === $title || isset( $seen[ $id ] ) ) {
				continue;
			}
			$seen[ $id ] = true;
			$row         = array( 'course_id' => $id, 'title' => $title, 'item' => $item, 'post_id' => 0, 'action' => 'create', 'write' => array( 'post_title', 'post_content' ), 'skipped' => array(), 'republish' => false );
			if ( isset( $managed[ $id ] ) ) {
				$post           = $managed[ $id ];
				$row['post_id'] = $post->ID;
				$row['write']   = array();
				foreach ( array( 'post_title' => $title, 'post_content' => self::body( $item['summary'] ?? '' ) ) as $field => $incoming ) {
					$edited = md5( (string) $post->$field ) !== (string) get_post_meta( $post->ID, '_prai_hash_' . $field, true );
					if ( trim( (string) $post->$field ) === trim( $incoming ) ) {
						continue;
					}
					if ( $edited && ! $overwrite ) {
						$row['skipped'][] = $field;
					} else {
						$row['write'][] = $field;
					}
				}
				// Only a course this plugin drafted comes back automatically; a page an editor unpublished stays as it is.
				$row['republish'] = 'draft' === $post->post_status && '' !== (string) get_post_meta( $post->ID, '_prai_removed', true );
				$row['action']    = ( $row['write'] || $row['republish'] ) ? 'update' : ( $row['skipped'] ? 'skip' : 'unchanged' );
			}
			$plan['rows'][] = $row;
		}
		foreach ( $managed as $id => $post ) {
			if ( ! isset( $seen[ $id ] ) && 'publish' === $post->post_status ) {
				$plan['rows'][] = array( 'course_id' => $id, 'title' => $post->post_title, 'item' => null, 'post_id' => $post->ID, 'action' => 'draft', 'write' => array(), 'skipped' => array(), 'republish' => false );
			}
		}
		return $plan;
	}

	/** Apply a plan. Returns the counts, which are also stored for the settings page. */
	public function apply( $plan ) {
		$counts = array( 'at' => time(), 'ok' => $plan['ok'], 'error' => $plan['error'], 'created' => 0, 'updated' => 0, 'skipped' => 0, 'drafted' => 0, 'unchanged' => 0 );
		foreach ( $plan['ok'] ? $plan['rows'] : array() as $row ) {
			$post_id = (int) $row['post_id'];
			if ( 'draft' === $row['action'] ) {
				wp_update_post( array( 'ID' => $post_id, 'post_status' => 'draft' ) );
				update_post_meta( $post_id, '_prai_removed', time() );
				++$counts['drafted'];
				continue;
			}
			$item = $row['item'];
			$data = array( 'post_type' => self::TYPE );
			if ( in_array( 'post_title', $row['write'], true ) ) {
				$data['post_title'] = $row['title'];
			}
			if ( in_array( 'post_content', $row['write'], true ) ) {
				$data['post_content'] = self::body( $item['summary'] ?? '' );
			}
			if ( 'create' === $row['action'] ) {
				$post_id = (int) wp_insert_post( array_merge( $data, array( 'post_status' => 'publish' ) ) );
				if ( ! $post_id ) {
					continue;
				}
				update_post_meta( $post_id, '_prai_managed', '1' );
				update_post_meta( $post_id, '_prai_course_id', $row['course_id'] );
				++$counts['created'];
			} elseif ( 'update' === $row['action'] ) {
				if ( $row['republish'] ) {
					$data['post_status'] = 'publish';
					delete_post_meta( $post_id, '_prai_removed' );
				}
				wp_update_post( array_merge( $data, array( 'ID' => $post_id ) ) );
				++$counts['updated'];
			} else {
				++$counts[ 'skip' === $row['action'] ? 'skipped' : 'unchanged' ];
			}
			if ( $row['skipped'] && 'skip' !== $row['action'] ) {
				++$counts['skipped'];
			}
			// Remember what was written, as WordPress stored it, so a later manual edit can be recognised.
			$saved = get_post( $post_id );
			foreach ( $row['write'] as $field ) {
				update_post_meta( $post_id, '_prai_hash_' . $field, md5( (string) $saved->$field ) );
			}
			foreach ( array_keys( self::META ) as $field ) {
				$value = isset( $item[ $field ] ) && is_scalar( $item[ $field ] ) ? sanitize_textarea_field( (string) $item[ $field ] ) : '';
				if ( '' === $value ) {
					delete_post_meta( $post_id, '_prai_' . $field );
				} else {
					update_post_meta( $post_id, '_prai_' . $field, $value );
				}
			}
		}
		update_option( 'prai_course_sync_last', $counts, false );
		return $counts;
	}

	public function cron() {
		$this->apply( $this->plan( 300 ) );
	}

	public function sync_now() {
		$this->guard( $this->action( 'sync' ) );
		$c = $this->apply( $this->plan( 30 ) );
		$this->done( $c['ok'] ? sprintf( 'Sync finished: %1$d created, %2$d updated, %3$d skipped because of manual edits, %4$d set to draft, %5$d unchanged.', $c['created'], $c['updated'], $c['skipped'], $c['drafted'], $c['unchanged'] ) : $c['error'], $c['ok'] ? 'success' : 'warning' );
	}

	protected function render_extra() {
		$plan = $this->plan( 300 );
		$last = get_option( 'prai_course_sync_last', array() );
		$text = array( 'create' => 'Create a new course page', 'update' => 'Update', 'skip' => 'Skip: edited in WordPress', 'draft' => 'Set to draft: no longer published on the platform' );
		$name = array( 'post_title' => 'title', 'post_content' => 'body' );
		echo '<h2>' . esc_html( 'Last sync' ) . '</h2><p>';
		if ( ! is_array( $last ) || empty( $last['at'] ) ) {
			echo esc_html( 'No sync has run yet.' );
		} elseif ( empty( $last['ok'] ) ) {
			echo esc_html( human_time_diff( (int) $last['at'] ) . ' ago: ' . (string) $last['error'] );
		} else {
			echo esc_html( sprintf( '%1$s ago: %2$d created, %3$d updated, %4$d skipped because of manual edits, %5$d set to draft, %6$d unchanged.', human_time_diff( (int) $last['at'] ), $last['created'], $last['updated'], $last['skipped'], $last['drafted'], $last['unchanged'] ) );
		}
		echo '</p><h2>' . esc_html( 'What the next sync would change' ) . '</h2>';
		if ( ! $plan['ok'] ) {
			$age = empty( $plan['result']['fetched_at'] ) ? 'No copy of the course list is held.' : 'The copy held is ' . human_time_diff( (int) $plan['result']['fetched_at'] ) . ' old.';
			echo '<div class="notice notice-warning inline"><p>' . esc_html( $plan['error'] . ' ' . $age . ' Existing course pages stay as they are.' ) . '</p></div>';
		} else {
			$rows = array_filter( $plan['rows'], static function ( $row ) { return 'unchanged' !== $row['action']; } );
			echo '<p>' . esc_html( sprintf( '%1$d course(s) published on the platform; %2$d would change.', count( $plan['rows'] ) - count( array_filter( $plan['rows'], static function ( $row ) { return 'draft' === $row['action']; } ) ), count( $rows ) ) ) . '</p>';
			if ( $rows ) {
				echo '<table class="widefat striped" style="max-width:820px"><thead><tr><th>' . esc_html( 'Course' ) . '</th><th>' . esc_html( 'Change' ) . '</th><th>' . esc_html( 'Detail' ) . '</th></tr></thead><tbody>';
				foreach ( $rows as $row ) {
					$detail = array();
					foreach ( $row['write'] as $field ) {
						$detail[] = 'writes the ' . $name[ $field ];
					}
					foreach ( $row['skipped'] as $field ) {
						$detail[] = 'keeps the edited ' . $name[ $field ];
					}
					if ( $row['republish'] ) {
						$detail[] = 'publishes it again';
					}
					echo '<tr><td>' . esc_html( $row['title'] ) . '</td><td>' . esc_html( $text[ $row['action'] ] ) . '</td><td>' . esc_html( implode( '; ', $detail ) ) . '</td></tr>';
				}
				echo '</tbody></table>';
			}
		}
		echo '<p>';
		$this->button( 'sync', 'Sync now', array(), 'primary' );
		echo '</p><p class="description">' . esc_html( 'Runs automatically every hour. Shortcodes: [prai_courses] lists the courses; [prai_course_details] shows the details of the course being viewed.' ) . '</p>';
	}

	/* ---------- Public output ---------- */

	public function shortcode_list( $atts ) {
		$atts  = shortcode_atts( array( 'category' => '', 'limit' => 100 ), $atts, 'prai_courses' );
		$query = array( 'post_type' => self::TYPE, 'post_status' => 'publish', 'numberposts' => max( 1, min( 500, (int) $atts['limit'] ) ), 'orderby' => 'title', 'order' => 'ASC' );
		if ( '' !== $atts['category'] ) {
			$query['meta_key']   = '_prai_category'; // phpcs:ignore WordPress.DB.SlowDBQuery
			$query['meta_value'] = sanitize_text_field( $atts['category'] ); // phpcs:ignore WordPress.DB.SlowDBQuery
		}
		$posts = get_posts( $query );
		$last  = get_option( 'prai_course_sync_last', array() );
		$out   = '';
		if ( current_user_can( self::CAP ) && is_array( $last ) && ! empty( $last['at'] ) && empty( $last['ok'] ) ) {
			$status = $this->status();
			$out   .= '<p class="prai-stale-note"><em>' . esc_html( 'Administrators only: the last course sync changed nothing because the platform could not be asked. Course information was last refreshed ' . ( $status['last_ok'] ? human_time_diff( $status['last_ok'] ) . ' ago.' : 'never.' ) ) . '</em></p>';
		}
		if ( empty( $posts ) ) {
			return $out . '<p class="prai-courses-empty">' . esc_html( 'No courses are listed at the moment.' ) . '</p>';
		}
		$out .= '<ul class="prai-courses">';
		foreach ( $posts as $post ) {
			$code = (string) get_post_meta( $post->ID, '_prai_code', true );
			$out .= '<li><a href="' . esc_url( get_permalink( $post ) ) . '">' . esc_html( get_the_title( $post ) ) . '</a>' . ( '' !== $code ? ' <span class="prai-course-code">(' . esc_html( $code ) . ')</span>' : '' ) . '</li>';
		}
		return $out . '</ul>';
	}

	public function shortcode_details( $atts ) {
		$atts    = shortcode_atts( array( 'id' => 0 ), $atts, 'prai_course_details' );
		$post_id = (int) $atts['id'] ? (int) $atts['id'] : (int) get_the_ID();
		if ( ! $post_id || self::TYPE !== get_post_type( $post_id ) || 'publish' !== get_post_status( $post_id ) ) {
			return '';
		}
		$out = '';
		foreach ( self::META as $field => $label ) {
			$value = (string) get_post_meta( $post_id, '_prai_' . $field, true );
			if ( '' !== $value ) {
				$out .= '<dt>' . esc_html( $label ) . '</dt><dd>' . nl2br( esc_html( $value ) ) . '</dd>';
			}
		}
		return '' === $out ? '' : '<dl class="prai-course-details">' . $out . '</dl>';
	}

	public function append_details( $content ) {
		if ( ! is_singular( self::TYPE ) || ! in_the_loop() || ! is_main_query() || empty( $this->setting( 'show_details' ) ) || has_shortcode( (string) get_post_field( 'post_content', get_the_ID() ), 'prai_course_details' ) ) {
			return $content;
		}
		return $content . $this->shortcode_details( array() );
	}
}
