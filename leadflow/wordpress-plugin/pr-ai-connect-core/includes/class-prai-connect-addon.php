<?php
/**
 * Base class for PR AI Connect add-on plugins (since Core 1.1.0).
 *
 * An add-on extends this class, sets its slug, version, name and the platform capability it needs,
 * lists its settings in fields(), and calls init() from the `prai_connect_loaded` action. In return
 * it gets: registration with Core; its own page under Settings (administrators only, nonce-protected,
 * one non-autoloaded option); a Site Health test; an admin notice when the platform does not offer
 * its capability; and helpers that never throw: setting(), fetch(), post(), rate_ok().
 *
 * Names derive from the slug. For `pr-ai-course-sync` the key is `course_sync`, the option is
 * `prai_course_sync_settings`, the status option `prai_course_sync_status`, and every transient
 * starts with `prai_course_sync_`, so an add-on's uninstall.php can remove them by prefix.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

abstract class PRAI_Connect_Addon {
	const CAP = 'manage_options';

	/** @var string Plugin slug, for example "pr-ai-course-sync". */
	protected $slug = '';
	/** @var string */
	protected $version = '';
	/** @var string Name shown to administrators. */
	protected $name = '';
	/** @var string Lowest Core version this add-on works with. */
	protected $min_core = '1.1.0';
	/** @var string Capability the platform must offer in the handshake, or '' for none. */
	protected $capability = '';
	/** @var string The add-on's main plugin file. */
	protected $file = '';
	/** @var array|null */
	private $cache = null;

	public function __construct( $file ) {
		$this->file = (string) $file;
	}

	/**
	 * Declarative settings: key => array( 'type' => checkbox|text|number|select, 'label' => '', 'default' => mixed,
	 * 'description' => '', 'options' => array( value => label ) for select, 'min' / 'max' for number ).
	 *
	 * @return array<string,array<string,mixed>>
	 */
	abstract protected function fields();

	/** Add the add-on's own hooks. Runs only when Core accepts the add-on. */
	protected function boot() {}

	/** Print anything below the settings form (already inside .wrap; administrators only). */
	protected function render_extra() {}

	/** Runs after settings were saved. */
	protected function after_save( $old, $new ) {}

	public function key() {
		return str_replace( '-', '_', (string) preg_replace( '/^pr-ai-/', '', $this->slug ) );
	}

	public function option_name() {
		return 'prai_' . $this->key() . '_settings';
	}

	/** Name of an admin-post action (and its nonce) owned by this add-on. */
	public function action( $name ) {
		return 'prai_' . $this->key() . '_' . $name;
	}

	public function page_url() {
		return admin_url( 'options-general.php?page=' . $this->slug );
	}

	/** Register with Core and hook everything up. Returns false when Core is too old. */
	public function init() {
		if ( ! prai_connect()->register_plugin( $this->slug, $this->version, $this->min_core ) ) {
			return false;
		}
		if ( is_admin() ) {
			add_action( 'admin_menu', array( $this, 'menu' ) );
			add_action( 'admin_post_' . $this->action( 'save' ), array( $this, 'save' ) );
			add_action( 'admin_notices', array( $this, 'capability_notice' ) );
			add_filter( 'plugin_action_links_' . plugin_basename( $this->file ), array( $this, 'action_links' ) );
		}
		add_filter( 'site_status_tests', array( $this, 'register_test' ) );
		$this->boot();
		return true;
	}

	/* ---------- Settings ---------- */

	/** @return array<string,mixed> Saved values over defaults. */
	public function settings() {
		if ( null === $this->cache ) {
			$saved = get_option( $this->option_name(), array() );
			$saved = is_array( $saved ) ? $saved : array();
			$out   = array();
			foreach ( $this->fields() as $key => $field ) {
				$out[ $key ] = array_key_exists( $key, $saved ) ? $saved[ $key ] : ( $field['default'] ?? '' );
			}
			$this->cache = $out;
		}
		return $this->cache;
	}

	public function setting( $key ) {
		$all = $this->settings();
		return $all[ $key ] ?? null;
	}

	public function menu() {
		add_options_page( $this->name, $this->name, self::CAP, $this->slug, array( $this, 'render' ) );
	}

	public function action_links( $links ) {
		array_unshift( $links, sprintf( '<a href="%s">%s</a>', esc_url( $this->page_url() ), esc_html( 'Settings' ) ) );
		return $links;
	}

	/** Capability and nonce check for an admin-post action. Stops the request when either fails. */
	public function guard( $action ) {
		if ( ! current_user_can( self::CAP ) ) {
			wp_die( esc_html( 'You are not allowed to do this.' ), 403 );
		}
		check_admin_referer( $action );
	}

	/** Store a one-off message for this administrator and return to the add-on's settings page. */
	public function done( $message, $type = 'success' ) {
		set_transient( 'prai_' . $this->key() . '_notice_' . get_current_user_id(), array( 'message' => (string) $message, 'type' => $type ), 60 );
		wp_safe_redirect( $this->page_url() );
		exit;
	}

	public function save() {
		$this->guard( $this->action( 'save' ) );
		$old = $this->settings();
		$new = array();
		foreach ( $this->fields() as $key => $field ) {
			$raw  = isset( $_POST['prai'][ $key ] ) ? sanitize_text_field( (string) wp_unslash( $_POST['prai'][ $key ] ) ) : '';
			$type = $field['type'] ?? 'text';
			if ( 'checkbox' === $type ) {
				$new[ $key ] = '' !== $raw ? 1 : 0;
			} elseif ( 'number' === $type ) {
				$value = (int) $raw;
				$value = isset( $field['min'] ) ? max( (int) $field['min'], $value ) : $value;
				$new[ $key ] = isset( $field['max'] ) ? min( (int) $field['max'], $value ) : $value;
			} elseif ( 'select' === $type ) {
				$new[ $key ] = array_key_exists( $raw, (array) ( $field['options'] ?? array() ) ) ? $raw : ( $field['default'] ?? '' );
			} else {
				$new[ $key ] = substr( $raw, 0, 500 );
			}
		}
		update_option( $this->option_name(), $new, false );
		$this->cache = null;
		$this->after_save( $old, $new );
		$this->done( 'Settings saved.' );
	}

	/** Print a one-button form that posts to one of this add-on's admin-post actions. */
	public function button( $name, $label, $hidden = array(), $class = 'secondary' ) {
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="display:inline-block;margin:0 8px 8px 0">';
		echo '<input type="hidden" name="action" value="' . esc_attr( $this->action( $name ) ) . '">';
		foreach ( $hidden as $field => $value ) {
			echo '<input type="hidden" name="' . esc_attr( $field ) . '" value="' . esc_attr( $value ) . '">';
		}
		wp_nonce_field( $this->action( $name ) );
		submit_button( $label, $class, 'submit', false );
		echo '</form>';
	}

	public function render() {
		if ( ! current_user_can( self::CAP ) ) {
			return;
		}
		$core   = prai_connect();
		$status = $this->status();
		$values = $this->settings();
		$notice = get_transient( 'prai_' . $this->key() . '_notice_' . get_current_user_id() );
		delete_transient( 'prai_' . $this->key() . '_notice_' . get_current_user_id() );
		$state  = get_option( 'prai_connect_state', array() );
		?>
		<div class="wrap">
			<h1><?php echo esc_html( $this->name ); ?></h1>
			<?php if ( is_array( $notice ) ) : ?>
				<div class="notice notice-<?php echo esc_attr( in_array( $notice['type'], array( 'success', 'warning', 'error' ), true ) ? $notice['type'] : 'info' ); ?>"><p><?php echo esc_html( (string) $notice['message'] ); ?></p></div>
			<?php endif; ?>
			<table class="widefat striped" style="max-width:820px">
				<tbody>
					<tr><th scope="row" style="width:220px"><?php echo esc_html( 'Connection' ); ?></th><td><?php echo esc_html( ! $core->is_configured() ? 'Not configured. Open Settings → PR AI Connect.' : ( is_array( $state ) && ! empty( $state['ok'] ) ? 'Connected.' : 'The last connection check failed.' ) ); ?></td></tr>
					<?php if ( '' !== $this->capability ) : ?>
						<tr><th scope="row"><?php echo esc_html( 'Platform feature' ); ?></th><td><code><?php echo esc_html( $this->capability ); ?></code> <?php echo esc_html( $core->has_capability( $this->capability ) ? 'is offered to this site.' : 'is not offered to this site.' ); ?></td></tr>
					<?php endif; ?>
					<tr><th scope="row"><?php echo esc_html( 'Last successful request' ); ?></th><td><?php echo esc_html( empty( $status['last_ok'] ) ? 'None yet' : human_time_diff( (int) $status['last_ok'] ) . ' ago' ); ?></td></tr>
					<?php if ( ! empty( $status['stale_since'] ) ) : ?>
						<tr><th scope="row"><?php echo esc_html( 'Current problem' ); ?></th><td><?php echo esc_html( (string) $status['last_error'] . ' — for ' . human_time_diff( (int) $status['stale_since'] ) ); ?></td></tr>
					<?php endif; ?>
				</tbody>
			</table>
			<h2><?php echo esc_html( 'Settings' ); ?></h2>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<input type="hidden" name="action" value="<?php echo esc_attr( $this->action( 'save' ) ); ?>"><?php wp_nonce_field( $this->action( 'save' ) ); ?>
				<table class="form-table" role="presentation">
				<?php foreach ( $this->fields() as $key => $field ) : ?>
					<?php
					$id    = 'prai_' . $key;
					$name  = 'prai[' . $key . ']';
					$type  = $field['type'] ?? 'text';
					$value = $values[ $key ];
					?>
					<tr><th scope="row"><label for="<?php echo esc_attr( $id ); ?>"><?php echo esc_html( (string) ( $field['label'] ?? $key ) ); ?></label></th><td>
						<?php if ( 'checkbox' === $type ) : ?>
							<input type="checkbox" id="<?php echo esc_attr( $id ); ?>" name="<?php echo esc_attr( $name ); ?>" value="1" <?php checked( ! empty( $value ) ); ?>>
						<?php elseif ( 'select' === $type ) : ?>
							<select id="<?php echo esc_attr( $id ); ?>" name="<?php echo esc_attr( $name ); ?>">
								<?php foreach ( (array) ( $field['options'] ?? array() ) as $option => $label ) : ?>
									<option value="<?php echo esc_attr( $option ); ?>" <?php selected( (string) $value, (string) $option ); ?>><?php echo esc_html( $label ); ?></option>
								<?php endforeach; ?>
							</select>
						<?php elseif ( 'number' === $type ) : ?>
							<input type="number" class="small-text" id="<?php echo esc_attr( $id ); ?>" name="<?php echo esc_attr( $name ); ?>" value="<?php echo esc_attr( (string) (int) $value ); ?>" <?php echo isset( $field['min'] ) ? 'min="' . esc_attr( (string) (int) $field['min'] ) . '"' : ''; ?> <?php echo isset( $field['max'] ) ? 'max="' . esc_attr( (string) (int) $field['max'] ) . '"' : ''; ?>>
						<?php else : ?>
							<input type="text" class="large-text" id="<?php echo esc_attr( $id ); ?>" name="<?php echo esc_attr( $name ); ?>" value="<?php echo esc_attr( (string) $value ); ?>" maxlength="500">
						<?php endif; ?>
						<?php if ( ! empty( $field['description'] ) ) : ?>
							<p class="description"><?php echo esc_html( (string) $field['description'] ); ?></p>
						<?php endif; ?>
					</td></tr>
				<?php endforeach; ?>
				</table>
				<?php submit_button( 'Save settings' ); ?>
			</form>
			<?php $this->render_extra(); ?>
		</div>
		<?php
	}

	/* ---------- Talking to the platform ---------- */

	/** Core is configured and the platform offers what this add-on (or $capability) needs. */
	public function ready( $capability = null ) {
		$capability = null === $capability ? $this->capability : (string) $capability;
		return prai_connect()->is_configured() && ( '' === $capability || prai_connect()->has_capability( $capability ) );
	}

	/**
	 * Cached GET. Never throws. During an outage the last good answer comes back marked stale; the
	 * problem is reported to the platform at most once an hour per route.
	 *
	 * @return array{data:array|null,fetched_at:int,stale:bool,error:string}
	 */
	public function fetch( $route, $ttl = 900 ) {
		if ( ! $this->ready() ) {
			return array( 'data' => null, 'fetched_at' => 0, 'stale' => true, 'error' => prai_connect()->is_configured() ? 'The platform does not offer this feature to this site.' : 'The connection is not configured yet.' );
		}
		$result = prai_connect()->client()->get_cached( (string) $route, (int) $ttl );
		$result = array( 'data' => is_array( $result['data'] ?? null ) ? $result['data'] : null, 'fetched_at' => (int) ( $result['fetched_at'] ?? 0 ), 'stale' => ! empty( $result['stale'] ), 'error' => (string) ( $result['error'] ?? '' ) );
		$this->note( ! $result['stale'], $result['fetched_at'], $route, $result['error'] );
		return $result;
	}

	/**
	 * Uncached POST. Returns the decoded answer or a WP_Error; never throws. Failures are not reported
	 * here because only the add-on knows whether one matters.
	 *
	 * @return array|WP_Error
	 */
	public function post( $route, $body, $capability = null ) {
		if ( ! $this->ready( $capability ) ) {
			return new WP_Error( 'prai_connect_not_ready', 'The connection is not configured, or the platform does not offer this feature to this site.' );
		}
		$result = prai_connect()->client()->request( 'POST', (string) $route, $body );
		if ( ! is_wp_error( $result ) ) {
			$this->note( true, time(), $route, '' );
		}
		return $result;
	}

	/** Report a problem to the platform at most once an hour per code. Never include visitor data. */
	public function report_once( $code, $message, $level = 'error' ) {
		$key = 'prai_' . $this->key() . '_rep_' . md5( (string) $code );
		if ( false === get_transient( $key ) ) {
			set_transient( $key, 1, HOUR_IN_SECONDS );
			prai_connect()->report( $this->slug, $level, $code, $message );
		}
	}

	/** @return array{last_ok:int,stale_since:int,last_error:string} */
	public function status() {
		$status = get_option( 'prai_' . $this->key() . '_status', array() );
		$status = is_array( $status ) ? $status : array();
		return array( 'last_ok' => (int) ( $status['last_ok'] ?? 0 ), 'stale_since' => (int) ( $status['stale_since'] ?? 0 ), 'last_error' => (string) ( $status['last_error'] ?? '' ) );
	}

	/** Remember the outcome for Site Health and the settings page, writing only when something changed. */
	private function note( $ok, $at, $route, $error ) {
		$status = $this->status();
		$next   = $status;
		if ( $ok ) {
			$next['stale_since'] = 0;
			$next['last_error']  = '';
			if ( $at - $status['last_ok'] >= 60 ) {
				$next['last_ok'] = (int) $at;
			}
		} else {
			$next['stale_since'] = $status['stale_since'] ? $status['stale_since'] : time();
			$next['last_error']  = substr( (string) $error, 0, 300 );
			$this->report_once( 'fetch_' . $route, 'Could not fetch ' . $route . ': ' . $error, 'warning' );
		}
		if ( $next !== $status ) {
			update_option( 'prai_' . $this->key() . '_status', $next, false );
		}
	}

	/** Warning for administrators only, to print next to information that could not be refreshed. */
	public function stale_note( $result ) {
		if ( empty( $result['stale'] ) || ! current_user_can( self::CAP ) ) {
			return '';
		}
		$age = empty( $result['fetched_at'] ) ? 'It has never been fetched.' : 'Last updated ' . human_time_diff( (int) $result['fetched_at'] ) . ' ago.';
		return '<p class="prai-stale-note"><em>' . esc_html( 'Administrators only: ' . $this->name . ' could not refresh this information. ' . $age . ' ' . (string) ( $result['error'] ?? '' ) ) . '</em></p>';
	}

	/**
	 * Per-address rate limit kept in a transient. The address is hashed with this site's salt and
	 * never stored. Returns false once $max requests were made within $window seconds.
	 */
	public function rate_ok( $bucket, $max, $window = 600 ) {
		$ip    = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( (string) wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '';
		$key   = 'prai_' . $this->key() . '_rl_' . substr( hash_hmac( 'sha256', $bucket . '|' . $ip, wp_salt() ), 0, 20 );
		$count = (int) get_transient( $key );
		if ( $count >= (int) $max ) {
			return false;
		}
		set_transient( $key, $count + 1, (int) $window );
		return true;
	}

	/* ---------- Notices and Site Health ---------- */

	public function capability_notice() {
		$state = get_option( 'prai_connect_state', array() );
		if ( '' === $this->capability || ! current_user_can( self::CAP ) || ! is_array( $state ) || empty( $state['ok'] ) || prai_connect()->has_capability( $this->capability ) ) {
			return;
		}
		printf( '<div class="notice notice-warning"><p>%s</p></div>', esc_html( sprintf( '%1$s: the platform does not offer “%2$s” to this site, so this plugin is idle. Ask your PR AI Connect administrator to enable it.', $this->name, $this->capability ) ) );
	}

	public function register_test( $tests ) {
		$tests['direct'][ 'prai_' . $this->key() ] = array( 'label' => $this->name, 'test' => array( $this, 'site_health' ) );
		return $tests;
	}

	public function site_health() {
		$core   = prai_connect();
		$state  = get_option( 'prai_connect_state', array() );
		$status = $this->status();
		$result = array(
			'label'       => $this->name . ' is working',
			'status'      => 'good',
			'badge'       => array( 'label' => 'PR AI Connect', 'color' => 'blue' ),
			'description' => '<p>' . esc_html( empty( $status['last_ok'] ) ? 'No request has been needed yet.' : 'Last successful request: ' . human_time_diff( $status['last_ok'] ) . ' ago.' ) . '</p>',
			'actions'     => sprintf( '<a href="%s">%s</a>', esc_url( $this->page_url() ), esc_html( 'Open ' . $this->name . ' settings' ) ),
			'test'        => 'prai_' . $this->key(),
		);
		$problem = '';
		if ( ! $core->is_configured() ) {
			$problem = 'PR AI Connect Core is not configured, so this plugin is idle.';
		} elseif ( ! is_array( $state ) || empty( $state['ok'] ) ) {
			$problem = 'PR AI Connect Core could not connect at its last check. Information already fetched stays in use.';
		} elseif ( '' !== $this->capability && ! $core->has_capability( $this->capability ) ) {
			$problem = 'The platform does not offer “' . $this->capability . '” to this site.';
		} elseif ( $status['stale_since'] ) {
			$problem = 'Information has not been refreshed for ' . human_time_diff( $status['stale_since'] ) . ': ' . $status['last_error'] . ' The last good copy is in use.';
		}
		if ( '' !== $problem ) {
			$result['status']      = 'recommended';
			$result['label']       = $this->name . ' needs attention';
			$result['description'] = '<p>' . esc_html( $problem ) . '</p>';
		}
		return $result;
	}
}
