<?php
/**
 * Uninstall: runs only when the plugin is deleted from the Plugins screen, not on deactivation.
 * Settings, links and undo information are removed. Page content stays as it is.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

global $wpdb;

delete_option( 'prai_content_sync_settings' );
delete_option( 'prai_content_sync_status' );
// Notices, rate-limit counters and report markers.
// phpcs:ignore WordPress.DB.DirectDatabaseQuery
$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like( '_transient_prai_content_sync_' ) . '%', $wpdb->esc_like( '_transient_timeout_prai_content_sync_' ) . '%' ) );

wp_clear_scheduled_hook( 'prai_content_sync_cron' );
foreach ( array( '_prai_content_link', '_prai_content_prev', '_prai_content_synced' ) as $prai_meta ) {
	delete_post_meta_by_key( $prai_meta );
}
