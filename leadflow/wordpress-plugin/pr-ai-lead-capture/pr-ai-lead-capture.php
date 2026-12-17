<?php
/**
 * Plugin Name:       PR AI Lead Capture
 * Description:       An accessible enquiry form that stores every submission on this site first, then delivers it to your PR AI Connect platform, retrying until it is accepted.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Requires Plugins:  pr-ai-connect-core
 * Author:            PR AI
 * License:           GPL-2.0-or-later
 * Text Domain:       pr-ai-lead-capture
 *
 * This file only bootstraps. The plugin itself is includes/class-pr-ai-lead-capture.php, which extends
 * PRAI_Connect_Addon from PR AI Connect Core 1.1.0 and is loaded only when Core is active. Without
 * Core this plugin does nothing except tell administrators what is missing.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'PRAI_LEAD_CAPTURE_VERSION', '1.0.0' );
define( 'PRAI_LEAD_CAPTURE_FILE', __FILE__ );

/** The retry interval. Registered here so that it exists during activation and in every cron run. */
add_filter(
	'cron_schedules',
	static function ( $schedules ) {
		$schedules['prai_five_minutes'] = array( 'interval' => 300, 'display' => 'Every five minutes (PR AI Lead Capture)' );
		return $schedules;
	}
);

/** Create or upgrade the queue table. Safe to run more than once. */
function prai_lead_capture_install() {
	global $wpdb;
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	$table   = $wpdb->prefix . 'prai_lead_queue';
	$charset = $wpdb->get_charset_collate();
	dbDelta(
		"CREATE TABLE {$table} (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			idempotency_key varchar(64) NOT NULL,
			payload longtext NOT NULL,
			status varchar(10) NOT NULL DEFAULT 'queued',
			attempts int(11) NOT NULL DEFAULT 0,
			last_error varchar(255) NOT NULL DEFAULT '',
			created_at datetime NOT NULL,
			sent_at datetime NULL,
			PRIMARY KEY  (id),
			UNIQUE KEY idempotency_key (idempotency_key),
			KEY status (status)
		) {$charset};"
	);
}

register_activation_hook(
	__FILE__,
	static function () {
		add_option( 'prai_lead_capture_settings', array(), '', false );
		add_option( 'prai_lead_capture_status', array(), '', false );
		prai_lead_capture_install();
		if ( ! wp_next_scheduled( 'prai_lead_capture_cron' ) ) {
			wp_schedule_event( time() + 300, 'prai_five_minutes', 'prai_lead_capture_cron' );
		}
	}
);

register_deactivation_hook(
	__FILE__,
	static function () {
		// The queue table is kept, so nothing waiting is lost; delivery resumes on reactivation.
		wp_clear_scheduled_hook( 'prai_lead_capture_cron' );
	}
);

add_action(
	'prai_connect_loaded',
	static function () {
		if ( class_exists( 'PRAI_Connect_Addon' ) ) {
			require_once plugin_dir_path( __FILE__ ) . 'includes/class-pr-ai-lead-capture.php';
			( new PRAI_Lead_Capture( __FILE__ ) )->init();
		}
	}
);

add_action(
	'admin_notices',
	static function () {
		if ( class_exists( 'PRAI_Connect_Addon' ) || ! current_user_can( 'activate_plugins' ) ) {
			return;
		}
		$problem = function_exists( 'prai_connect' ) ? 'needs PR AI Connect Core 1.1.0 or later. Update PR AI Connect Core.' : 'needs the PR AI Connect Core plugin. Install and activate it.';
		printf( '<div class="notice notice-error"><p>%s</p></div>', esc_html( 'PR AI Lead Capture ' . $problem . ' Until then it does nothing.' ) );
	}
);
