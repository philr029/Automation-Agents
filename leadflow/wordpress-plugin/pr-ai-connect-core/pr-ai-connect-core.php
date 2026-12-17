<?php
/**
 * Plugin Name:       PR AI Connect Core
 * Description:       Shared foundation for the PR AI Connect plugins: a signed connection to your PR AI Connect platform, settings, diagnostics, caching and central error reporting. Holds no Dynamics 365 credentials and shows nothing publicly.
 * Version:           1.1.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            PR AI
 * License:           GPL-2.0-or-later
 * Text Domain:       pr-ai-connect-core
 *
 * Security model
 *  - This site talks only to the PR AI Connect platform, never to Dynamics 365. It holds one key id
 *    and one signing secret issued by the platform for this site alone, which an administrator of
 *    the platform can disable or replace at any time.
 *  - Every request is signed (HMAC-SHA256 over method, path, timestamp, a single-use nonce and a hash
 *    of the body). The secret itself is never sent.
 *  - The secret can be defined in wp-config.php (recommended) so that it is not in the database:
 *        define( 'PRAI_CONNECT_URL',    'https://connect.example.org' );
 *        define( 'PRAI_CONNECT_KEY_ID', 'pk_...' );
 *        define( 'PRAI_CONNECT_SECRET', 'sk_...' );
 *    When saved on the settings page instead, it is stored in a non-autoloaded option and is never
 *    printed back into a page.
 *  - Only users who can `manage_options` can see or change anything. Every form is nonce-protected.
 *  - Nothing is added to the public site: no shortcodes, blocks, REST routes or front-end scripts.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'PRAI_CONNECT_CORE_VERSION', '1.1.0' );
define( 'PRAI_CONNECT_CORE_FILE', __FILE__ );
define( 'PRAI_CONNECT_CORE_DIR', plugin_dir_path( __FILE__ ) );
define( 'PRAI_CONNECT_API_PREFIX', '/api/connect/v1/' );

require_once PRAI_CONNECT_CORE_DIR . 'includes/class-prai-connect-signer.php';
require_once PRAI_CONNECT_CORE_DIR . 'includes/class-prai-connect-client.php';
require_once PRAI_CONNECT_CORE_DIR . 'includes/class-prai-connect-reports.php';
require_once PRAI_CONNECT_CORE_DIR . 'includes/class-prai-connect-settings.php';
require_once PRAI_CONNECT_CORE_DIR . 'includes/class-prai-connect-diagnostics.php';
require_once PRAI_CONNECT_CORE_DIR . 'includes/class-prai-connect-addon.php';

/**
 * The plugin's service container, and the API that the other PR AI Connect plugins build on.
 *
 * Add-on plugins should wait for the `prai_connect_loaded` action, then:
 *     $core = prai_connect();
 *     $core->register_plugin( 'pr-ai-course-sync', '1.0.0', '1.0.0' );   // slug, own version, minimum Core version
 *     if ( $core->has_capability( 'courses' ) ) { $result = $core->client()->get_cached( 'courses', 900 ); }
 *     $core->report( 'pr-ai-course-sync', 'error', 'sync_failed', 'Short description without visitor data.' );
 *
 * Since 1.1.0 an add-on can instead extend PRAI_Connect_Addon (includes/class-prai-connect-addon.php),
 * which does the registration and gives it a settings page, a Site Health test and safe fetch helpers.
 */
final class PRAI_Connect_Core {
	/** @var PRAI_Connect_Core|null */
	private static $instance = null;
	/** @var PRAI_Connect_Client|null */
	private $client = null;
	/** @var array<string,array{version:string,min_core:string}> */
	private $plugins = array();

