<?php
/**
 * Content Sync: writes approved course fields into existing pages and posts, where told to.
 *
 * Safety rules
 *  - Nothing is linked by default, so nothing is written by default.
 *  - A page is written to only after an administrator links it to a course on its edit screen and
 *    names, field by field, where each value goes: a custom field (post meta key) they type, or the
 *    excerpt. The page body is written only when its own separate box is ticked for that page.
 *  - Keys starting with an underscore are refused, so WordPress's and other plugins' internal fields
 *    cannot be targeted.
 *  - Every write first stores the values it replaces (`_prai_content_prev`), so it can be undone.
 *  - A missing course, an empty platform field, or a stale or failed fetch writes nothing.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Content_Sync extends PRAI_Connect_Addon {
	const FIELDS = array( 'title' => 'Title', 'code' => 'Course code', 'summary' => 'Summary', 'outcomes' => 'Outcomes', 'qualification' => 'Qualification', 'accreditation' => 'Accreditation', 'duration' => 'Duration', 'entry_requirements' => 'Entry requirements', 'delivery' => 'Delivery', 'category' => 'Category' );

	protected $slug       = 'pr-ai-content-sync';
	protected $version    = PRAI_CONTENT_SYNC_VERSION;
	protected $name       = 'PR AI Content Sync';
	protected $capability = 'catalog';

	protected function fields() {
		return array(
			'post_types' => array( 'type' => 'text', 'label' => 'Content types that can be linked', 'default' => 'page,post', 'description' => 'Comma-separated post type names.' ),
			'auto'       => array( 'type' => 'checkbox', 'label' => 'Sync linked content every hour', 'default' => 0, 'description' => 'Off: linked content changes only when you select “Sync linked content now”.' ),
		);
	}

	protected function boot() {
		add_action( 'add_meta_boxes', array( $this, 'add_box' ) );
		add_action( 'save_post', array( $this, 'save_box' ) );
		add_action( 'prai_content_sync_cron', array( $this, 'cron' ) );
		add_action( 'admin_post_' . $this->action( 'sync' ), array( $this, 'sync_now' ) );
		add_action( 'admin_post_' . $this->action( 'undo' ), array( $this, 'undo_now' ) );
	}

	private function types() {
		return array_values( array_filter( array_map( 'sanitize_key', explode( ',', (string) $this->setting( 'post_types' ) ) ), 'post_type_exists' ) );
	}

	/** @return array{result:array,items:array<string,array<string,mixed>>} Published courses by id. */
	private function courses( $ttl = 900 ) {
		$result = $this->fetch( 'catalog/courses', $ttl );
		$items  = array();
		foreach ( is_array( $result['data']['items'] ?? null ) ? $result['data']['items'] : array() as $item ) {
			if ( is_array( $item ) && ! empty( $item['id'] ) ) {
				$items[ (string) $item['id'] ] = $item;
			}
		}
		return array( 'result' => $result, 'items' => $items );
	}

	/** @return array{course_id:string,map:array<string,string>,body:bool} */
	private static function link( $post_id ) {
		$link = get_post_meta( $post_id, '_prai_content_link', true );
		$link = is_array( $link ) ? $link : array();
		return array( 'course_id' => (string) ( $link['course_id'] ?? '' ), 'map' => is_array( $link['map'] ?? null ) ? $link['map'] : array(), 'body' => ! empty( $link['body'] ) );
	}

	/** A target is "excerpt" or a custom field name an administrator typed. Internal (underscore) keys are refused. */
	private static function clean_target( $target ) {
		$target = trim( (string) $target );
		return ( 'excerpt' === strtolower( $target ) ) ? 'excerpt' : ( preg_match( '/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/', $target ) && ! is_protected_meta( $target, 'post' ) ? $target : '' );
	}

	/* ---------- Edit screen ---------- */

	public function add_box() {
		if ( current_user_can( self::CAP ) ) {
			add_meta_box( 'prai_content_sync', 'PR AI Content Sync', array( $this, 'render_box' ), $this->types(), 'normal', 'default' );
		}
	}

	public function render_box( $post ) {
		$link    = self::link( $post->ID );
		$courses = $this->courses();
		wp_nonce_field( 'prai_content_box_' . $post->ID, 'prai_content_nonce' );
		echo '<p>' . esc_html( 'Link this content to a course to copy approved course information into it. Nothing is written until you choose a course and at least one destination below.' ) . '</p>';
		echo '<p><label for="prai_content_course"><strong>' . esc_html( 'Course' ) . '</strong></label> <select id="prai_content_course" name="prai_content[course_id]"><option value="">' . esc_html( 'Not linked' ) . '</option>';
		foreach ( $courses['items'] as $id => $item ) {
			echo '<option value="' . esc_attr( $id ) . '" ' . selected( $link['course_id'], $id, false ) . '>' . esc_html( trim( (string) ( $item['code'] ?? '' ) . ' ' . (string) ( $item['title'] ?? '' ) ) ) . '</option>';
		}
		if ( '' !== $link['course_id'] && ! isset( $courses['items'][ $link['course_id'] ] ) ) {
			echo '<option value="' . esc_attr( $link['course_id'] ) . '" selected>' . esc_html( 'Linked course (not in the current published list)' ) . '</option>';
		}
		echo '</select></p><table class="widefat striped"><thead><tr><th>' . esc_html( 'Course field' ) . '</th><th>' . esc_html( 'Write it to' ) . '</th></tr></thead><tbody>';
		foreach ( self::FIELDS as $field => $label ) {
			$id = 'prai_content_map_' . $field;
			echo '<tr><td><label for="' . esc_attr( $id ) . '">' . esc_html( $label ) . '</label></td><td><input type="text" class="regular-text" id="' . esc_attr( $id ) . '" name="prai_content[map][' . esc_attr( $field ) . ']" value="' . esc_attr( (string) ( $link['map'][ $field ] ?? '' ) ) . '" maxlength="64"></td></tr>';
		}
		echo '</tbody></table><p class="description">' . esc_html( 'Leave a row empty to leave that field alone. Type “excerpt” to write to the excerpt, or the name of a custom field. Names starting with an underscore are not accepted.' ) . '</p>';
		echo '<p><label><input type="checkbox" name="prai_content[body]" value="1" ' . checked( $link['body'], true, false ) . '> ' . esc_html( 'Replace the page body with the course summary' ) . '</label></p>';
		echo $this->stale_note( $courses['result'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in stale_note().
	}

	public function save_box( $post_id ) {
		$nonce = isset( $_POST['prai_content_nonce'] ) ? sanitize_text_field( (string) wp_unslash( $_POST['prai_content_nonce'] ) ) : '';
		if ( ! isset( $_POST['prai_content'] ) || ! is_array( $_POST['prai_content'] ) || ( defined( 'DOING_AUTOSAVE' ) && DOING_AUTOSAVE ) || wp_is_post_revision( $post_id ) || ! wp_verify_nonce( $nonce, 'prai_content_box_' . $post_id ) || ! current_user_can( self::CAP ) || ! current_user_can( 'edit_post', $post_id ) ) {
			return;
		}
		$input  = wp_unslash( $_POST['prai_content'] ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- each value is sanitised below.
		$course = sanitize_text_field( is_scalar( $input['course_id'] ?? null ) ? (string) $input['course_id'] : '' );
		$map    = array();
		foreach ( array_keys( self::FIELDS ) as $field ) {
			$target = self::clean_target( is_scalar( $input['map'][ $field ] ?? null ) ? $input['map'][ $field ] : '' );
			if ( '' !== $target && ! in_array( $target, $map, true ) ) {
				$map[ $field ] = $target;
			}
		}
		if ( '' === $course ) {
			delete_post_meta( $post_id, '_prai_content_link' );
		} else {
			update_post_meta( $post_id, '_prai_content_link', array( 'course_id' => $course, 'map' => $map, 'body' => ! empty( $input['body'] ) ) );
		}
	}

	/* ---------- Syncing ---------- */

	private static function current( $post, $target ) {
		if ( 'post_content' === $target ) {
			return (string) $post->post_content;
		}
		if ( 'excerpt' === $target ) {
			return (string) $post->post_excerpt;
		}
		return metadata_exists( 'post', $post->ID, $target ) ? (string) get_post_meta( $post->ID, $target, true ) : null;
	}

	/**
	 * What a sync would write to one post, without writing it.
	 *
	 * @return array{ok:bool,note:string,changes:array<string,array{old:string|null,new:string}>}
	 */
	public function plan( $post_id, $ttl = 900 ) {
		$post    = get_post( $post_id );
		$link    = self::link( $post_id );
		$courses = $this->courses( $ttl );
		$plan    = array( 'ok' => false, 'note' => '', 'changes' => array() );
		if ( ! $post || '' === $link['course_id'] ) {
			$plan['note'] = 'Not linked.';
		} elseif ( $courses['result']['stale'] || null === $courses['result']['data'] ) {
			$plan['note'] = 'The platform could not be asked; nothing would be written.';
		} elseif ( ! isset( $courses['items'][ $link['course_id'] ] ) ) {
			$plan['note'] = 'The linked course is not in the published list; nothing would be written.';
		} else {
			$item    = $courses['items'][ $link['course_id'] ];
			$targets = $link['map'];
			$wanted  = array();
			foreach ( $targets as $field => $target ) {
				$target = self::clean_target( $target );
				if ( '' !== $target && isset( self::FIELDS[ $field ], $item[ $field ] ) && is_scalar( $item[ $field ] ) && '' !== trim( (string) $item[ $field ] ) ) {
					$wanted[ $target ] = sanitize_textarea_field( (string) $item[ $field ] );
				}
			}
			if ( $link['body'] && isset( $item['summary'] ) && is_scalar( $item['summary'] ) && '' !== trim( (string) $item['summary'] ) ) {
				$wanted['post_content'] = wpautop( esc_html( trim( (string) $item['summary'] ) ) );
			}
			foreach ( $wanted as $target => $new ) {
				$old = self::current( $post, $target );
				if ( null === $old || trim( $old ) !== trim( $new ) ) {
					$plan['changes'][ $target ] = array( 'old' => $old, 'new' => $new );
				}
			}
			$plan['ok']   = true;
			$plan['note'] = $plan['changes'] ? '' : 'Up to date.';
		}
		return $plan;
	}

	private static function write( $post_id, $target, $value ) {
		if ( 'post_content' === $target || 'excerpt' === $target ) {
			wp_update_post( array( 'ID' => $post_id, ( 'excerpt' === $target ? 'post_excerpt' : 'post_content' ) => (string) $value ) );
		} elseif ( null === $value ) {
			delete_post_meta( $post_id, $target );
		} else {
			update_post_meta( $post_id, $target, wp_slash( (string) $value ) );
		}
	}

	/** Write one post's planned changes. Returns how many values were written. */
	public function apply( $post_id, $ttl = 900 ) {
		$plan = $this->plan( $post_id, $ttl );
		if ( ! $plan['ok'] || empty( $plan['changes'] ) ) {
			return 0;
		}
		$previous = array();
		foreach ( $plan['changes'] as $target => $change ) {
			$previous[ $target ] = $change['old'];
		}
		// Stored before anything is written, so an interrupted sync can still be undone.
		update_post_meta( $post_id, '_prai_content_prev', wp_slash( array( 'at' => time(), 'values' => $previous ) ) );
		foreach ( $plan['changes'] as $target => $change ) {
			self::write( $post_id, $target, $change['new'] );
		}
		update_post_meta( $post_id, '_prai_content_synced', time() );
		return count( $plan['changes'] );
	}

	/** Put back the values the last sync replaced. Returns how many were restored. */
	public function undo( $post_id ) {
		$previous = get_post_meta( $post_id, '_prai_content_prev', true );
		if ( ! is_array( $previous ) || ! is_array( $previous['values'] ?? null ) ) {
			return 0;
		}
		foreach ( $previous['values'] as $target => $value ) {
			if ( 'post_content' === $target || '' !== self::clean_target( $target ) ) {
				self::write( $post_id, (string) $target, $value );
			}
		}
		delete_post_meta( $post_id, '_prai_content_prev' );
		delete_post_meta( $post_id, '_prai_content_synced' );
		return count( $previous['values'] );
	}

	/** @return int[] Ids of linked posts. */
	private function linked() {
		$types = $this->types();
		return $types ? array_map( 'intval', get_posts( array( 'post_type' => $types, 'post_status' => 'any', 'numberposts' => 500, 'meta_key' => '_prai_content_link', 'fields' => 'ids' ) ) ) : array(); // phpcs:ignore WordPress.DB.SlowDBQuery
	}

	public function sync_all( $ttl ) {
		$written = 0;
		foreach ( $this->linked() as $post_id ) {
			$written += $this->apply( $post_id, $ttl );
		}
		return $written;
	}

	public function cron() {
		if ( ! empty( $this->setting( 'auto' ) ) ) {
			$this->sync_all( 300 );
		}
	}

	public function sync_now() {
		$this->guard( $this->action( 'sync' ) );
		$this->done( sprintf( '%d value(s) written to linked content.', $this->sync_all( 30 ) ) );
	}

	public function undo_now() {
		$this->guard( $this->action( 'undo' ) );
		$post_id = isset( $_POST['post_id'] ) ? (int) $_POST['post_id'] : 0;
		if ( ! $post_id || ! current_user_can( 'edit_post', $post_id ) ) {
			$this->done( 'That content cannot be changed.', 'error' );
		}
		$this->done( sprintf( '%d value(s) restored. Unlink the content, or it will be written again at the next sync.', $this->undo( $post_id ) ) );
	}

	protected function render_extra() {
		$linked = $this->linked();
		$name   = static function ( $target ) {
			return 'post_content' === $target ? 'page body' : ( 'excerpt' === $target ? 'excerpt' : 'custom field “' . $target . '”' );
		};
		echo '<h2>' . esc_html( 'Linked content' ) . '</h2>';
		if ( empty( $linked ) ) {
			echo '<p>' . esc_html( 'Nothing is linked, so nothing is written. To link a page, edit it and use the PR AI Content Sync box.' ) . '</p>';
			return;
		}
		echo '<table class="widefat striped" style="max-width:980px"><thead><tr><th>' . esc_html( 'Content' ) . '</th><th>' . esc_html( 'Last written' ) . '</th><th>' . esc_html( 'What the next sync would write (preview)' ) . '</th><th></th></tr></thead><tbody>';
		foreach ( $linked as $post_id ) {
			$plan   = $this->plan( $post_id );
			$synced = (int) get_post_meta( $post_id, '_prai_content_synced', true );
			echo '<tr><td><a href="' . esc_url( (string) get_edit_post_link( $post_id ) ) . '">' . esc_html( get_the_title( $post_id ) ) . '</a></td><td>' . esc_html( $synced ? human_time_diff( $synced ) . ' ago' : 'Never' ) . '</td><td>';
			echo esc_html( $plan['note'] );
			foreach ( $plan['changes'] as $target => $change ) {
				echo '<div><strong>' . esc_html( $name( $target ) ) . '</strong>: ' . esc_html( null === $change['old'] ? '(not set)' : wp_html_excerpt( wp_strip_all_tags( $change['old'] ), 60, '…' ) ) . ' → ' . esc_html( wp_html_excerpt( wp_strip_all_tags( $change['new'] ), 60, '…' ) ) . '</div>';
			}
			echo '</td><td>';
			if ( is_array( get_post_meta( $post_id, '_prai_content_prev', true ) ) ) {
				$this->button( 'undo', 'Undo last sync', array( 'post_id' => (string) $post_id ) );
			}
			echo '</td></tr>';
		}
		echo '</tbody></table><p>';
		$this->button( 'sync', 'Sync linked content now', array(), 'primary' );
		echo '</p>';
	}
}
