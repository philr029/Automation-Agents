<?php
/**
 * Request signing. Pure PHP with no WordPress dependency, so it can be tested on its own and is
 * guaranteed to match the platform's verifier (src/modules/connect/sites.ts).
 *
 *   signature = hex HMAC-SHA256( secret, METHOD "\n" PATH "\n" TIMESTAMP "\n" NONCE "\n" hex sha256( body ) )
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'PRAI_CONNECT_TESTING' ) ) {
	exit;
}

final class PRAI_Connect_Signer {
	public static function canonical( $method, $path, $timestamp, $nonce, $body ) {
		return implode( "\n", array( strtoupper( (string) $method ), (string) $path, (string) $timestamp, (string) $nonce, hash( 'sha256', (string) $body ) ) );
	}

	public static function sign( $secret, $method, $path, $timestamp, $nonce, $body ) {
		return hash_hmac( 'sha256', self::canonical( $method, $path, $timestamp, $nonce, $body ), (string) $secret );
	}

	/** 32 url-safe characters from the system's secure random source. */
	public static function nonce() {
		return rtrim( strtr( base64_encode( random_bytes( 24 ) ), '+/', '-_' ), '=' );
	}

	/** @return array<string,string> */
	public static function headers( $key_id, $secret, $method, $path, $body, $timestamp = null, $nonce = null ) {
		$timestamp = null === $timestamp ? (string) time() : (string) $timestamp;
		$nonce     = null === $nonce ? self::nonce() : (string) $nonce;
		return array(
			'X-PRAI-Key'       => (string) $key_id,
			'X-PRAI-Timestamp' => $timestamp,
			'X-PRAI-Nonce'     => $nonce,
			'X-PRAI-Signature' => self::sign( $secret, $method, $path, $timestamp, $nonce, $body ),
		);
	}
}
