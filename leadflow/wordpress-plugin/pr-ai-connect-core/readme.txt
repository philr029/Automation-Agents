=== PR AI Connect Core ===
Contributors: prai
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Stable tag: 1.1.0
License: GPL-2.0-or-later

Shared foundation for the PR AI Connect plugins. Internal use: not distributed through wordpress.org.

== Description ==

Connects this WordPress site to your organisation's PR AI Connect platform with signed requests.
It provides the connection, settings, diagnostics, caching and error reporting that the other
PR AI Connect plugins use. On its own it changes nothing on the public site.

The site never holds Dynamics 365 credentials. It holds one key id and one signing secret issued
by the platform for this site, which can be disabled or replaced there at any time.

== Installation ==

1. On the platform, open WordPress Plugins, add this site and copy the address, key id and secret.
2. Upload the ZIP under Plugins → Add New → Upload Plugin, and activate it.
3. Either add the three values to wp-config.php (recommended):

    define( 'PRAI_CONNECT_URL',    'https://connect.example.org' );
    define( 'PRAI_CONNECT_KEY_ID', 'pk_...' );
    define( 'PRAI_CONNECT_SECRET', 'sk_...' );

   or enter them under Settings → PR AI Connect.
4. Select "Test connection".

== Frequently Asked Questions ==

= The platform rejects the key or secret =
Check both values, that the site address registered on the platform matches this site, and that
the server clock is correct: requests more than five minutes out are rejected.

= What is stored? =
The platform address and key id, the secret (unless it is in wp-config.php), the result of the last
connection check, up to 50 unsent problem reports and cached platform responses. Deleting the
plugin removes all of it. No visitor data is stored or sent by this plugin.

= What happens when the platform is unavailable? =
Add-on plugins keep serving the last approved data they fetched, marked as stale to administrators.

== Changelog ==

= 1.1.0 =
* Added PRAI_Connect_Addon, a base class for add-on plugins: registration, a settings page of their own under Settings, a Site Health test, fetch and post helpers, a per-address rate limiter and notices.
* Errors returned by the client for an HTTP response now carry the HTTP status, so add-ons can tell a permanent rejection from a temporary failure.

= 1.0.0 =
* First release: signed connection, settings, diagnostics, Site Health test, cache, error reporting, add-on API.
