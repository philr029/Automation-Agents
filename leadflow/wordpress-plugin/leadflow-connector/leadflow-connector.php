<?php
/**
 * Plugin Name:       LeadFlow Connector
 * Description:       Read-only, authenticated access to Flamingo inbound messages for the internal LeadFlow reconciliation service, plus optional signed Contact Form 7 submission events. Exposes nothing publicly.
 * Version:           1.0.0
 * Requires at least: 5.6
 * Requires PHP:      7.4
 * License:           GPL-2.0-or-later
 *
 * Why this exists: Flamingo registers its post types with show_in_rest = false and Contact Form 7's
 * REST namespace has no route for stored submissions, so there is no supported API to read them.
 * This plugin adds one narrow, read-only route instead of exposing the WordPress database.
 *
 * Security model
 *  - Every route requires an authenticated user holding the dedicated capability
 *    `leadflow_read_submissions`. Activation creates the role "LeadFlow Reader" with that capability
 *    and nothing else beyond `read`. Authenticate with a WordPress Application Password for a
 *    service account in that role (Application Passwords require HTTPS).
 *  - Anonymous requests receive 401; authenticated users without the capability receive 403.
 *  - GET only. Nothing is created, changed, deleted or marked as read.
 *  - Only allow-listed form fields are returned (see LEADFLOW_ALLOWED_FIELDS). IP addresses, user
 *    agents and uploaded files are never returned.
 *  - Outbound events are sent only to an https URL defined in wp-config.php and are signed with
 *    HMAC-SHA256 over "<timestamp>.<body>" with a per-delivery id for replay protection.
 *
 * Configuration (wp-config.php — keep secrets out of the database):
 *   define( 'LEADFLOW_ALLOWED_FIELDS', 'your-name,your-email,your-tel,your-company,your-message,your-subject' ); // optional
 *   define( 'LEADFLOW_WEBHOOK_URL',    'https://leadflow.example.org/api/webhooks/<source-key>' );               // optional
 *   define( 'LEADFLOW_WEBHOOK_SECRET', '<long random string, also stored on the LeadFlow source>' );            // optional
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const LEADFLOW_CONNECTOR_VERSION = '1.0.0';
const LEADFLOW_CAPABILITY        = 'leadflow_read_submissions';
const LEADFLOW_ROLE              = 'leadflow_reader';
const LEADFLOW_MAX_VALUE_LENGTH  = 5000;

register_activation_hook(
	__FILE__,
	static function () {
		add_role( LEADFLOW_ROLE, 'LeadFlow Reader', array( 'read' => true, LEADFLOW_CAPABILITY => true ) );
	}
);

register_deactivation_hook(
	__FILE__,
	static function () {
		remove_role( LEADFLOW_ROLE );
	}
);

/** Capability check shared by every route. */
function leadflow_permission_check() {
	if ( ! is_user_logged_in() ) {
		return new WP_Error( 'leadflow_unauthenticated', 'Authentication required.', array( 'status' => 401 ) );
	}
	if ( ! current_user_can( LEADFLOW_CAPABILITY ) ) {
		return new WP_Error( 'leadflow_forbidden', 'This account may not read submissions.', array( 'status' => 403 ) );
	}
	return true;
}

/** Field names that may leave the site. Empty list = every form field except internal ones. */
function leadflow_allowed_fields() {
	$raw = defined( 'LEADFLOW_ALLOWED_FIELDS' ) ? (string) LEADFLOW_ALLOWED_FIELDS : '';
	$set = array_filter( array_map( 'trim', explode( ',', $raw ) ) );
	return apply_filters( 'leadflow_allowed_fields', $set );
}

