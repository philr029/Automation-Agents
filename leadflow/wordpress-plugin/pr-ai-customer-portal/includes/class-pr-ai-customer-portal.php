<?php
/**
 * Customer Portal: [prai_my_bookings].
 *
 * Safety rules
 *  - Only a signed-in visitor sees anything, and only for the email address on their own WordPress
 *    account. The address is never taken from the page, a form or the URL.
 *  - The platform decides what that address may see (its own requests, plus an organisation's only
 *    when staff have granted it). This plugin shows what it is given and nothing else.
 *  - Nothing is cached or stored on this site, so one visitor can never be served another's list.
 *  - Roles allowed to use the portal are chosen by an administrator.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Customer_Portal extends PRAI_Connect_Addon {
	protected $slug       = 'pr-ai-customer-portal';
	protected $version    = PRAI_CUSTOMER_PORTAL_VERSION;
	protected $name       = 'PR AI Customer Portal';
	protected $capability = 'portal';

	const LABELS = array( 'pending_review' => 'Awaiting review', 'accepted' => 'Accepted', 'declined' => 'Declined' );

	protected function fields() {
		$roles = array( '' => 'Any signed-in user' );
		foreach ( wp_roles()->get_names() as $role => $label ) {
			$roles[ $role ] = translate_user_role( $label );
		}
		return array(
			'role'         => array( 'type' => 'select', 'label' => 'Who may use the portal', 'default' => '', 'options' => $roles, 'description' => 'Access to records is still decided by the platform for each email address.' ),
			'contact_text' => array( 'type' => 'text', 'label' => 'How to contact you', 'default' => 'Please contact us if something looks wrong.', 'description' => 'Shown when there is nothing to list or the list cannot be loaded.' ),
			'rate_limit'   => array( 'type' => 'number', 'label' => 'Page loads allowed per address in ten minutes', 'default' => 30, 'min' => 1, 'max' => 300 ),
		);
	}

	protected function boot() {
		add_shortcode( 'prai_my_bookings', array( $this, 'shortcode' ) );
		add_action( 'template_redirect', array( $this, 'no_cache' ) );
	}

	/** A page holding the portal must never be kept by a page cache or a shared proxy. */
	public function no_cache() {
		if ( is_singular() && has_shortcode( (string) get_post_field( 'post_content', get_queried_object_id() ), 'prai_my_bookings' ) ) {
			nocache_headers();
			if ( ! defined( 'DONOTCACHEPAGE' ) ) {
				define( 'DONOTCACHEPAGE', true );
			}
		}
	}

	private function allowed( $user ) {
		$role = (string) $this->setting( 'role' );
		return $user instanceof WP_User && $user->exists() && ( '' === $role || in_array( $role, (array) $user->roles, true ) );
	}

	/** [prai_my_bookings] */
	public function shortcode() {
		$contact = esc_html( (string) $this->setting( 'contact_text' ) );
		$out     = '<div class="prai-portal">';
		if ( ! is_user_logged_in() ) {
			return $out . '<p>' . esc_html( 'Please sign in to see your booking requests.' ) . ' <a href="' . esc_url( wp_login_url( (string) get_permalink() ) ) . '">' . esc_html( 'Sign in' ) . '</a></p></div>';
		}
		$user  = wp_get_current_user();
		$email = sanitize_email( (string) $user->user_email );
		if ( ! $this->allowed( $user ) || ! is_email( $email ) ) {
			return $out . '<p>' . esc_html( 'Your account does not have access to booking requests.' ) . ' ' . $contact . '</p></div>';
		}
		if ( ! $this->ready() || ! $this->rate_ok( 'portal', (int) $this->setting( 'rate_limit' ) ) ) {
			return $out . '<p>' . esc_html( 'Your booking requests cannot be shown right now. Please try again later.' ) . ' ' . $contact . '</p></div>';
		}
		$answer = $this->post( 'portal/bookings', array( 'email' => strtolower( $email ) ) );
		if ( is_wp_error( $answer ) || ! array_key_exists( 'authorised', $answer ) ) {
			$this->report_once( 'portal_failed', 'The customer portal could not load a list: ' . ( is_wp_error( $answer ) ? $answer->get_error_message() : 'unexpected answer' ), 'warning' );
			return $out . '<p>' . esc_html( 'Your booking requests cannot be shown right now. Please try again later.' ) . ' ' . $contact . '</p></div>';
		}
		if ( true !== $answer['authorised'] ) {
			return $out . '<p>' . esc_html( 'Online access has not been set up for your email address yet.' ) . ' ' . $contact . '</p></div>';
		}
		$items = array_filter( is_array( $answer['items'] ?? null ) ? $answer['items'] : array(), 'is_array' );
		if ( ! $items ) {
			return $out . '<p>' . esc_html( 'There are no booking requests to show.' ) . ' ' . $contact . '</p></div>';
		}
		$out .= '<table><caption>' . esc_html( 'Your booking requests' ) . '</caption><thead><tr><th scope="col">' . esc_html( 'Reference' ) . '</th><th scope="col">' . esc_html( 'Course' ) . '</th><th scope="col">' . esc_html( 'Date' ) . '</th><th scope="col">' . esc_html( 'Places' ) . '</th><th scope="col">' . esc_html( 'Status' ) . '</th></tr></thead><tbody>';
		foreach ( array_slice( $items, 0, 100 ) as $item ) {
			$starts = strtotime( (string) ( $item['starts_at'] ?? '' ) );
			$status = (string) ( $item['status'] ?? '' );
			$out   .= '<tr><td>' . esc_html( sanitize_text_field( (string) ( $item['reference'] ?? '' ) ) ) . '</td><td>' . esc_html( sanitize_text_field( (string) ( $item['course_title'] ?? '' ) ) ) . '</td><td>' . esc_html( $starts ? wp_date( 'j F Y, H:i', $starts ) : '—' ) . '</td><td>' . esc_html( (string) (int) ( $item['places'] ?? 0 ) ) . '</td><td>' . esc_html( self::LABELS[ $status ] ?? 'In progress' ) . '</td></tr>';
		}
		return $out . '</tbody></table><p><small>' . esc_html( 'A request is a confirmed booking only once its status is “Accepted” and you have our confirmation email.' ) . '</small></p></div>';
	}

	protected function render_extra() {
		echo '<p class="description">' . esc_html( 'Shortcode: [prai_my_bookings]. The platform must have the portal switched on for this site, and staff grant access per email address there (Booking Requests → Portal access). The email address used is the one on the visitor’s WordPress account; make sure your registration process verifies it.' ) . '</p>';
	}
}
