<?php
/**
 * Uninstall: runs only when the plugin is deleted from the Plugins screen, not on deactivation.
 * Settings and sync records are removed. Course posts are kept as ordinary content: delete them under Courses first if you do not want them.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

global $wpdb;

delete_option( 'prai_course_sync_settings' );
delete_option( 'prai_course_sync_status' );
// Notices, rate-limit counters and report markers.
// phpcs:ignore WordPress.DB.DirectDatabaseQuery
$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like( '_transient_prai_course_sync_' ) . '%', $wpdb->esc_like( '_transient_timeout_prai_course_sync_' ) . '%' ) );

delete_option( 'prai_course_sync_last' );
delete_option( 'prai_course_sync_flush' );
wp_clear_scheduled_hook( 'prai_course_sync_cron' );
// Course posts are content and are deliberately kept.