/** Reduce a posted-data array to plain, bounded, allow-listed strings. */
function leadflow_clean_fields( $fields ) {
	$allowed = leadflow_allowed_fields();
	$out     = array();
	foreach ( (array) $fields as $key => $value ) {
		$key = (string) $key;
		if ( '' === $key || '_' === $key[0] || 0 === strpos( $key, 'g-recaptcha' ) ) {
			continue; // internal CF7 fields and captcha tokens
		}
		if ( $allowed && ! in_array( $key, $allowed, true ) ) {
			continue;
		}
		if ( is_array( $value ) ) {
			$value = implode( ', ', array_map( 'strval', array_filter( $value, 'is_scalar' ) ) );
		}
		if ( ! is_scalar( $value ) ) {
			continue;
		}
		$out[ $key ] = mb_substr( wp_strip_all_tags( (string) $value ), 0, LEADFLOW_MAX_VALUE_LENGTH );
	}
	return $out;
}

/** Page URL only, from Contact Form 7's recorded meta. Never the IP address or user agent. */
function leadflow_page_url( $meta ) {
	$meta = (array) $meta;
	foreach ( array( 'url', 'post_url' ) as $key ) {
		if ( ! empty( $meta[ $key ] ) && is_string( $meta[ $key ] ) ) {
			return esc_url_raw( $meta[ $key ] );
		}
	}
	return null;
}

function leadflow_parse_time( $value ) {
	$ts = is_string( $value ) ? strtotime( $value ) : false;
	return false === $ts ? null : $ts;
}

add_action(
	'rest_api_init',
	static function () {
		register_rest_route(
			'leadflow/v1',
			'/health',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'permission_callback' => 'leadflow_permission_check',
				'callback'            => static function () {
					return rest_ensure_response(
						array(
							'version'  => LEADFLOW_CONNECTOR_VERSION,
							'flamingo' => class_exists( 'Flamingo_Inbound_Message' ),
							'cf7'      => defined( 'WPCF7_VERSION' ) ? WPCF7_VERSION : null,
							'push'     => leadflow_push_configured(),
						)
					);
				},
			)
		);

		register_rest_route(
			'leadflow/v1',
			'/submissions',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'permission_callback' => 'leadflow_permission_check',
				'callback'            => 'leadflow_list_submissions',
				'args'                => array(
					'after'    => array( 'type' => 'string', 'required' => true, 'validate_callback' => static function ( $v ) { return null !== leadflow_parse_time( $v ); } ),
					'before'   => array( 'type' => 'string', 'validate_callback' => static function ( $v ) { return null !== leadflow_parse_time( $v ); } ),
					'page'     => array( 'type' => 'integer', 'default' => 1, 'minimum' => 1 ),
					'per_page' => array( 'type' => 'integer', 'default' => 50, 'minimum' => 1, 'maximum' => 100 ),
				),
			)
		);
	}
);

