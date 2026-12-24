=== PR AI Customer Portal ===
Contributors: prai
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Requires Plugins: pr-ai-connect-core
Stable tag: 1.0.0
License: GPL-2.0-or-later

Lets signed-in customers see their own booking requests from the PR AI Connect platform. Internal use: not distributed through wordpress.org.

== Description ==

Shows a signed-in visitor the booking requests made with the email address on their WordPress account. The platform decides what each address may see: its own requests, and an organisation's requests only where staff have granted that. Nothing is cached or stored on this site, and pages holding the portal are marked as not cacheable. The portal must be switched on for this site on the platform, and access is granted per email address there.

Needs PR AI Connect Core 1.1.0 or later, and the platform must offer "portal" to this site.
This site never holds Dynamics 365 credentials and never talks to Dynamics 365 directly.

== Installation ==

1. Install, activate and connect PR AI Connect Core.
2. Upload this ZIP under Plugins → Add New → Upload Plugin, and activate it.
3. Open Settings → PR AI Customer Portal.

Shortcodes: [prai_my_bookings]

== Frequently Asked Questions ==

= What is stored on this site? =
Its settings only.

= What happens when the platform is unavailable? =
The list is replaced by a "try again later" message.

= How do I check it is working? =
Tools → Site Health lists a test named "PR AI Customer Portal". The settings page shows the last successful request.

= What does deleting the plugin remove? =
Settings are removed.

== Changelog ==

= 1.0.0 =
* First release.
