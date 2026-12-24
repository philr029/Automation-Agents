<?php
/**
 * Plugin Name:       PR AI Course Sync
 * Description:       Keeps a Courses section of this site in step with the course information approved for the website on your PR AI Connect platform. Never overwrites manual edits unless told to, and never deletes a course page.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Requires Plugins:  pr-ai-connect-core
 * Author:            PR AI
 * License:           GPL-2.0-or-later
 * Text Domain:       pr-ai-course-sync
 *
 * This file only bootstraps. The plugin itself is includes/class-pr-ai-course-sync.php, which extends
 * PRAI_Connect_Addon from PR AI Connect Core 1.1.0 and is loaded only when Core is active. Without
 * Core this plugin does nothing except tell administrators what is missing.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'PRAI_COURSE_SYNC_VERSION', '1.0.0' );
define( 'PRAI_COURSE_SYNC_FILE', __FILE__ );

register_activation_hook(
	__FILE__,
	static function () {
		add_option( 'prai_course_sync_settings', array(), '', false );
		add_option( 'prai_course_sync_status', array(), '', false );
		if ( ! wp_next_scheduled( 'prai_course_sync_cron' ) ) {
			wp_schedule_event( time() + 120, 'hourly', 'prai_course_sync_cron' );
		}
		add_option( 'prai_course_sync_flush', 1, '', false );
	}
);

register_deactivation_hook(
	__FILE__,
	static function () {
		wp_clear_scheduled_hook( 'prai_course_sync_cron' );
		flush_rewrite_rules();
	}
);

add_action(
	'prai_connect_loaded',
	static function () {
		if ( class_exists( 'PRAI_Connect_Addon' ) ) {
			require_once plugin_dir_path( __FILE__ ) . 'includes/class-pr-ai-course-sync.php';
			( new PRAI_Course_Sync( __FILE__ ) )->init();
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
		printf( '<div class="notice notice-error"><p>%s</p></div>', esc_html( 'PR AI Course Sync ' . $problem . ' Until then it does nothing.' ) );
	}
);
