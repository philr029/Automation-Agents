<?php
/**
 * Central error reporting. Plugins queue short, non-personal problem reports; they are sent to the
 * platform in batches and shown there under WordPress Plugins. The queue is bounded, so a platform
 * outage cannot fill the database.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Connect_Reports {
	const OPTION = 'prai_connect_reports';
	const MAX    = 50;

	public static function add( $plugin, $level, $code, $message ) {
		$level = in_array( $level, array( 'info', 'warning', 'error' ), true ) ? $level : 'error';
		$code  = substr( preg_replace( '/[^a-z0-9_.-]/', '_', strtolower( (string) $code ) ), 0, 60 );
		$queue = self::all();
		$queue[] = array(
			'plugin'  => substr( sanitize_key( $plugin ), 0, 60 ),
			'level'   => $level,
			'code'    => '' === $code ? 'unknown' : $code,
			'message' => substr( sanitize_text_field( (string) $message ), 0, 500 ),
			'at'      => time(),
		);
		update_option( self::OPTION, array_slice( $queue, -self::MAX ), false );
	}

	/** @return array<int,array{plugin:string,level:string,code:string,message:string,at:int}> */
	public static function all() {
		$queue = get_option( self::OPTION, array() );
		return is_array( $queue ) ? array_values( $queue ) : array();
	}

	/** Send queued reports. They are removed only once the platform has accepted them. */
	public static function flush( PRAI_Connect_Client $client ) {
		$queue = self::all();
		if ( empty( $queue ) ) {
			return 0;
		}
		$batch = array();
		foreach ( $queue as $r ) {
			if ( '' !== $r['plugin'] ) {
				$batch[] = array( 'plugin' => $r['plugin'], 'level' => $r['level'], 'code' => $r['code'], 'message' => $r['message'] );
			}
		}
		if ( empty( $batch ) ) {
			update_option( self::OPTION, array(), false );
			return 0;
		}
		$result = $client->request( 'POST', 'reports', array( 'reports' => $batch ) );
		if ( is_wp_error( $result ) ) {
			return 0;
		}
		update_option( self::OPTION, array(), false );
		return count( $batch );
	}
}
