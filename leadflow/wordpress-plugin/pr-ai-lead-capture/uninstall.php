<?php
/**
 * Uninstall: runs only when the plugin is deleted from the Plugins screen, not on deactivation.
 * Settings are removed. The queue table is removed only when nothing in it is still waiting or failed; otherwise it is kept so no enquiry is lost, and you can deliver or export those enquiries after reinstalling.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

global $wpdb;

delete_option( 'prai_lead_capture_settings' );
delete_option( 'prai_lead_capture_status' );
// Notices, rate-limit counters and report markers.
// phpcs:ignore WordPress.DB.DirectDatabaseQuery
$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like( '_transient_prai_lead_capture_' ) . '%', $wpdb->esc_like( '_transient_timeout_prai_lead_capture_' ) . '%' ) );

wp_clear_scheduled_hook( 'prai_lead_capture_cron' );
delete_option( 'prai_lead_capture_failed' );
$prai_table = $wpdb->prefix . 'prai_lead_queue';
// phpcs:ignore WordPress.DB
$prai_waiting = (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$prai_table} WHERE status <> 'sent'" );
if ( 0 === $prai_waiting ) {
	// phpcs:ignore WordPress.DB
	$wpdb->query( "DROP TABLE IF EXISTS {$prai_table}" );
}
// Otherwise undelivered enquiries remain in the table on purpose: they must not be lost.
