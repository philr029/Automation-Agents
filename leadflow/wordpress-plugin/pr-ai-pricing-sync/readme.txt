=== PR AI Pricing Sync ===
Contributors: prai
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Requires Plugins: pr-ai-connect-core
Stable tag: 1.0.0
License: GPL-2.0-or-later

Shows approved public course prices from the PR AI Connect platform. Internal use: not distributed through wordpress.org.

== Description ==

Displays the public price your team approved on the platform. The platform only ever sends prices marked as public and approved; customer-specific and corporate rates never reach this site. When no approved price exists, or prices have not been refreshed within the limit you set, the plugin shows your "contact us" text instead of a figure.

Needs PR AI Connect Core 1.1.0 or later, and the platform must offer "catalog" to this site.
This site never holds Dynamics 365 credentials and never talks to Dynamics 365 directly.

== Installation ==

1. Install, activate and connect PR AI Connect Core.
2. Upload this ZIP under Plugins → Add New → Upload Plugin, and activate it.
3. Open Settings → PR AI Pricing Sync.

Shortcodes: [prai_price course="ABC101"] shows one course price; on course pages the price can be added automatically.

== Frequently Asked Questions ==

= What is stored on this site? =
Its settings only. Prices live in the Core cache.

= What happens when the platform is unavailable? =
The last approved prices keep showing until the age limit you set, then the contact text replaces them.

= How do I check it is working? =
Tools → Site Health lists a test named "PR AI Pricing Sync". The settings page shows the last successful request.

= What does deleting the plugin remove? =
Settings are removed.

== Changelog ==

= 1.0.0 =
* First release.
