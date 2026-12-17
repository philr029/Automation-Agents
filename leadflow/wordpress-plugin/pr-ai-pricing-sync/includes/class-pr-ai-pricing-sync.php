<?php
/**
 * Pricing Sync: shows prices from `catalog/prices` and nothing else.
 *
 * Safety rules
 *  - A figure is shown only when it is in the platform's list of published prices for that course.
 *  - No published price, an unknown course, an unusable amount, or a copy older than the configured
 *    maximum age all give the neutral text. Nothing is guessed, rounded up or taken from elsewhere.
 *  - This plugin stores no prices of its own; it reads Core's cache of the platform's answer.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Pricing_Sync extends PRAI_Connect_Addon {
	const SYMBOLS = array( 'GBP' => '£', 'EUR' => '€', 'USD' => '$' );

	protected $slug       = 'pr-ai-pricing-sync';
	protected $version    = PRAI_PRICING_SYNC_VERSION;
	protected $name       = 'PR AI Pricing Sync';
	protected $capability = 'catalog';

	protected function fields() {
		return array(
			'neutral_text' => array( 'type' => 'text', 'label' => 'Text when no price is published', 'default' => 'Price on request' ),
			'max_age_days' => array( 'type' => 'number', 'label' => 'Hide prices older than (days)', 'default' => 7, 'min' => 1, 'max' => 30, 'description' => 'If the platform cannot be reached for this long, the text above is shown instead of an old price.' ),
			'auto_display' => array( 'type' => 'checkbox', 'label' => 'Show the price on course pages', 'default' => 1, 'description' => 'Applies to the course pages made by PR AI Course Sync, when that plugin is active.' ),
		);
	}

	protected function boot() {
		add_shortcode( 'prai_price', array( $this, 'shortcode' ) );
		add_filter( 'the_content', array( $this, 'append_price' ), 9 );
	}

	/**
	 * The published prices, or none when the copy held is missing or too old to show.
	 *
	 * @return array{result:array,usable:bool,items:array<int,array<string,mixed>>}
	 */
	private function prices() {
		$result  = $this->fetch( 'catalog/prices', 900 );
		$max_age = max( 1, (int) $this->setting( 'max_age_days' ) ) * DAY_IN_SECONDS;
		$usable  = is_array( $result['data']['items'] ?? null ) && $result['fetched_at'] > 0 && ( time() - $result['fetched_at'] ) <= $max_age;
		$items   = array();
		foreach ( $usable ? $result['data']['items'] : array() as $item ) {
			if ( is_array( $item ) && ! empty( $item['course_id'] ) && isset( $item['amount'] ) && is_numeric( $item['amount'] ) && (float) $item['amount'] >= 0 && preg_match( '/^[A-Z]{3}$/', (string) ( $item['currency'] ?? '' ) ) ) {
				$items[] = $item;
			}
		}
		return array( 'result' => $result, 'usable' => $usable, 'items' => $items );
	}

	/** @return array<string,array<string,mixed>> Published courses by id, for turning a code into an id. */
	private function courses() {
		$result = $this->fetch( 'catalog/courses', 900 );
		$out    = array();
		foreach ( is_array( $result['data']['items'] ?? null ) ? $result['data']['items'] : array() as $item ) {
			if ( is_array( $item ) && ! empty( $item['id'] ) ) {
				$out[ (string) $item['id'] ] = $item;
			}
		}
		return $out;
	}

	/** Turn a course code, a platform course id, or (when empty) the course page being viewed into a course id. */
	private function course_id( $course ) {
		$course = trim( (string) $course );
		if ( '' === $course ) {
			return (string) get_post_meta( (int) get_the_ID(), '_prai_course_id', true );
		}
		$courses = $this->courses();
		if ( isset( $courses[ $course ] ) ) {
			return $course;
		}
		foreach ( $courses as $id => $item ) {
			if ( 0 === strcasecmp( (string) ( $item['code'] ?? '' ), $course ) ) {
				return (string) $id;
			}
		}
		// An id not in the course list may still have a published price; a code that matches nothing does not.
		return preg_match( '/^[0-9a-f-]{36}$/i', $course ) ? $course : '';
	}

	public static function money( $item, $with_vat = true ) {
		$currency = (string) $item['currency'];
		$amount   = number_format_i18n( (float) $item['amount'], 2 );
		$text     = isset( self::SYMBOLS[ $currency ] ) ? self::SYMBOLS[ $currency ] . $amount : $currency . ' ' . $amount;
		if ( $with_vat && array_key_exists( 'includes_vat', $item ) && null !== $item['includes_vat'] ) {
			$text .= $item['includes_vat'] ? ' inc. VAT' : ' + VAT';
		}
		return $text;
	}

	/** [prai_price course="CODE or id" format="full|amount|list" label="Standard"] */
	public function shortcode( $atts ) {
		$atts    = shortcode_atts( array( 'course' => '', 'format' => 'full', 'label' => '' ), $atts, 'prai_price' );
		$prices  = $this->prices();
		$id      = $this->course_id( $atts['course'] );
		$neutral = '<span class="prai-price prai-price-none">' . esc_html( (string) $this->setting( 'neutral_text' ) ) . '</span>';
		$note    = $this->stale_note( $prices['result'] );
		$match   = array();
		foreach ( '' !== $id ? $prices['items'] : array() as $item ) {
			if ( (string) $item['course_id'] === $id && ( '' === $atts['label'] || 0 === strcasecmp( (string) ( $item['label'] ?? '' ), $atts['label'] ) ) ) {
				$match[] = $item;
			}
		}
		if ( empty( $match ) ) {
			return $neutral . $note;
		}
		if ( 'list' !== $atts['format'] && 1 === count( $match ) ) {
			return '<span class="prai-price">' . esc_html( self::money( $match[0], 'amount' !== $atts['format'] ) ) . '</span>' . $note;
		}
		// Several published prices: show them all with their labels rather than choose one for the visitor.
		$out = '<ul class="prai-price-list">';
		foreach ( $match as $item ) {
			$label = sanitize_text_field( (string) ( $item['label'] ?? '' ) );
			$out  .= '<li>' . ( '' !== $label ? esc_html( $label ) . ': ' : '' ) . '<span class="prai-price">' . esc_html( self::money( $item, 'amount' !== $atts['format'] ) ) . '</span></li>';
		}
		return $out . '</ul>' . $note;
	}

	public function append_price( $content ) {
		if ( empty( $this->setting( 'auto_display' ) ) || ! is_singular( 'prai_course' ) || ! in_the_loop() || ! is_main_query() || has_shortcode( (string) get_post_field( 'post_content', get_the_ID() ), 'prai_price' ) ) {
			return $content;
		}
		return $content . '<p class="prai-course-price"><strong>' . esc_html( 'Price' ) . ':</strong> ' . $this->shortcode( array() ) . '</p>';
	}

	protected function render_extra() {
		$prices  = $this->prices();
		$courses = $this->courses();
		$data    = is_array( $prices['result']['data'] ) ? $prices['result']['data'] : array();
		echo '<h2>' . esc_html( 'Prices currently published by the platform' ) . '</h2>';
		if ( $prices['result']['stale'] ) {
			$age = $prices['result']['fetched_at'] ? 'The copy held is ' . human_time_diff( $prices['result']['fetched_at'] ) . ' old' : 'No copy is held';
			echo '<div class="notice notice-warning inline"><p>' . esc_html( 'The platform could not be asked for current prices (' . $prices['result']['error'] . '). ' . $age . '. ' . ( $prices['usable'] ? 'Visitors still see these prices until the maximum age is reached.' : 'Visitors see “' . (string) $this->setting( 'neutral_text' ) . '”.' ) ) . '</p></div>';
		}
		echo '<p>' . esc_html( sprintf( 'Version %1$s, published %2$s, fetched %3$s.', isset( $data['version'] ) ? (string) (int) $data['version'] : '—', empty( $data['published_at'] ) ? '—' : wp_date( 'j F Y H:i', (int) $data['published_at'] ), $prices['result']['fetched_at'] ? human_time_diff( $prices['result']['fetched_at'] ) . ' ago' : 'never' ) ) . '</p>';
		if ( empty( $prices['items'] ) ) {
			echo '<p>' . esc_html( 'No prices are available to show.' ) . '</p>';
		} else {
			echo '<table class="widefat striped" style="max-width:820px"><thead><tr><th>' . esc_html( 'Course' ) . '</th><th>' . esc_html( 'Label' ) . '</th><th>' . esc_html( 'Shown as' ) . '</th></tr></thead><tbody>';
			foreach ( $prices['items'] as $item ) {
				$course = $courses[ (string) $item['course_id'] ] ?? null;
				$title  = $course ? trim( (string) ( $course['code'] ?? '' ) . ' ' . (string) ( $course['title'] ?? '' ) ) : 'Course not in the published list (' . (string) $item['course_id'] . ')';
				echo '<tr><td>' . esc_html( $title ) . '</td><td>' . esc_html( (string) ( $item['label'] ?? '' ) ) . '</td><td>' . esc_html( self::money( $item ) ) . '</td></tr>';
			}
			echo '</tbody></table>';
		}
		echo '<p class="description">' . esc_html( 'Shortcode: [prai_price course="ABC101"]. Options: format="full" (default), "amount" (no VAT wording) or "list"; label="Standard" to show one named price.' ) . '</p>';
	}
}
