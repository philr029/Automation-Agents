<?php
/**
 * Settings → PR AI Connect: connection details, connection test, diagnostics and cache control.
 * Administrators only; every form is nonce-protected; the secret is never printed.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class PRAI_Connect_Settings {
	const PAGE = 'prai-connect';
	const CAP  = 'manage_options';

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_post_prai_connect_save', array( __CLASS__, 'save' ) );
		add_action( 'admin_post_prai_connect_test', array( __CLASS__, 'test' ) );
		add_action( 'admin_post_prai_connect_clear_cache', array( __CLASS__, 'clear_cache' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( PRAI_CONNECT_CORE_FILE ), array( __CLASS__, 'action_links' ) );
	}

	public static function menu() {
		add_options_page( 'PR AI Connect', 'PR AI Connect', self::CAP, self::PAGE, array( __CLASS__, 'render' ) );
	}

	public static function action_links( $links ) {
		array_unshift( $links, sprintf( '<a href="%s">%s</a>', esc_url( admin_url( 'options-general.php?page=' . self::PAGE ) ), esc_html( 'Settings' ) ) );
		return $links;
	}

	private static function guard( $action ) {
		if ( ! current_user_can( self::CAP ) ) {
			wp_die( esc_html( 'You are not allowed to change these settings.' ), 403 );
		}
		check_admin_referer( $action );
	}

	private static function done( $message, $type = 'success' ) {
		set_transient( 'prai_connect_notice_' . get_current_user_id(), array( 'message' => $message, 'type' => $type ), 60 );
		wp_safe_redirect( admin_url( 'options-general.php?page=' . self::PAGE ) );
		exit;
	}

	public static function save() {
		self::guard( 'prai_connect_save' );
		$url    = esc_url_raw( trim( (string) wp_unslash( $_POST['prai_url'] ?? '' ) ), array( 'https', 'http' ) );
		$key_id = sanitize_text_field( (string) wp_unslash( $_POST['prai_key_id'] ?? '' ) );
		// The secret is opaque: trimmed only, never passed through a text sanitiser that could alter it.
		$secret = trim( (string) wp_unslash( $_POST['prai_secret'] ?? '' ) ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		if ( '' !== $url ) {
			$problem = PRAI_Connect_Client::url_problem( $url );
			if ( '' !== $problem ) {
				self::done( $problem, 'error' );
			}
		}
		if ( '' !== $key_id && ! preg_match( '/^pk_[A-Za-z0-9_-]{16,40}$/', $key_id ) ) {
			self::done( 'That does not look like a key id. It starts with pk_.', 'error' );
		}
		if ( '' !== $secret && ! preg_match( '/^sk_[A-Za-z0-9_-]{20,80}$/', $secret ) ) {
			self::done( 'That does not look like a signing secret. It starts with sk_.', 'error' );
		}
		update_option( 'prai_connect_settings', array( 'url' => untrailingslashit( $url ), 'key_id' => $key_id ), false );
		if ( '' !== $secret ) {
			update_option( 'prai_connect_secret', $secret, false );
		} elseif ( ! empty( $_POST['prai_forget_secret'] ) ) {
			update_option( 'prai_connect_secret', '', false );
		}
		prai_connect()->reset_client();
		$state = prai_connect()->handshake();
		self::done( $state['ok'] ? 'Saved. The platform accepted this site.' : 'Saved, but the connection check failed: ' . ( $state['error'] ? $state['error'] : $state['warning'] ), $state['ok'] ? 'success' : 'warning' );
	}

	public static function test() {
		self::guard( 'prai_connect_test' );
		$core  = prai_connect();
		$state = $core->handshake();
		$sent  = $state['ok'] ? PRAI_Connect_Reports::flush( $core->client() ) : 0;
		self::done( $state['ok'] ? 'Connected. ' . ( $sent ? $sent . ' queued report(s) sent.' : '' ) : 'Connection failed: ' . ( $state['error'] ? $state['error'] : $state['warning'] ), $state['ok'] ? 'success' : 'error' );
	}

	public static function clear_cache() {
		self::guard( 'prai_connect_clear_cache' );
		PRAI_Connect_Client::clear_cache();
		self::done( 'Cached platform data cleared. It is fetched again when next needed.' );
	}

	public static function render() {
		if ( ! current_user_can( self::CAP ) ) {
			return;
		}
		$core   = prai_connect();
		$s      = $core->settings();
		$state  = get_option( 'prai_connect_state', array() );
		$state  = is_array( $state ) ? $state : array();
		$notice = get_transient( 'prai_connect_notice_' . get_current_user_id() );
		delete_transient( 'prai_connect_notice_' . get_current_user_id() );
		$locked = array( 'url' => defined( 'PRAI_CONNECT_URL' ), 'key_id' => defined( 'PRAI_CONNECT_KEY_ID' ), 'secret' => defined( 'PRAI_CONNECT_SECRET' ) );
		$post   = admin_url( 'admin-post.php' );
		?>
		<div class="wrap">
			<h1><?php echo esc_html( 'PR AI Connect' ); ?></h1>
			<p><?php echo esc_html( 'Connect. Automate. Synchronise. This site talks to your PR AI Connect platform; it never holds Dynamics 365 credentials.' ); ?></p>
			<?php if ( is_array( $notice ) ) : ?>
				<div class="notice notice-<?php echo esc_attr( in_array( $notice['type'], array( 'success', 'warning', 'error' ), true ) ? $notice['type'] : 'info' ); ?>"><p><?php echo esc_html( (string) $notice['message'] ); ?></p></div>
			<?php endif; ?>

			<h2><?php echo esc_html( 'Status' ); ?></h2>
			<table class="widefat striped" style="max-width:820px">
				<tbody>
					<tr><th scope="row" style="width:220px"><?php echo esc_html( 'Connection' ); ?></th><td>
						<?php
						if ( ! $core->is_configured() ) {
							echo esc_html( 'Not configured.' );
						} elseif ( ! empty( $state['ok'] ) ) {
							echo esc_html( 'Connected' . ( ! empty( $state['site_name'] ) ? ' as “' . $state['site_name'] . '” (' . ( $state['environment'] ?? '' ) . ')' : '' ) . '.' );
						} else {
							echo esc_html( 'Not connected: ' . (string) ( ! empty( $state['error'] ) ? $state['error'] : ( $state['warning'] ?? 'not checked yet' ) ) );
						}
						?>
					</td></tr>
					<tr><th scope="row"><?php echo esc_html( 'Last successful contact' ); ?></th><td><?php echo esc_html( empty( $state['last_ok_at'] ) ? 'Never' : human_time_diff( (int) $state['last_ok_at'] ) . ' ago' ); ?></td></tr>
					<tr><th scope="row"><?php echo esc_html( 'Platform API version' ); ?></th><td><?php echo esc_html( empty( $state['api_version'] ) ? '—' : (string) $state['api_version'] ); ?></td></tr>
					<tr><th scope="row"><?php echo esc_html( 'Offered by the platform' ); ?></th><td><?php echo esc_html( empty( $state['capabilities'] ) ? '—' : implode( ', ', (array) $state['capabilities'] ) ); ?></td></tr>
					<tr><th scope="row"><?php echo esc_html( 'PR AI plugins on this site' ); ?></th><td>
						<?php
						foreach ( $core->plugin_versions() as $slug => $version ) {
							echo '<code>' . esc_html( $slug ) . '</code> ' . esc_html( $version ) . '<br>';
						}
						?>
					</td></tr>
				</tbody>
			</table>
			<p>
			<form method="post" action="<?php echo esc_url( $post ); ?>" style="display:inline">
				<input type="hidden" name="action" value="prai_connect_test"><?php wp_nonce_field( 'prai_connect_test' ); ?>
				<?php submit_button( 'Test connection', 'secondary', 'submit', false ); ?>
			</form>
			<form method="post" action="<?php echo esc_url( $post ); ?>" style="display:inline;margin-left:8px">
				<input type="hidden" name="action" value="prai_connect_clear_cache"><?php wp_nonce_field( 'prai_connect_clear_cache' ); ?>
				<?php submit_button( 'Clear cached data', 'secondary', 'submit', false ); ?>
			</form>
			</p>

			<h2><?php echo esc_html( 'Connection details' ); ?></h2>
			<p><?php echo esc_html( 'Issued by an administrator of the platform under WordPress Plugins → Add a site. For the strongest protection define them in wp-config.php instead; fields set there are locked here.' ); ?></p>
			<form method="post" action="<?php echo esc_url( $post ); ?>" autocomplete="off">
				<input type="hidden" name="action" value="prai_connect_save"><?php wp_nonce_field( 'prai_connect_save' ); ?>
				<table class="form-table" role="presentation">
					<tr><th scope="row"><label for="prai_url"><?php echo esc_html( 'Platform address' ); ?></label></th>
						<td><input name="prai_url" id="prai_url" type="url" class="regular-text" value="<?php echo esc_attr( $s['url'] ); ?>" placeholder="https://connect.example.org" <?php disabled( $locked['url'] ); ?>></td></tr>
					<tr><th scope="row"><label for="prai_key_id"><?php echo esc_html( 'Key id' ); ?></label></th>
						<td><input name="prai_key_id" id="prai_key_id" type="text" class="regular-text code" value="<?php echo esc_attr( $s['key_id'] ); ?>" placeholder="pk_…" <?php disabled( $locked['key_id'] ); ?>></td></tr>
					<tr><th scope="row"><label for="prai_secret"><?php echo esc_html( 'Signing secret' ); ?></label></th>
						<td><input name="prai_secret" id="prai_secret" type="password" class="regular-text code" value="" autocomplete="new-password" placeholder="<?php echo esc_attr( '' !== $s['secret'] ? '•••••••• (stored)' : 'sk_…' ); ?>" <?php disabled( $locked['secret'] ); ?>>
							<p class="description"><?php echo esc_html( $locked['secret'] ? 'Set in wp-config.php.' : ( '' !== $s['secret'] ? 'A secret is stored. Leave blank to keep it. It is never shown again.' : 'Paste the secret shown once by the platform.' ) ); ?></p>
							<?php if ( ! $locked['secret'] && '' !== $s['secret'] ) : ?>
								<label><input type="checkbox" name="prai_forget_secret" value="1"> <?php echo esc_html( 'Remove the stored secret' ); ?></label>
							<?php endif; ?>
						</td></tr>
				</table>
				<?php submit_button( 'Save and test' ); ?>
			</form>

			<h2><?php echo esc_html( 'Diagnostics' ); ?></h2>
			<table class="widefat striped" style="max-width:820px">
				<thead><tr><th><?php echo esc_html( 'Check' ); ?></th><th><?php echo esc_html( 'Result' ); ?></th><th><?php echo esc_html( 'Detail' ); ?></th></tr></thead>
				<tbody>
				<?php foreach ( PRAI_Connect_Diagnostics::checks() as $check ) : ?>
					<tr><td><?php echo esc_html( $check['label'] ); ?></td><td><?php echo esc_html( $check['ok'] ? 'OK' : 'Needs attention' ); ?></td><td><?php echo esc_html( $check['detail'] ); ?></td></tr>
				<?php endforeach; ?>
				</tbody>
			</table>

			<?php $queued = PRAI_Connect_Reports::all(); ?>
			<?php if ( ! empty( $queued ) ) : ?>
				<h2><?php echo esc_html( 'Reports waiting to be sent' ); ?></h2>
				<table class="widefat striped" style="max-width:820px">
					<thead><tr><th><?php echo esc_html( 'When' ); ?></th><th><?php echo esc_html( 'Plugin' ); ?></th><th><?php echo esc_html( 'Level' ); ?></th><th><?php echo esc_html( 'Message' ); ?></th></tr></thead>
					<tbody>
					<?php foreach ( array_reverse( $queued ) as $r ) : ?>
						<tr><td><?php echo esc_html( human_time_diff( (int) $r['at'] ) . ' ago' ); ?></td><td><code><?php echo esc_html( $r['plugin'] ); ?></code></td><td><?php echo esc_html( $r['level'] ); ?></td><td><?php echo esc_html( $r['code'] . ': ' . $r['message'] ); ?></td></tr>
					<?php endforeach; ?>
					</tbody>
				</table>
			<?php endif; ?>
		</div>
		<?php
	}
}
