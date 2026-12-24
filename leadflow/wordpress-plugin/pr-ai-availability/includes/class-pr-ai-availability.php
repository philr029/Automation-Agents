<?php
/**
 * Availability: [prai_course_dates] and [prai_booking_form].
 *
 * Safety rules
 *  - A booking request is only ever described as received and awaiting review. The platform never
 *    answers "confirmed" and this plugin has no wording that says a place is booked.
 *  - A request is sent only after the platform has checked availability with the booking system
 *    (`authoritative: true`) and found enough places. If that check cannot be made, nothing is sent
 *    and the visitor is told so.
 *  - Availability that could not be refreshed is marked with its age for every visitor.
 *  - Booking details are not stored on this site; they go to the platform or nowhere.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Availability extends PRAI_Connect_Addon {
	const NONCE = 'prai_booking';

	protected $slug       = 'pr-ai-availability';
	protected $version    = PRAI_AVAILABILITY_VERSION;
	protected $name       = 'PR AI Availability';
	protected $capability = 'availability';

	/** @var array{state:string,reference:string,errors:array<string,string>,values:array<string,string>,key:string,session:string} */
	private $outcome = array( 'state' => '', 'reference' => '', 'errors' => array(), 'values' => array(), 'key' => '', 'session' => '' );

	protected function fields() {
		return array(
			'contact_text'  => array( 'type' => 'text', 'label' => 'How to contact you', 'default' => 'Please contact us for help.', 'description' => 'Shown when availability is unknown or a request cannot be placed. Include a telephone number or email address.' ),
			'limited_below' => array( 'type' => 'number', 'label' => 'Show “Limited” at or below this many places', 'default' => 3, 'min' => 1, 'max' => 50 ),
			'max_places'    => array( 'type' => 'number', 'label' => 'Most places in one request', 'default' => 6, 'min' => 1, 'max' => 50 ),
			'booking_links' => array( 'type' => 'checkbox', 'label' => 'Show a “Request a place” link beside each date', 'default' => 1, 'description' => 'Needs the platform to offer “bookings” to this site.' ),
			'rate_limit'    => array( 'type' => 'number', 'label' => 'Requests allowed per address in ten minutes', 'default' => 5, 'min' => 1, 'max' => 100 ),
		);
	}

	protected function boot() {
		add_shortcode( 'prai_course_dates', array( $this, 'shortcode_dates' ) );
		add_shortcode( 'prai_booking_form', array( $this, 'shortcode_form' ) );
		add_action( 'template_redirect', array( $this, 'handle' ) );
	}

	/** @return array{result:array,stale:bool,updated:int,items:array<string,array<string,mixed>>} Upcoming sessions by id. */
	private function sessions() {
		$result = $this->fetch( 'catalog/sessions', 300 );
		$data   = is_array( $result['data'] ) ? $result['data'] : array();
		$items  = array();
		foreach ( is_array( $data['items'] ?? null ) ? $data['items'] : array() as $item ) {
			$starts = is_array( $item ) ? strtotime( (string) ( $item['starts_at'] ?? '' ) ) : false;
			if ( $starts && $starts > time() && ! empty( $item['id'] ) && ! in_array( strtolower( (string) ( $item['status'] ?? '' ) ), array( 'cancelled', 'canceled', 'completed' ), true ) ) {
				$item['starts']               = $starts;
				$items[ (string) $item['id'] ] = $item;
			}
		}
		uasort( $items, static function ( $a, $b ) { return $a['starts'] <=> $b['starts']; } );
		$synced = (int) ( $data['synced_at'] ?? 0 );
		return array( 'result' => $result, 'stale' => $result['stale'] || ! empty( $data['stale'] ), 'updated' => $synced > 0 ? min( $synced, $result['fetched_at'] ? $result['fetched_at'] : $synced ) : $result['fetched_at'], 'items' => $items );
	}

	/** Turn a course code or id (or, when empty, the course page being viewed) into a platform course id. */
	private function course_id( $course ) {
		$course = trim( (string) $course );
		if ( '' === $course ) {
			return (string) get_post_meta( (int) get_the_ID(), '_prai_course_id', true );
		}
		if ( preg_match( '/^[0-9a-f-]{36}$/i', $course ) ) {
			return $course;
		}
		$result = $this->fetch( 'catalog/courses', 900 );
		foreach ( is_array( $result['data']['items'] ?? null ) ? $result['data']['items'] : array() as $item ) {
			if ( is_array( $item ) && 0 === strcasecmp( (string) ( $item['code'] ?? '' ), $course ) ) {
				return (string) ( $item['id'] ?? '' );
			}
		}
		return '';
	}

	private function places_text( $item ) {
		if ( ! array_key_exists( 'places_left', $item ) || null === $item['places_left'] || ! is_numeric( $item['places_left'] ) ) {
			return 'Contact us';
		}
		$left = (int) $item['places_left'];
		return $left <= 0 ? 'Full' : ( $left <= (int) $this->setting( 'limited_below' ) ? 'Limited' : 'Available' );
	}

	private static function when( $item ) {
		return wp_date( 'j F Y, H:i', (int) $item['starts'] ) . ( ! empty( $item['location'] ) ? ' — ' . sanitize_text_field( (string) $item['location'] ) : '' );
	}

	/** [prai_course_dates course="CODE or id"] */
	public function shortcode_dates( $atts ) {
		$atts     = shortcode_atts( array( 'course' => '' ), $atts, 'prai_course_dates' );
		$course   = $this->course_id( $atts['course'] );
		$sessions = $this->sessions();
		$contact  = esc_html( (string) $this->setting( 'contact_text' ) );
		$rows     = array_filter( $sessions['items'], static function ( $item ) use ( $course ) { return '' !== $course && (string) ( $item['course_id'] ?? '' ) === $course; } );
		$out      = '<div class="prai-course-dates">';
		if ( null === $sessions['result']['data'] ) {
			return $out . '<p>' . esc_html( 'Course dates cannot be shown right now.' ) . ' ' . $contact . '</p>' . $this->stale_note( $sessions['result'] ) . '</div>';
		}
		if ( empty( $rows ) ) {
			return $out . '<p>' . esc_html( 'There are no upcoming dates listed for this course.' ) . ' ' . $contact . '</p></div>';
		}
		$links = ! empty( $this->setting( 'booking_links' ) ) && $this->ready( 'bookings' );
		$out  .= '<table><thead><tr><th scope="col">' . esc_html( 'Date' ) . '</th><th scope="col">' . esc_html( 'Delivery' ) . '</th><th scope="col">' . esc_html( 'Places' ) . '</th>' . ( $links ? '<th scope="col"><span class="screen-reader-text">' . esc_html( 'Request' ) . '</span></th>' : '' ) . '</tr></thead><tbody>';
		foreach ( $rows as $id => $item ) {
			$places = $this->places_text( $item );
			$out   .= '<tr><td>' . esc_html( self::when( $item ) ) . '</td><td>' . esc_html( sanitize_text_field( (string) ( $item['delivery'] ?? '' ) ) ) . '</td><td>' . esc_html( $places ) . '</td>';
			if ( $links ) {
				$out .= '<td>' . ( 'Full' === $places ? '' : '<a href="' . esc_url( add_query_arg( 'prai_session', rawurlencode( $id ), get_permalink() ) . '#prai-booking' ) . '">' . esc_html( 'Request a place' ) . '</a>' ) . '</td>';
			}
			$out .= '</tr>';
		}
		$out .= '</tbody></table>';
		if ( $sessions['stale'] ) {
			// Shown to everyone: a visitor must be able to tell that the figures may have moved on.
			$out .= '<p class="prai-availability-age">' . esc_html( 'Availability last updated ' . ( $sessions['updated'] ? wp_date( 'j F Y, H:i', $sessions['updated'] ) : 'at an unknown time' ) . '. It may have changed since.' ) . ' ' . $contact . '</p>';
		}
		$chosen = isset( $_GET['prai_session'] ) ? sanitize_text_field( (string) wp_unslash( $_GET['prai_session'] ) ) : $this->outcome['session']; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only choice of which form to show.
		if ( $links && '' !== $chosen && isset( $rows[ $chosen ] ) ) {
			$out .= $this->shortcode_form( array( 'session' => $chosen ) );
		}
		return $out . '</div>';
	}

	/* ---------- Booking requests ---------- */

	public function handle() {
		if ( 'POST' !== ( $_SERVER['REQUEST_METHOD'] ?? '' ) || ! isset( $_POST['prai_booking_nonce'] ) ) {
			return;
		}
		nocache_headers();
		$post   = wp_unslash( $_POST ); // phpcs:ignore WordPress.Security.NonceVerification.Missing,WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- each value is sanitised below.
		$text   = static function ( $key, $max ) use ( $post ) {
			return substr( sanitize_text_field( is_scalar( $post[ $key ] ?? null ) ? (string) $post[ $key ] : '' ), 0, $max );
		};
		$values = array( 'name' => $text( 'prai_name', 120 ), 'email' => substr( sanitize_email( $text( 'prai_email', 190 ) ), 0, 190 ), 'phone' => $text( 'prai_phone', 40 ), 'company' => $text( 'prai_company', 120 ), 'places' => (string) (int) $text( 'prai_places', 3 ) );
		$render = preg_replace( '/[^a-f0-9-]/', '', strtolower( $text( 'prai_key', 36 ) ) );
		$o      = array( 'state' => '', 'reference' => '', 'errors' => array(), 'values' => $values, 'key' => $render, 'session' => $text( 'prai_session', 64 ) );
		$places = (int) $values['places'];
		if ( ! wp_verify_nonce( $text( 'prai_booking_nonce', 20 ), self::NONCE ) || 36 !== strlen( $render ) ) {
			$o['errors']['form'] = 'This form has expired. Please reload the page and try again.';
		} elseif ( '' !== $text( 'prai_website', 200 ) ) {
			$o['state'] = 'ignored'; // Honeypot filled in: an automated submission. Nothing is sent.
		} else {
			if ( '' === $values['name'] ) {
				$o['errors']['name'] = 'Enter your name.';
			}
			if ( ! is_email( $values['email'] ) ) {
				$o['errors']['email'] = 'Enter a valid email address.';
			}
			if ( $places < 1 || $places > (int) $this->setting( 'max_places' ) ) {
				$o['errors']['places'] = 'Enter a number of places between 1 and ' . (int) $this->setting( 'max_places' ) . '.';
			}
			$sessions = $this->sessions();
			if ( ! isset( $sessions['items'][ $o['session'] ] ) ) {
				$o['errors']['form'] = 'That course date is no longer listed. Please choose another date.';
			} elseif ( ! $o['errors'] && ! $this->rate_ok( 'booking', (int) $this->setting( 'rate_limit' ) ) ) {
				$o['errors']['form'] = 'Too many requests have been sent from your connection. Please try again in a few minutes.';
			}
		}
		if ( ! $o['errors'] && '' === $o['state'] ) {
			list( $o['state'], $o['reference'] ) = $this->request_place( $o['session'], $places, $values, $render );
		}
		$this->outcome = $o;
	}

	/** Ask the platform to check availability, then place the request. @return array{0:string,1:string} state, reference */
	private function request_place( $session, $places, $values, $render ) {
		$check = $this->post( 'availability/check', array( 'session_id' => $session, 'places' => $places ) );
		if ( is_wp_error( $check ) || empty( $check['authoritative'] ) || ! array_key_exists( 'available', $check ) ) {
			return array( 'unverified', '' );
		}
		if ( true !== $check['available'] ) {
			return array( 'unavailable', '' );
		}
		// Derived from the form's render key and what was entered, so a second press of the button repeats the same request.
		$hash   = hash( 'sha256', $render . '|' . $session . '|' . $places . '|' . strtolower( $values['email'] ) );
		$key    = sprintf( '%s-%s-4%s-8%s-%s', substr( $hash, 0, 8 ), substr( $hash, 8, 4 ), substr( $hash, 13, 3 ), substr( $hash, 17, 3 ), substr( $hash, 20, 12 ) );
		$answer = $this->post( 'bookings', array( 'session_id' => $session, 'places' => $places, 'idempotency_key' => $key, 'contact' => array( 'name' => $values['name'], 'email' => $values['email'], 'phone' => $values['phone'], 'company' => $values['company'] ) ), 'bookings' );
		if ( is_wp_error( $answer ) ) {
			$this->report_once( 'booking_failed', 'A booking request could not be passed to the platform: ' . $answer->get_error_message() );
			return array( 'unverified', '' );
		}
		$status    = (string) ( $answer['status'] ?? '' );
		$reference = preg_match( '/^[A-Za-z0-9-]{1,24}$/', (string) ( $answer['reference'] ?? '' ) ) ? (string) $answer['reference'] : '';
		// Anything other than the two definite answers, including a status this version does not know, is treated as not placed.
		return 'pending_review' === $status && '' !== $reference ? array( 'received', $reference ) : array( 'unavailable' === $status ? 'unavailable' : 'unverified', '' );
	}

	/** [prai_booking_form session="id"] */
	public function shortcode_form( $atts ) {
		$atts     = shortcode_atts( array( 'session' => '' ), $atts, 'prai_booking_form' );
		$session  = sanitize_text_field( (string) $atts['session'] );
		$sessions = $this->sessions();
		$contact  = esc_html( (string) $this->setting( 'contact_text' ) );
		$o        = $this->outcome['session'] === $session ? $this->outcome : array( 'state' => '', 'reference' => '', 'errors' => array(), 'values' => array(), 'key' => '', 'session' => $session );
		$out      = '<div class="prai-booking" id="prai-booking">';
		if ( 'received' === $o['state'] ) {
			return $out . '<p role="status">' . esc_html( 'Your request has been received (reference ' . $o['reference'] . '). We will confirm your place by email. This is not yet a confirmed booking.' ) . '</p></div>';
		}
		if ( 'ignored' === $o['state'] ) {
			return $out . '</div>';
		}
		if ( ! $this->ready( 'bookings' ) || ! isset( $sessions['items'][ $session ] ) ) {
			return $out . '<p>' . esc_html( 'Requests cannot be taken online for this date right now.' ) . ' ' . $contact . '</p></div>';
		}
		if ( 'unavailable' === $o['state'] ) {
			$out .= '<p role="alert">' . esc_html( 'Sorry, there are not enough places left on this date. Your request has not been placed.' ) . ' ' . $contact . '</p>';
		} elseif ( 'unverified' === $o['state'] ) {
			$out .= '<p role="alert">' . esc_html( 'We could not check availability just now; your request has not been placed. Please try again or contact us.' ) . ' ' . $contact . '</p>';
		}
		$value = static function ( $field ) use ( $o ) {
			return esc_attr( (string) ( $o['values'][ $field ] ?? '' ) );
		};
		$error = static function ( $field ) use ( $o ) {
			return isset( $o['errors'][ $field ] ) ? '<span class="prai-booking-error" id="prai-b-' . esc_attr( $field ) . '-error" role="alert">' . esc_html( $o['errors'][ $field ] ) . '</span>' : '';
		};
		$aria  = static function ( $field ) use ( $o ) {
			return isset( $o['errors'][ $field ] ) ? ' aria-invalid="true" aria-describedby="prai-b-' . esc_attr( $field ) . '-error"' : '';
		};
		$star  = ' <span class="prai-required" aria-hidden="true">*</span>';
		$out  .= '<form method="post" action="#prai-booking" novalidate><h3>' . esc_html( 'Request a place: ' . self::when( $sessions['items'][ $session ] ) ) . '</h3>';
		$out  .= isset( $o['errors']['form'] ) ? '<p class="prai-booking-error" role="alert">' . esc_html( $o['errors']['form'] ) . '</p>' : '';
		$out  .= '<p>' . esc_html( 'This sends a request, not a booking. A member of our team will reply by email. Fields marked * are required.' ) . '</p>';
		$out  .= '<p><label for="prai-b-name">' . esc_html( 'Your name' ) . $star . '</label><br><input type="text" id="prai-b-name" name="prai_name" value="' . $value( 'name' ) . '" maxlength="120" autocomplete="name" required' . $aria( 'name' ) . '> ' . $error( 'name' ) . '</p>';
		$out  .= '<p><label for="prai-b-email">' . esc_html( 'Email address' ) . $star . '</label><br><input type="email" id="prai-b-email" name="prai_email" value="' . $value( 'email' ) . '" maxlength="190" autocomplete="email" required' . $aria( 'email' ) . '> ' . $error( 'email' ) . '</p>';
		$out  .= '<p><label for="prai-b-phone">' . esc_html( 'Telephone (optional)' ) . '</label><br><input type="tel" id="prai-b-phone" name="prai_phone" value="' . $value( 'phone' ) . '" maxlength="40" autocomplete="tel"></p>';
		$out  .= '<p><label for="prai-b-company">' . esc_html( 'Organisation (optional)' ) . '</label><br><input type="text" id="prai-b-company" name="prai_company" value="' . $value( 'company' ) . '" maxlength="120" autocomplete="organization"></p>';
		$out  .= '<p><label for="prai-b-places">' . esc_html( 'Number of places' ) . $star . '</label><br><input type="number" id="prai-b-places" name="prai_places" value="' . esc_attr( (string) max( 1, (int) ( $o['values']['places'] ?? 1 ) ) ) . '" min="1" max="' . esc_attr( (string) (int) $this->setting( 'max_places' ) ) . '" required' . $aria( 'places' ) . '> ' . $error( 'places' ) . '</p>';
		$out  .= '<div style="position:absolute;left:-9999px" aria-hidden="true"><label for="prai-b-website">' . esc_html( 'Leave this field empty' ) . '</label><input type="text" id="prai-b-website" name="prai_website" value="" tabindex="-1" autocomplete="off"></div>';
		$out  .= '<input type="hidden" name="prai_session" value="' . esc_attr( $session ) . '"><input type="hidden" name="prai_key" value="' . esc_attr( '' !== $o['key'] ? $o['key'] : wp_generate_uuid4() ) . '">';
		$out  .= wp_nonce_field( self::NONCE, 'prai_booking_nonce', true, false );
		return $out . '<p><button type="submit">' . esc_html( 'Send request' ) . '</button></p></form></div>';
	}

	protected function render_extra() {
		$sessions = $this->sessions();
		echo '<h2>' . esc_html( 'Course dates held' ) . '</h2>';
		echo '<p>' . esc_html( sprintf( '%1$d upcoming date(s). Last updated %2$s. Booking requests: %3$s.', count( $sessions['items'] ), $sessions['updated'] ? human_time_diff( $sessions['updated'] ) . ' ago' : 'never', $this->ready( 'bookings' ) ? 'offered by the platform' : 'not offered by the platform, so no request form is shown' ) ) . '</p>';
		if ( $sessions['stale'] ) {
			echo '<div class="notice notice-warning inline"><p>' . esc_html( 'Availability could not be refreshed. ' . $sessions['result']['error'] . ' Visitors see the date it was last updated.' ) . '</p></div>';
		}
		echo '<p class="description">' . esc_html( 'Shortcodes: [prai_course_dates course="ABC101"] lists dates; [prai_booking_form session="…"] shows the request form for one date. A request is never shown as a confirmed booking.' ) . '</p>';
	}
}
