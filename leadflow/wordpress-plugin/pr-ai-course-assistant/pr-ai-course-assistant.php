<?php
/**
 * Plugin Name:       PR AI Course Assistant
 * Description:       A question box answered by your PR AI Connect platform from published course information only. Works without JavaScript, sends only the question text, and points visitors to your team when it cannot answer.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Requires Plugins:  pr-ai-connect-core
 * Author:            PR AI
 * License:           GPL-2.0-or-later
 * Text Domain:       pr-ai-course-assistant
 *
 * This file only bootstraps. The plugin itself is includes/class-pr-ai-course-assistant.php, which extends
 * PRAI_Connect_Addon from PR AI Connect Core 1.1.0 and is loaded only when Core is active. Without
 * Core this plugin does nothing except tell administrators what is missing.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'PRAI_COURSE_ASSISTANT_VERSION', '1.0.0' );
define( 'PRAI_COURSE_ASSISTANT_FILE', __FILE__ );

register_activation_hook(
	__FILE__,
	static function () {
		add_option( 'prai_course_assistant_settings', array(), '', false );
		add_option( 'prai_course_assistant_status', array(), '', false );
	}
);

register_deactivation_hook(
	__FILE__,
	static function () {
		// Nothing runs in the background. Settings are kept, so reactivating resumes where it left off.
	}
);

add_action(
	'prai_connect_loaded',
	static function () {
		if ( class_exists( 'PRAI_Connect_Addon' ) ) {
			require_once plugin_dir_path( __FILE__ ) . 'includes/class-pr-ai-course-assistant.php';
			( new PRAI_Course_Assistant( __FILE__ ) )->init();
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
		printf( '<div class="notice notice-error"><p>%s</p></div>', esc_html( 'PR AI Course Assistant ' . $problem . ' Until then it does nothing.' ) );
	}
);
