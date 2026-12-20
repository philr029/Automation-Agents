<?php
/**
 * Uninstall: runs only when the plugin is deleted from the Plugins screen, not on deactivation.
 * Settings are removed.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

global $wpdb;

delete_option( 'prai_course_assistant_settings' );
delete_option( 'prai_course_assistant_status' );
// Notices, rate-limit counters and report markers.
// phpcs:ignore WordPress.DB.DirectDatabaseQuery
$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like( '_transient_prai_course_assistant_' ) . '%', $wpdb->esc_like( '_transient_timeout_prai_course_assistant_' ) . '%' ) );
