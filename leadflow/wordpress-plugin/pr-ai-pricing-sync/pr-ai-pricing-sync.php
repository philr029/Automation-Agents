<?php
/**
 * Plugin Name:       PR AI Pricing Sync
 * Description:       Shows the course prices approved for the website on your PR AI Connect platform. Shows a neutral text when no price is published; never a guessed figure.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Requires Plugins:  pr-ai-connect-core
 * Author:            PR AI
 * License:           GPL-2.0-or-later
 * Text Domain:       pr-ai-pricing-sync
 *
 * This file only bootstraps. The plugin itself is includes/class-pr-ai-pricing-sync.php, which extends
 * PRAI_Connect_Addon from PR AI Connect Core 1.1.0 and is loaded only when Core is active. Without
 * Core this plugin does nothing except tell administrators what is missing.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'PRAI_PRICING_SYNC_VERSION', '1.0.0' );
define( 'PRAI_PRICING_SYNC_FILE', __FILE__ );

register_activation_hook(
	__FILE__,
	static function () {
		add_option( 'prai_pricing_sync_settings', array(), '', false );
		add_option( 'prai_pricing_sync_status', array(), '', false );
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
			require_once plugin_dir_path( __FILE__ ) . 'includes/class-pr-ai-pricing-sync.php';
			( new PRAI_Pricing_Sync( __FILE__ ) )->init();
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
		printf( '<div class="notice notice-error"><p>%s</p></div>', esc_html( 'PR AI Pricing Sync ' . $problem . ' Until then it does nothing.' ) );
	}
);
