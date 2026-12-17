<?php
/**
 * Uninstall: remove everything this plugin stored. Runs only when the plugin is deleted from the
 * Plugins screen, not on deactivation.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'prai_connect_settings' );
delete_option( 'prai_connect_secret' );
delete_option( 'prai_connect_state' );
delete_option( 'prai_connect_reports' );
wp_clear_scheduled_hook( 'prai_connect_heartbeat' );

global $wpdb;
// phpcs:ignore WordPress.DB.DirectDatabaseQuery
$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like( '_transient_prai_connect_c_' ) . '%', $wpdb->esc_like( '_transient_timeout_prai_connect_c_' ) . '%' ) );
