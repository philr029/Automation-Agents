<?php
/**
 * Course Assistant: [prai_course_assistant].
 *
 * Safety rules
 *  - Only the question text is sent to the platform: no name, email address, cookie, page or address.
 *  - The answer is shown only when the platform marks it `grounded` (built from published course
 *    information). Anything else, including a failure, is replaced by the contact text.
 *  - The platform's assistant is rule-based; this plugin adds no wording of its own about prices,
 *    dates, qualifications or accreditation.
 *  - Questions and answers are not stored on this site.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Course_Assistant extends PRAI_Connect_Addon {
	const NONCE = 'prai_assistant';

	protected $slug       = 'pr-ai-course-assistant';
	protected $version    = PRAI_COURSE_ASSISTANT_VERSION;
	protected $name       = 'PR AI Course Assistant';
	protected $capability = 'assistant';

	/** @var array{state:string,question:string,answer:string,sources:array<int,string>,escalate:bool,error:string} */
	private $outcome = array( 'state' => '', 'question' => '', 'answer' => '', 'sources' => array(), 'escalate' => false, 'error' => '' );

	protected function fields() {
		return array(
			'heading'      => array( 'type' => 'text', 'label' => 'Heading', 'default' => 'Ask about our courses' ),
			'intro'        => array( 'type' => 'text', 'label' => 'Introduction', 'default' => 'Answers come from our published course information. For anything else, a member of our team will help.' ),
			'contact_text' => array( 'type' => 'text', 'label' => 'How to reach a person', 'default' => 'Please contact us and a member of our team will help.', 'description' => 'Shown whenever the assistant cannot answer. Include a telephone number or email address.' ),
			'rate_limit'   => array( 'type' => 'number', 'label' => 'Questions allowed per address in ten minutes', 'default' => 10, 'min' => 1, 'max' => 100 ),
		);
	}

	protected function boot() {
		add_shortcode( 'prai_course_assistant', array( $this, 'shortcode' ) );
		add_action( 'template_redirect', array( $this, 'handle' ) );
	}

	public function handle() {
		if ( 'POST' !== ( $_SERVER['REQUEST_METHOD'] ?? '' ) || ! isset( $_POST['prai_assistant_nonce'] ) ) {
			return;
		}
		nocache_headers();
		$post = wp_unslash( $_POST ); // phpcs:ignore WordPress.Security.NonceVerification.Missing,WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- each value is sanitised below.
		$text = static function ( $key, $max ) use ( $post ) {
			return substr( sanitize_text_field( is_scalar( $post[ $key ] ?? null ) ? (string) $post[ $key ] : '' ), 0, $max );
		};
		$o    = $this->outcome;
		$o['question'] = $text( 'prai_question', 500 );
		if ( ! wp_verify_nonce( $text( 'prai_assistant_nonce', 20 ), self::NONCE ) ) {
			$o['error'] = 'This form has expired. Please reload the page and try again.';
		} elseif ( '' !== $text( 'prai_website', 200 ) ) {
			$o['state'] = 'ignored'; // Honeypot filled in: an automated submission. Nothing is sent.
		} elseif ( strlen( $o['question'] ) < 2 ) {
			$o['error'] = 'Type a question first.';
		} elseif ( ! $this->rate_ok( 'ask', (int) $this->setting( 'rate_limit' ) ) ) {
			$o['error'] = 'Too many questions have been sent from your connection. Please try again in a few minutes.';
		} else {
			$answer = $this->post( 'assistant/ask', array( 'question' => $o['question'] ) );
			if ( is_wp_error( $answer ) || empty( $answer['grounded'] ) || ! is_string( $answer['answer'] ?? null ) || '' === trim( $answer['answer'] ) ) {
				// No answer, or one the platform does not vouch for: hand over to a person rather than show it.
				$o['state'] = 'handover';
				if ( is_wp_error( $answer ) ) {
					$this->report_once( 'ask_failed', 'The course assistant could not get an answer: ' . $answer->get_error_message(), 'warning' );
				}
			} else {
				$o['state']    = 'answered';
				$o['answer']   = substr( sanitize_textarea_field( $answer['answer'] ), 0, 2000 );
				$o['escalate'] = ! empty( $answer['escalate'] );
				foreach ( array_slice( is_array( $answer['sources'] ?? null ) ? $answer['sources'] : array(), 0, 12 ) as $source ) {
					if ( is_array( $source ) && '' !== trim( (string) ( $source['title'] ?? '' ) ) ) {
						$o['sources'][] = substr( sanitize_text_field( (string) $source['title'] ), 0, 160 );
					}
				}
			}
		}
		$this->outcome = $o;
	}

	/** [prai_course_assistant] */
	public function shortcode() {
		$o       = $this->outcome;
		$contact = esc_html( (string) $this->setting( 'contact_text' ) );
		$out     = '<div class="prai-assistant" id="prai-assistant"><h3>' . esc_html( (string) $this->setting( 'heading' ) ) . '</h3>';
		if ( ! $this->ready() ) {
			return $out . '<p>' . $contact . '</p></div>';
		}
		$out .= '<p>' . esc_html( (string) $this->setting( 'intro' ) ) . '</p>';
		if ( 'answered' === $o['state'] ) {
			$out .= '<div class="prai-assistant-answer" role="status"><p><strong>' . esc_html( 'You asked:' ) . '</strong> ' . esc_html( $o['question'] ) . '</p><p>' . nl2br( esc_html( $o['answer'] ) ) . '</p>';
			if ( $o['sources'] ) {
				$out .= '<p class="prai-assistant-sources"><small>' . esc_html( 'Based on our published information for: ' . implode( '; ', $o['sources'] ) . '.' ) . '</small></p>';
			}
			$out .= ( $o['escalate'] ? '<p>' . $contact . '</p>' : '' ) . '</div>';
		} elseif ( 'handover' === $o['state'] ) {
			$out .= '<div class="prai-assistant-answer" role="status"><p>' . esc_html( 'I can’t answer that just now.' ) . ' ' . $contact . '</p></div>';
		}
		$out .= '<form method="post" action="#prai-assistant">';
		$out .= '' !== $o['error'] ? '<p class="prai-assistant-error" id="prai-q-error" role="alert">' . esc_html( $o['error'] ) . '</p>' : '';
		$out .= '<p><label for="prai-question">' . esc_html( 'Your question' ) . '</label><br><input type="text" id="prai-question" name="prai_question" value="' . esc_attr( '' !== $o['error'] ? $o['question'] : '' ) . '" maxlength="500" required' . ( '' !== $o['error'] ? ' aria-invalid="true" aria-describedby="prai-q-error"' : '' ) . '></p>';
		$out .= '<p><small>' . esc_html( 'Please do not include personal details in your question.' ) . '</small></p>';
		$out .= '<div style="position:absolute;left:-9999px" aria-hidden="true"><label for="prai-q-website">' . esc_html( 'Leave this field empty' ) . '</label><input type="text" id="prai-q-website" name="prai_website" value="" tabindex="-1" autocomplete="off"></div>';
		$out .= wp_nonce_field( self::NONCE, 'prai_assistant_nonce', true, false );
		return $out . '<p><button type="submit">' . esc_html( 'Ask' ) . '</button></p></form></div>';
	}

	protected function render_extra() {
		echo '<p class="description">' . esc_html( 'Shortcode: [prai_course_assistant]. Answers are built by the platform from approved, published course information using fixed rules; no language model is involved. Only the question text leaves this site, and it is not stored here.' ) . '</p>';
	}
}