function leadflow_list_submissions( WP_REST_Request $request ) {
	if ( ! class_exists( 'Flamingo_Inbound_Message' ) ) {
		return new WP_Error( 'leadflow_flamingo_missing', 'Flamingo is not active on this site.', array( 'status' => 503 ) );
	}

	$range = array(
		'column'    => 'post_date_gmt',
		'after'     => gmdate( 'Y-m-d H:i:s', leadflow_parse_time( $request['after'] ) ),
		'inclusive' => true,
	);
	if ( ! empty( $request['before'] ) ) {
		$range['before'] = gmdate( 'Y-m-d H:i:s', leadflow_parse_time( $request['before'] ) );
	}

	$query = new WP_Query(
		array(
			'post_type'      => Flamingo_Inbound_Message::post_type,
			'post_status'    => array( 'publish', Flamingo_Inbound_Message::spam_status ),
			'posts_per_page' => (int) $request['per_page'],
			'paged'          => (int) $request['page'],
			'orderby'        => 'date',
			'order'          => 'ASC',
			'date_query'     => array( $range ),
			'no_found_rows'  => false,
		)
	);

	$items = array();
	foreach ( $query->posts as $post ) {
		$message = new Flamingo_Inbound_Message( $post );
		$channel = isset( $message->channel ) ? (string) $message->channel : '';
		$term    = $channel ? get_term_by( 'slug', $channel, Flamingo_Inbound_Message::channel_taxonomy ) : false;
		$hash    = get_post_meta( $post->ID, '_hash', true );
		$status  = get_post_meta( $post->ID, '_submission_status', true );
		$consent = get_post_meta( $post->ID, '_consent', true );

		$items[] = array(
			'id'           => (int) $post->ID,
			'hash'         => $hash ? (string) $hash : null,
			'channel'      => $channel,
			'form_title'   => $term && ! is_wp_error( $term ) ? $term->name : null,
			'submitted_at' => mysql_to_rfc3339( $post->post_date_gmt ) . 'Z',
			'status'       => $status ? (string) $status : null,
			'spam'         => Flamingo_Inbound_Message::spam_status === $post->post_status,
			'subject'      => isset( $message->subject ) ? mb_substr( wp_strip_all_tags( (string) $message->subject ), 0, 500 ) : null,
			'from_name'    => isset( $message->from_name ) ? (string) $message->from_name : null,
			'from_email'   => isset( $message->from_email ) ? sanitize_email( (string) $message->from_email ) : null,
			'fields'       => leadflow_clean_fields( isset( $message->fields ) ? $message->fields : array() ),
			'url'          => leadflow_page_url( isset( $message->meta ) ? $message->meta : array() ),
			'consent'      => is_array( $consent ) ? array_map( 'wp_strip_all_tags', array_filter( $consent, 'is_scalar' ) ) : new stdClass(),
			'origin'       => 'flamingo',
		);
	}

	$response = rest_ensure_response(
		array(
			'items'       => $items,
			'total'       => (int) $query->found_posts,
			'total_pages' => max( 1, (int) $query->max_num_pages ),
		)
	);
	$response->header( 'Cache-Control', 'no-store' );
	return $response;
}

function leadflow_push_configured() {
	return defined( 'LEADFLOW_WEBHOOK_URL' ) && defined( 'LEADFLOW_WEBHOOK_SECRET' )
		&& 0 === strpos( (string) LEADFLOW_WEBHOOK_URL, 'https://' ) && strlen( (string) LEADFLOW_WEBHOOK_SECRET ) >= 32;
}

/**
 * Optional near-real-time event when Contact Form 7 finishes handling a submission.
 * Sent for accepted submissions (mail sent or mail failed) so a failed notification email is
 * still visible to LeadFlow. The request is non-blocking: the visitor's form response never waits.
 */
add_action(
	'wpcf7_submit',
	static function ( $contact_form, $result ) {
		if ( ! leadflow_push_configured() || ! class_exists( 'WPCF7_Submission' ) ) {
			return;
		}
		$status = isset( $result['status'] ) ? (string) $result['status'] : '';
		if ( ! in_array( $status, array( 'mail_sent', 'mail_failed' ), true ) ) {
			return;
		}
		$submission = WPCF7_Submission::get_instance();
		if ( ! $submission ) {
			return;
		}
		$body = wp_json_encode(
			array(
				'submission' => array(
					'id'           => (string) $submission->get_posted_data_hash(),
					'hash'         => (string) $submission->get_posted_data_hash(),
					'channel'      => $contact_form->name(),
					'form_title'   => $contact_form->title(),
					'submitted_at' => gmdate( 'Y-m-d\TH:i:s\Z' ),
					'status'       => $status,
					'spam'         => false,
					'fields'       => leadflow_clean_fields( $submission->get_posted_data() ),
					'url'          => esc_url_raw( (string) $submission->get_meta( 'url' ) ),
				),
			)
		);
		$timestamp = time();
		wp_remote_post(
			LEADFLOW_WEBHOOK_URL,
			array(
				'timeout'     => 5,
				'blocking'    => false,
				'redirection' => 0,
				'headers'     => array(
					'Content-Type'         => 'application/json',
					'X-LeadFlow-Signature' => 't=' . $timestamp . ',v1=' . hash_hmac( 'sha256', $timestamp . '.' . $body, LEADFLOW_WEBHOOK_SECRET ),
					'X-LeadFlow-Delivery'  => wp_generate_uuid4(),
				),
				'body'        => $body,
			)
		);
	},
	10,
	2
);
