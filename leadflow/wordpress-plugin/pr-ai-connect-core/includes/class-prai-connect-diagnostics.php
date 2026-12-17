<?php
/**
 * Connection diagnostics: a Site Health test, and the checks listed on the settings page.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Connect_Diagnostics {
	public static function init() {
		add_filter( 'site_status_tests', array( __CLASS__, 'register_test' ) );
	}

	public static function register_test( $tests ) {
		$tests['direct']['prai_connect'] = array( 'label' => 'PR AI Connect connection', 'test' => array( __CLASS__, 'site_health' ) );
		return $tests;
	}

	public static function site_health() {
		$core   = prai_connect();
		$state  = get_option( 'prai_connect_state', array() );
		$state  = is_array( $state ) ? $state : array();
		$result = array(
			'label'       => 'PR AI Connect is connected',
			'status'      => 'good',
			'badge'       => array( 'label' => 'PR AI Connect', 'color' => 'blue' ),
			'description' => '<p>' . esc_html( 'This site can reach the PR AI Connect platform and its key is accepted.' ) . '</p>',
			'actions'     => sprintf( '<a href="%s">%s</a>', esc_url( admin_url( 'options-general.php?page=prai-connect' ) ), esc_html( 'Open PR AI Connect settings' ) ),
			'test'        => 'prai_connect',
		);
		if ( ! $core->is_configured() ) {
			$result['status']      = 'recommended';
			$result['label']       = 'PR AI Connect is not configured';
			$result['description'] = '<p>' . esc_html( 'Enter the platform address, key id and signing secret issued by your PR AI Connect administrator.' ) . '</p>';
		} elseif ( empty( $state['ok'] ) ) {
			$result['status']      = 'critical';
			$result['label']       = 'PR AI Connect cannot connect';
			$result['description'] = '<p>' . esc_html( (string) ( $state['error'] ?? $state['warning'] ?? 'The last connection check failed.' ) ) . '</p>';
		} elseif ( ! empty( $state['checked_at'] ) && time() - (int) $state['checked_at'] > 3 * HOUR_IN_SECONDS ) {
			$result['status']      = 'recommended';
			$result['label']       = 'PR AI Connect has not checked its connection recently';
			$result['description'] = '<p>' . esc_html( 'The hourly check has not run. WP-Cron may be disabled on this site.' ) . '</p>';
		}
		return $result;
	}

	/**
	 * @return array<int,array{label:string,ok:bool,detail:string}>
	 */
	public static function checks() {
		$core  = prai_connect();
		$s     = $core->settings();
		$state = get_option( 'prai_connect_state', array() );
		$state = is_array( $state ) ? $state : array();
		$skew  = isset( $state['clock_skew'] ) && null !== $state['clock_skew'] ? (int) $state['clock_skew'] : null;
		$url   = '' === $s['url'] ? 'Not set.' : PRAI_Connect_Client::url_problem( $s['url'] );
		return array(
			array( 'label' => 'PHP version', 'ok' => version_compare( PHP_VERSION, '7.4', '>=' ), 'detail' => PHP_VERSION ),
			array( 'label' => 'Platform address', 'ok' => '' === $url, 'detail' => '' === $url ? $s['url'] : $url ),
			array( 'label' => 'Key id and secret', 'ok' => '' !== $s['key_id'] && '' !== $s['secret'], 'detail' => '' !== $s['key_id'] && '' !== $s['secret'] ? ( defined( 'PRAI_CONNECT_SECRET' ) ? 'Set in wp-config.php.' : 'Saved in the database. wp-config.php is safer.' ) : 'Not set.' ),
			array( 'label' => 'This site uses https', 'ok' => is_ssl() || ( defined( 'PRAI_CONNECT_ALLOW_HTTP' ) && PRAI_CONNECT_ALLOW_HTTP ), 'detail' => home_url() ),
			array( 'label' => 'Last connection check', 'ok' => ! empty( $state['ok'] ), 'detail' => empty( $state['checked_at'] ) ? 'Never run.' : ( ! empty( $state['ok'] ) ? 'Accepted' : (string) ( $state['error'] ?? $state['warning'] ?? 'Failed' ) ) . ' — ' . human_time_diff( (int) $state['checked_at'] ) . ' ago' ),
			array( 'label' => 'Server clock', 'ok' => null === $skew || abs( $skew ) < 120, 'detail' => null === $skew ? 'Unknown until a check succeeds.' : ( abs( $skew ) < 120 ? 'Within ' . abs( $skew ) . ' seconds of the platform.' : 'Differs from the platform by ' . abs( $skew ) . ' seconds. Requests are rejected beyond 300.' ) ),
			array( 'label' => 'Hourly background check', 'ok' => (bool) wp_next_scheduled( 'prai_connect_heartbeat' ), 'detail' => wp_next_scheduled( 'prai_connect_heartbeat' ) ? 'Scheduled.' : 'Not scheduled. Deactivate and reactivate the plugin.' ),
			array( 'label' => 'Reports waiting to send', 'ok' => count( PRAI_Connect_Reports::all() ) < PRAI_Connect_Reports::MAX, 'detail' => (string) count( PRAI_Connect_Reports::all() ) ),
		);
	}
}
