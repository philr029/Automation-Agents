<?php
/**
 * Lead Capture: [prai_enquiry_form], a local queue table, and delivery to `POST leads`.
 *
 * Order of work for every submission: validate → store in the queue table → thank the visitor →
 * try to deliver. Delivery failures never reach the visitor and never lose the enquiry: the row
 * stays queued and a five-minute cron retries it with the same idempotency key, so the platform
 * can recognise a repeat. Nothing personal is written to logs, reports or the admin list.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Lead_Capture extends PRAI_Connect_Addon {
	const NONCE = 'prai_enquiry';

	protected $slug       = 'pr-ai-lead-capture';
	protected $version    = PRAI_LEAD_CAPTURE_VERSION;
	protected $name       = 'PR AI Lead Capture';
	protected $capability = 'leads';

	/** @var array{state:string,errors:array<string,string>,values:array<string,string>,key:string} Outcome of the form posted in this request. */
	private $outcome = array( 'state' => '', 'errors' => array(), 'values' => array(), 'key' => '' );

	protected function fields() {
		return array(
			'consent_text'   => array( 'type' => 'text', 'label' => 'Consent wording', 'default' => 'I agree to be contacted about my enquiry.' ),
			'thanks_text'    => array( 'type' => 'text', 'label' => 'Thank-you message', 'default' => 'Thank you. Your enquiry has been received and we will be in touch.' ),
			'rate_limit'     => array( 'type' => 'number', 'label' => 'Enquiries allowed per address in ten minutes', 'default' => 5, 'min' => 1, 'max' => 100 ),
			'max_attempts'   => array( 'type' => 'number', 'label' => 'Delivery attempts before giving up', 'default' => 20, 'min' => 1, 'max' => 500, 'description' => 'Attempts are five minutes apart. An enquiry that runs out of attempts is kept here as failed until you retry it.' ),
			'retention_days' => array( 'type' => 'number', 'label' => 'Remove delivered enquiries after (days)', 'default' => 30, 'min' => 1, 'max' => 365 ),
		);
	}

	protected function boot() {
		add_shortcode( 'prai_enquiry_form', array( $this, 'shortcode' ) );
		add_action( 'template_redirect', array( $this, 'handle' ) );
		add_action( 'prai_lead_capture_cron', array( $this, 'cron' ) );
		add_action( 'admin_post_' . $this->action( 'retry' ), array( $this, 'retry_now' ) );
		add_action( 'admin_post_' . $this->action( 'requeue' ), array( $this, 'requeue' ) );
		add_action( 'admin_notices', array( $this, 'failed_notice' ) );
	}

	private static function table() {
		global $wpdb;
		return $wpdb->prefix . 'prai_lead_queue';
	}

	/* ---------- The form ---------- */

	public function handle() {
		if ( 'POST' !== ( $_SERVER['REQUEST_METHOD'] ?? '' ) || ! isset( $_POST['prai_enquiry_nonce'] ) ) {
			return;
		}
		nocache_headers();
		$post   = wp_unslash( $_POST ); // phpcs:ignore WordPress.Security.NonceVerification.Missing,WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- each value is sanitised below.
		$text   = static function ( $key, $max ) use ( $post ) {
			return substr( sanitize_text_field( is_scalar( $post[ $key ] ?? null ) ? (string) $post[ $key ] : '' ), 0, $max );
		};
		$values = array(
			'name'        => $text( 'prai_name', 120 ),
			'email'       => substr( sanitize_email( is_scalar( $post['prai_email'] ?? null ) ? (string) $post['prai_email'] : '' ), 0, 190 ),
			'phone'       => $text( 'prai_phone', 40 ),
			'company'     => $text( 'prai_company', 120 ),
			'message'     => substr( sanitize_textarea_field( is_scalar( $post['prai_message'] ?? null ) ? (string) $post['prai_message'] : '' ), 0, 4000 ),
			'course_code' => $text( 'prai_course_code', 40 ),
		);
		$render = preg_replace( '/[^a-f0-9-]/', '', strtolower( $text( 'prai_key', 36 ) ) );
		$this->outcome['values'] = $values;
		$this->outcome['key']    = $render;
		if ( ! wp_verify_nonce( $text( 'prai_enquiry_nonce', 20 ), self::NONCE ) ) {
			$this->outcome['errors']['form'] = 'This form has expired. Please reload the page and try again.';
			return;
		}
		if ( '' !== $text( 'prai_website', 200 ) ) {
			// The hidden field was filled in: an automated submission. Say thank you and store nothing.
			$this->outcome['state'] = 'thanks';
			return;
		}
		$errors = array();
		if ( '' === $values['name'] ) {
			$errors['name'] = 'Enter your name.';
		}
		if ( ! is_email( $values['email'] ) ) {
			$errors['email'] = 'Enter a valid email address.';
		}
		if ( '' === $values['message'] ) {
			$errors['message'] = 'Enter your message.';
		}
		if ( empty( $post['prai_consent'] ) ) {
			$errors['consent'] = 'Tick the box to continue.';
		}
		if ( 36 !== strlen( $render ) ) {
			$errors['form'] = 'This form has expired. Please reload the page and try again.';
		}
		if ( ! $errors && ! $this->rate_ok( 'enquiry', (int) $this->setting( 'rate_limit' ) ) ) {
			$errors['form'] = 'Too many enquiries have been sent from your connection. Please try again in a few minutes.';
		}
		if ( $errors ) {
			$this->outcome['errors'] = $errors;
			return;
		}
		// The key is derived from the form's render key and what was entered: pressing submit twice gives
		// the same key, while two visitors served the same cached page do not collide.
		$hash    = hash( 'sha256', $render . '|' . wp_json_encode( $values ) );
		$key     = sprintf( '%s-%s-4%s-8%s-%s', substr( $hash, 0, 8 ), substr( $hash, 8, 4 ), substr( $hash, 13, 3 ), substr( $hash, 17, 3 ), substr( $hash, 20, 12 ) );
		$path    = (string) wp_parse_url( home_url( (string) wp_unslash( $_SERVER['REQUEST_URI'] ?? '/' ) ), PHP_URL_PATH ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		$payload = array( 'form' => 'enquiry', 'idempotency_key' => $key, 'submitted_at' => gmdate( 'Y-m-d\TH:i:s\Z' ), 'page_url' => esc_url_raw( home_url( $path ) ), 'consent' => true, 'fields' => $values );
		$row_id  = $this->store( $key, $payload );
		if ( ! $row_id ) {
			$this->outcome['errors']['form'] = 'Sorry, your enquiry could not be saved. Please contact us directly.';
			$this->report_once( 'store_failed', 'An enquiry could not be saved to the queue table.' );
			return;
		}
		$this->outcome = array( 'state' => 'thanks', 'errors' => array(), 'values' => array(), 'key' => '' );
		$this->send( $row_id );
	}

	/** Insert the row, or find the existing one when the same submission arrives twice. Returns its id, or 0. */
	private function store( $key, $payload ) {
		global $wpdb;
		$table = self::table();
		$found = (int) $wpdb->get_var( $wpdb->prepare( "SELECT id FROM {$table} WHERE idempotency_key = %s", $key ) ); // phpcs:ignore WordPress.DB
		if ( $found ) {
			return $found;
		}
		$ok = $wpdb->insert( $table, array( 'idempotency_key' => $key, 'payload' => wp_json_encode( $payload ), 'status' => 'queued', 'attempts' => 0, 'last_error' => '', 'created_at' => current_time( 'mysql', true ) ), array( '%s', '%s', '%s', '%d', '%s', '%s' ) ); // phpcs:ignore WordPress.DB
		return $ok ? (int) $wpdb->insert_id : 0;
	}

	public function shortcode( $atts ) {
		$atts = shortcode_atts( array( 'course' => '' ), $atts, 'prai_enquiry_form' );
		$o    = $this->outcome;
		if ( 'thanks' === $o['state'] ) {
			return '<div class="prai-enquiry" id="prai-enquiry"><p class="prai-enquiry-thanks" role="status">' . esc_html( (string) $this->setting( 'thanks_text' ) ) . '</p></div>';
		}
		$value = static function ( $field ) use ( $o ) {
			return esc_attr( (string) ( $o['values'][ $field ] ?? '' ) );
		};
		$error = static function ( $field ) use ( $o ) {
			return isset( $o['errors'][ $field ] ) ? '<span class="prai-enquiry-error" id="prai-' . esc_attr( $field ) . '-error" role="alert">' . esc_html( $o['errors'][ $field ] ) . '</span>' : '';
		};
		$aria  = static function ( $field ) use ( $o ) {
			return isset( $o['errors'][ $field ] ) ? ' aria-invalid="true" aria-describedby="prai-' . esc_attr( $field ) . '-error"' : '';
		};
		$star  = ' <span class="prai-required" aria-hidden="true">*</span>';
		$key   = '' !== $o['key'] ? $o['key'] : wp_generate_uuid4();
		$code  = '' !== (string) ( $o['values']['course_code'] ?? '' ) ? $o['values']['course_code'] : sanitize_text_field( (string) $atts['course'] );
		$out   = '<form class="prai-enquiry" id="prai-enquiry" method="post" action="#prai-enquiry" novalidate>';
		$out  .= isset( $o['errors']['form'] ) ? '<p class="prai-enquiry-error" role="alert">' . esc_html( $o['errors']['form'] ) . '</p>' : '';
		$out  .= '<p class="prai-enquiry-hint">' . esc_html( 'Fields marked * are required.' ) . '</p>';
		$out  .= '<p><label for="prai-name">' . esc_html( 'Your name' ) . $star . '</label><br><input type="text" id="prai-name" name="prai_name" value="' . $value( 'name' ) . '" maxlength="120" autocomplete="name" required' . $aria( 'name' ) . '> ' . $error( 'name' ) . '</p>';
		$out  .= '<p><label for="prai-email">' . esc_html( 'Email address' ) . $star . '</label><br><input type="email" id="prai-email" name="prai_email" value="' . $value( 'email' ) . '" maxlength="190" autocomplete="email" required' . $aria( 'email' ) . '> ' . $error( 'email' ) . '</p>';
		$out  .= '<p><label for="prai-phone">' . esc_html( 'Telephone (optional)' ) . '</label><br><input type="tel" id="prai-phone" name="prai_phone" value="' . $value( 'phone' ) . '" maxlength="40" autocomplete="tel"></p>';
		$out  .= '<p><label for="prai-company">' . esc_html( 'Organisation (optional)' ) . '</label><br><input type="text" id="prai-company" name="prai_company" value="' . $value( 'company' ) . '" maxlength="120" autocomplete="organization"></p>';
		$out  .= '<p><label for="prai-message">' . esc_html( 'Your message' ) . $star . '</label><br><textarea id="prai-message" name="prai_message" rows="5" maxlength="4000" required' . $aria( 'message' ) . '>' . esc_textarea( (string) ( $o['values']['message'] ?? '' ) ) . '</textarea> ' . $error( 'message' ) . '</p>';
		// Honeypot: hidden from people and from assistive technology; only automated submissions fill it in.
		$out  .= '<div style="position:absolute;left:-9999px" aria-hidden="true"><label for="prai-website">' . esc_html( 'Leave this field empty' ) . '</label><input type="text" id="prai-website" name="prai_website" value="" tabindex="-1" autocomplete="off"></div>';
		$out  .= '<p><input type="checkbox" id="prai-consent" name="prai_consent" value="1" required' . $aria( 'consent' ) . '> <label for="prai-consent">' . esc_html( (string) $this->setting( 'consent_text' ) ) . $star . '</label> ' . $error( 'consent' ) . '</p>';
		$out  .= '<input type="hidden" name="prai_course_code" value="' . esc_attr( $code ) . '"><input type="hidden" name="prai_key" value="' . esc_attr( $key ) . '">';
		$out  .= wp_nonce_field( self::NONCE, 'prai_enquiry_nonce', true, false );
		return $out . '<p><button type="submit">' . esc_html( 'Send enquiry' ) . '</button></p></form>';
	}

	/* ---------- Delivery ---------- */

	/** Try to deliver one queued row. Returns its new status. */
	public function send( $row_id ) {
		global $wpdb;
		$table = self::table();
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$table} WHERE id = %d AND status = %s", $row_id, 'queued' ) ); // phpcs:ignore WordPress.DB
		$body  = $row ? json_decode( (string) $row->payload, true ) : null;
		if ( ! $row ) {
			return '';
		}
		$answer   = is_array( $body ) ? $this->post( 'leads', $body ) : new WP_Error( 'prai_bad_row', 'The stored enquiry could not be read.', array( 'status' => 422 ) );
		$attempts = (int) $row->attempts + 1;
		if ( is_array( $answer ) && ! empty( $answer['accepted'] ) ) {
			$wpdb->update( $table, array( 'status' => 'sent', 'attempts' => $attempts, 'last_error' => '', 'sent_at' => current_time( 'mysql', true ) ), array( 'id' => (int) $row->id ), array( '%s', '%d', '%s', '%s' ), array( '%d' ) ); // phpcs:ignore WordPress.DB
			return 'sent';
		}
		$error  = is_wp_error( $answer ) ? $answer->get_error_message() : 'The platform did not accept the enquiry.';
		$data   = is_wp_error( $answer ) ? $answer->get_error_data() : null;
		$final  = is_array( $data ) && 422 === (int) ( $data['status'] ?? 0 );
		$status = ( $final || $attempts >= (int) $this->setting( 'max_attempts' ) ) ? 'failed' : 'queued';
		$wpdb->update( $table, array( 'status' => $status, 'attempts' => $attempts, 'last_error' => substr( $final ? 'Rejected by the platform as invalid; it will not be retried automatically.' : $error, 0, 250 ) ), array( 'id' => (int) $row->id ), array( '%s', '%d', '%s' ), array( '%d' ) ); // phpcs:ignore WordPress.DB
		if ( 'failed' === $status ) {
			update_option( 'prai_lead_capture_failed', 1, false );
			prai_connect()->report( $this->slug, 'error', $final ? 'lead_rejected' : 'lead_undelivered', $final ? 'The platform rejected a stored enquiry as invalid (queue row ' . (int) $row->id . ').' : 'A stored enquiry could not be delivered after ' . $attempts . ' attempts (queue row ' . (int) $row->id . ').' );
		}
		return $status;
	}

	/** Deliver what is waiting, oldest first, then remove delivered rows past the retention period. */
	public function cron( $limit = 50 ) {
		global $wpdb;
		$limit = (int) $limit > 0 ? (int) $limit : 50; // do_action() without arguments passes an empty string.
		if ( get_transient( 'prai_lead_capture_lock' ) ) {
			return 0;
		}
		set_transient( 'prai_lead_capture_lock', 1, 240 );
		$table = self::table();
		$sent  = 0;
		foreach ( (array) $wpdb->get_col( $wpdb->prepare( "SELECT id FROM {$table} WHERE status = %s ORDER BY id ASC LIMIT %d", 'queued', $limit ) ) as $row_id ) { // phpcs:ignore WordPress.DB
			$status = $this->send( (int) $row_id );
			$sent  += 'sent' === $status ? 1 : 0;
			if ( 'queued' === $status ) {
				break; // The platform is not answering; leave the rest for the next run rather than use up their attempts.
			}
		}
		$cutoff = gmdate( 'Y-m-d H:i:s', time() - max( 1, (int) $this->setting( 'retention_days' ) ) * DAY_IN_SECONDS );
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE status = %s AND sent_at IS NOT NULL AND sent_at < %s", 'sent', $cutoff ) ); // phpcs:ignore WordPress.DB
		delete_transient( 'prai_lead_capture_lock' );
		return $sent;
	}

	/* ---------- Administration ---------- */

	public function retry_now() {
		$this->guard( $this->action( 'retry' ) );
		delete_transient( 'prai_lead_capture_lock' );
		$this->done( sprintf( '%d enquiry(ies) delivered.', $this->cron() ) );
	}

	public function requeue() {
		global $wpdb;
		$this->guard( $this->action( 'requeue' ) );
		$table = self::table();
		$count = (int) $wpdb->query( $wpdb->prepare( "UPDATE {$table} SET status = %s, attempts = 0 WHERE status = %s", 'queued', 'failed' ) ); // phpcs:ignore WordPress.DB
		delete_option( 'prai_lead_capture_failed' );
		$this->done( sprintf( '%d failed enquiry(ies) put back in the queue. Select “Retry now” or wait for the next automatic attempt.', $count ) );
	}

	public function failed_notice() {
		if ( current_user_can( self::CAP ) && get_option( 'prai_lead_capture_failed' ) ) {
			printf( '<div class="notice notice-error"><p>%s <a href="%s">%s</a></p></div>', esc_html( 'PR AI Lead Capture: at least one enquiry could not be delivered to the platform. It is still stored on this site.' ), esc_url( $this->page_url() ), esc_html( 'Review the queue' ) );
		}
	}

	private static function mask( $email ) {
		$parts = explode( '@', (string) $email, 2 );
		return 2 === count( $parts ) ? substr( $parts[0], 0, 1 ) . '***@' . $parts[1] : '***';
	}

	protected function render_extra() {
		global $wpdb;
		$table  = self::table();
		$counts = array( 'queued' => 0, 'sent' => 0, 'failed' => 0 );
		foreach ( (array) $wpdb->get_results( $wpdb->prepare( "SELECT status, COUNT(*) AS n FROM {$table} WHERE id > %d GROUP BY status", 0 ) ) as $row ) { // phpcs:ignore WordPress.DB
			$counts[ (string) $row->status ] = (int) $row->n;
		}
		$rows = (array) $wpdb->get_results( $wpdb->prepare( "SELECT id, payload, status, attempts, last_error, created_at FROM {$table} WHERE status <> %s ORDER BY id ASC LIMIT %d", 'sent', 100 ) ); // phpcs:ignore WordPress.DB
		echo '<h2>' . esc_html( 'Delivery queue' ) . '</h2>';
		echo '<p>' . esc_html( sprintf( 'Waiting: %1$d. Failed: %2$d. Delivered and not yet removed: %3$d.', $counts['queued'], $counts['failed'], $counts['sent'] ) ) . '</p><p>';
		$this->button( 'retry', 'Retry now' );
		if ( $counts['failed'] ) {
			$this->button( 'requeue', 'Put failed enquiries back in the queue' );
		}
		echo '</p>';
		if ( $rows ) {
			echo '<table class="widefat striped" style="max-width:980px"><thead><tr><th>' . esc_html( 'Received (UTC)' ) . '</th><th>' . esc_html( 'From' ) . '</th><th>' . esc_html( 'Course' ) . '</th><th>' . esc_html( 'Status' ) . '</th><th>' . esc_html( 'Attempts' ) . '</th><th>' . esc_html( 'Last problem' ) . '</th></tr></thead><tbody>';
			foreach ( $rows as $row ) {
				$fields = json_decode( (string) $row->payload, true );
				$fields = is_array( $fields['fields'] ?? null ) ? $fields['fields'] : array();
				echo '<tr><td>' . esc_html( (string) $row->created_at ) . '</td><td>' . esc_html( self::mask( $fields['email'] ?? '' ) ) . '</td><td>' . esc_html( (string) ( $fields['course_code'] ?? '' ) ) . '</td><td>' . esc_html( 'failed' === $row->status ? 'Failed' : 'Waiting' ) . '</td><td>' . esc_html( (string) (int) $row->attempts ) . '</td><td>' . esc_html( (string) $row->last_error ) . '</td></tr>';
			}
			echo '</tbody></table><p class="description">' . esc_html( 'Email addresses are masked here on purpose. The full enquiry is delivered to the platform.' ) . '</p>';
		}
		echo '<p class="description">' . esc_html( 'Shortcode: [prai_enquiry_form] or [prai_enquiry_form course="ABC101"].' ) . '</p>';
	}
}