	public static function instance() {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}
		return self::$instance;
	}

	private function __construct() {
		$this->plugins['pr-ai-connect-core'] = array( 'version' => PRAI_CONNECT_CORE_VERSION, 'min_core' => PRAI_CONNECT_CORE_VERSION );
	}

	/** Effective settings. Constants in wp-config.php win over values saved on the settings page. */
	public function settings() {
		$saved = get_option( 'prai_connect_settings', array() );
		$saved = is_array( $saved ) ? $saved : array();
		return array(
			'url'    => defined( 'PRAI_CONNECT_URL' ) ? (string) PRAI_CONNECT_URL : (string) ( $saved['url'] ?? '' ),
			'key_id' => defined( 'PRAI_CONNECT_KEY_ID' ) ? (string) PRAI_CONNECT_KEY_ID : (string) ( $saved['key_id'] ?? '' ),
			'secret' => defined( 'PRAI_CONNECT_SECRET' ) ? (string) PRAI_CONNECT_SECRET : (string) get_option( 'prai_connect_secret', '' ),
		);
	}

	public function is_configured() {
		$s = $this->settings();
		return '' !== $s['url'] && '' !== $s['key_id'] && '' !== $s['secret'];
	}

	public function client() {
		if ( null === $this->client ) {
			$s            = $this->settings();
			$this->client = new PRAI_Connect_Client( $s['url'], $s['key_id'], $s['secret'] );
		}
		return $this->client;
	}

	/** Called after settings change so the next request uses the new values. */
	public function reset_client() {
		$this->client = null;
	}

	/**
	 * An add-on announces itself. Returns false (and shows an admin notice) when this Core is too old for it.
	 */
	public function register_plugin( $slug, $version, $min_core = '1.0.0' ) {
		$slug = sanitize_key( $slug );
		if ( '' === $slug ) {
			return false;
		}
		$this->plugins[ $slug ] = array( 'version' => (string) $version, 'min_core' => (string) $min_core );
		if ( version_compare( PRAI_CONNECT_CORE_VERSION, (string) $min_core, '<' ) ) {
			add_action(
				'admin_notices',
				static function () use ( $slug, $min_core ) {
					if ( current_user_can( 'activate_plugins' ) ) {
						printf( '<div class="notice notice-error"><p>%s</p></div>', esc_html( sprintf( '%1$s needs PR AI Connect Core %2$s or later. Installed: %3$s.', $slug, $min_core, PRAI_CONNECT_CORE_VERSION ) ) );
					}
				}
			);
			return false;
		}
		return true;
	}

	/** @return array<string,string> slug => version, sent to the platform in the handshake. */
	public function plugin_versions() {
		$out = array();
		foreach ( $this->plugins as $slug => $p ) {
			$out[ $slug ] = $p['version'];
		}
		return $out;
	}

	/** Capabilities the platform offered at the last successful handshake. */
	public function has_capability( $capability ) {
		$state = get_option( 'prai_connect_state', array() );
		return is_array( $state ) && in_array( (string) $capability, (array) ( $state['capabilities'] ?? array() ), true );
	}

	/** Queue a problem for the platform's central error list. Never include visitor or customer data. */
	public function report( $plugin, $level, $code, $message ) {
		PRAI_Connect_Reports::add( $plugin, $level, $code, $message );
	}

	/**
	 * Tell the platform which versions run here and learn what it offers. Stores the outcome for the
	 * settings page and Site Health. Returns the stored state.
	 */
	public function handshake() {
		global $wp_version;
		$state = array( 'checked_at' => time(), 'ok' => false, 'error' => '', 'capabilities' => array(), 'api_version' => '', 'warning' => '', 'site_name' => '', 'environment' => '', 'clock_skew' => null );
		if ( ! $this->is_configured() ) {
			$state['error'] = 'Not configured.';
		} else {
			$r = $this->client()->request(
				'POST',
				'handshake',
				array( 'site_url' => home_url(), 'wordpress' => (string) $wp_version, 'php' => PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION . '.' . PHP_RELEASE_VERSION, 'plugins' => $this->plugin_versions() )
			);
			if ( is_wp_error( $r ) ) {
				$state['error'] = $r->get_error_message();
			} else {
				$state['ok']           = ! empty( $r['ok'] );
				$state['warning']      = isset( $r['warning'] ) ? (string) $r['warning'] : '';
				$state['api_version']  = isset( $r['api_version'] ) ? (string) $r['api_version'] : '';
				$state['capabilities'] = array_values( array_filter( array_map( 'sanitize_key', (array) ( $r['capabilities'] ?? array() ) ) ) );
				$state['site_name']    = isset( $r['site']['name'] ) ? sanitize_text_field( (string) $r['site']['name'] ) : '';
				$state['environment']  = isset( $r['site']['environment'] ) ? sanitize_key( (string) $r['site']['environment'] ) : '';
				$state['clock_skew']   = isset( $r['server_time'] ) ? time() - (int) $r['server_time'] : null;
				if ( ! $state['ok'] && '' === $state['warning'] ) {
					$state['error'] = 'The platform did not accept this site.';
				}
			}
		}
		$previous = get_option( 'prai_connect_state', array() );
		if ( $state['ok'] ) {
			$state['last_ok_at'] = time();
		} elseif ( is_array( $previous ) && isset( $previous['last_ok_at'] ) ) {
			$state['last_ok_at'] = (int) $previous['last_ok_at'];
			// Keep what the platform last offered, so add-ons keep serving cached content during an outage.
			$state['capabilities'] = (array) ( $previous['capabilities'] ?? array() );
		}
		update_option( 'prai_connect_state', $state, false );
		return $state;
	}
}

/** Access point for add-on plugins. */
function prai_connect() {
	return PRAI_Connect_Core::instance();
}

register_activation_hook(
	__FILE__,
	static function () {
		if ( version_compare( PHP_VERSION, '7.4', '<' ) ) {
			deactivate_plugins( plugin_basename( __FILE__ ) );
			wp_die( esc_html( 'PR AI Connect Core needs PHP 7.4 or later.' ) );
		}
		add_option( 'prai_connect_settings', array(), '', false );
		add_option( 'prai_connect_secret', '', '', false );
		add_option( 'prai_connect_state', array(), '', false );
		add_option( 'prai_connect_reports', array(), '', false );
		if ( ! wp_next_scheduled( 'prai_connect_heartbeat' ) ) {
			wp_schedule_event( time() + 60, 'hourly', 'prai_connect_heartbeat' );
		}
	}
);

register_deactivation_hook(
	__FILE__,
	static function () {
		// Deactivation stops background work but keeps settings, so reactivating resumes where it left off.
		wp_clear_scheduled_hook( 'prai_connect_heartbeat' );
	}
);

add_action(
	'prai_connect_heartbeat',
	static function () {
		$core = prai_connect();
		if ( $core->is_configured() ) {
			$core->handshake();
			PRAI_Connect_Reports::flush( $core->client() );
		}
	}
);

add_action(
	'plugins_loaded',
	static function () {
		if ( is_admin() ) {
			PRAI_Connect_Settings::init();
		}
		PRAI_Connect_Diagnostics::init();
		/** Add-ons hook here; Core is fully loaded and prai_connect() is safe to call. */
		do_action( 'prai_connect_loaded', prai_connect() );
	},
	5
);
