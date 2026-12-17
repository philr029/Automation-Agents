<?php
/**
 * Shared API client for every PR AI Connect plugin: signs requests, maps failures to WP_Error with
 * plain messages, and offers a cache that keeps serving the last good answer when the platform or
 * Dynamics 365 is unavailable.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Connect_Client {
	const TIMEOUT       = 10;
	const STALE_KEEP    = 2592000; // Keep the last good answer for up to 30 days.
	const CACHE_PREFIX  = 'prai_connect_c_';

	private $url;
	private $key_id;
	private $secret;

	public function __construct( $url, $key_id, $secret ) {
		$this->url    = untrailingslashit( trim( (string) $url ) );
		$this->key_id = trim( (string) $key_id );
		$this->secret = trim( (string) $secret );
	}

	/** Plain http is refused unless a developer has explicitly allowed it for a local test site. */
	public static function url_problem( $url ) {
		$parts = wp_parse_url( (string) $url );
		if ( empty( $parts['scheme'] ) || empty( $parts['host'] ) ) {
			return 'Enter the full platform address, starting with https://.';
		}
		if ( ! empty( $parts['user'] ) || ! empty( $parts['pass'] ) ) {
			return 'The platform address must not contain a user name or password.';
		}
		if ( 'https' !== $parts['scheme'] && ! ( 'http' === $parts['scheme'] && defined( 'PRAI_CONNECT_ALLOW_HTTP' ) && PRAI_CONNECT_ALLOW_HTTP ) ) {
			return 'The platform address must start with https://.';
		}
		return '';
	}

	/**
	 * @param string     $method GET or POST.
	 * @param string     $route  Route below /api/connect/v1/, for example "handshake".
	 * @param array|null $body   JSON body for POST.
	 * @return array|WP_Error Decoded JSON object, or an error with a message safe to show an administrator.
	 *                        Since 1.1.0 an error for an HTTP response carries array( 'status' => int ) as its data.
	 */
	public function request( $method, $route, $body = null ) {
		$method = strtoupper( (string) $method );
		if ( ! in_array( $method, array( 'GET', 'POST' ), true ) || ! preg_match( '#^[a-z0-9/_-]{1,120}$#', (string) $route ) ) {
			return new WP_Error( 'prai_connect_bad_request', 'Invalid request.' );
		}
		if ( '' === $this->url || '' === $this->key_id || '' === $this->secret ) {
			return new WP_Error( 'prai_connect_not_configured', 'The connection is not configured yet.' );
		}
		$problem = self::url_problem( $this->url );
		if ( '' !== $problem ) {
			return new WP_Error( 'prai_connect_bad_url', $problem );
		}
		$endpoint = $this->url . PRAI_CONNECT_API_PREFIX . ltrim( $route, '/' );
		$path     = (string) wp_parse_url( $endpoint, PHP_URL_PATH );
		$payload  = ( 'POST' === $method ) ? wp_json_encode( null === $body ? new stdClass() : $body ) : '';
		if ( false === $payload ) {
			return new WP_Error( 'prai_connect_bad_request', 'The request could not be encoded.' );
		}
		$local    = defined( 'PRAI_CONNECT_ALLOW_HTTP' ) && PRAI_CONNECT_ALLOW_HTTP;
		$response = wp_remote_request(
			$endpoint,
			array(
				'method'             => $method,
				'timeout'            => self::TIMEOUT,
				'redirection'        => 0,
				'reject_unsafe_urls' => ! $local,
				'sslverify'          => true,
				'user-agent'         => 'PR-AI-Connect-Core/' . PRAI_CONNECT_CORE_VERSION,
				'headers'            => array_merge(
					PRAI_Connect_Signer::headers( $this->key_id, $this->secret, $method, $path, $payload ),
					array( 'Accept' => 'application/json', 'Content-Type' => 'application/json' )
				),
				'body'               => 'POST' === $method ? $payload : null,
			)
		);
		if ( is_wp_error( $response ) ) {
			return new WP_Error( 'prai_connect_unreachable', 'The platform could not be reached: ' . $response->get_error_message() );
		}
		$code = (int) wp_remote_retrieve_response_code( $response );
		$data = json_decode( (string) wp_remote_retrieve_body( $response ), true );
		if ( 401 === $code ) {
			return new WP_Error( 'prai_connect_unauthorised', 'The platform rejected the key or secret. Check both, and that this server\'s clock is correct.', array( 'status' => $code ) );
		}
		if ( 403 === $code ) {
			return new WP_Error( 'prai_connect_disabled', 'This site has been disabled on the platform.', array( 'status' => $code ) );
		}
		if ( 429 === $code ) {
			return new WP_Error( 'prai_connect_throttled', 'The platform asked this site to slow down. It will try again later.', array( 'status' => $code ) );
		}
		if ( $code >= 500 ) {
			return new WP_Error( 'prai_connect_unavailable', 'The platform is temporarily unavailable (HTTP ' . $code . ').', array( 'status' => $code ) );
		}
		if ( $code < 200 || $code >= 300 || ! is_array( $data ) ) {
			return new WP_Error( 'prai_connect_unexpected', 'The platform returned an unexpected response (HTTP ' . $code . ').', array( 'status' => $code ) );
		}
		return $data;
	}

	/**
	 * GET with a cache. Within $ttl seconds the stored answer is returned without a request. After
	 * that the platform is asked; if it cannot answer, the last good answer is returned and marked
	 * stale, so public pages keep showing approved information during an outage.
	 *
	 * @return array{data:array|null,fetched_at:int,stale:bool,error:string}
	 */
	public function get_cached( $route, $ttl = 900 ) {
		$key    = self::CACHE_PREFIX . md5( $this->url . '|' . $route );
		$cached = get_transient( $key );
		$cached = is_array( $cached ) && isset( $cached['data'], $cached['fetched_at'] ) ? $cached : null;
		if ( $cached && ( time() - (int) $cached['fetched_at'] ) < max( 30, (int) $ttl ) ) {
			return array( 'data' => $cached['data'], 'fetched_at' => (int) $cached['fetched_at'], 'stale' => false, 'error' => '' );
		}
		$fresh = $this->request( 'GET', $route );
		if ( ! is_wp_error( $fresh ) ) {
			set_transient( $key, array( 'data' => $fresh, 'fetched_at' => time() ), self::STALE_KEEP );
			return array( 'data' => $fresh, 'fetched_at' => time(), 'stale' => false, 'error' => '' );
		}
		return array( 'data' => $cached ? $cached['data'] : null, 'fetched_at' => $cached ? (int) $cached['fetched_at'] : 0, 'stale' => true, 'error' => $fresh->get_error_message() );
	}

	/** Remove every cached answer (settings page button, and on uninstall). */
	public static function clear_cache() {
		global $wpdb;
		$like = $wpdb->esc_like( '_transient_' . self::CACHE_PREFIX ) . '%';
		$time = $wpdb->esc_like( '_transient_timeout_' . self::CACHE_PREFIX ) . '%';
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $like, $time ) );
		wp_cache_flush();
	}
}
