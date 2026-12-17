=== PR AI Content Sync ===
Contributors: prai
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Requires Plugins: pr-ai-connect-core
Stable tag: 1.0.0
License: GPL-2.0-or-later

Keeps chosen fields of existing pages in step with approved course information from the PR AI Connect platform. Internal use: not distributed through wordpress.org.

== Description ==

For pages you link to a course, copies the fields you choose (for example the summary into the excerpt) from approved, published course information. Nothing is linked by default, a page is never changed unless you linked it and chose its fields, changes are previewed first, and the previous values are kept so the last update can be undone.

Needs PR AI Connect Core 1.1.0 or later, and the platform must offer "catalog" to this site.
This site never holds Dynamics 365 credentials and never talks to Dynamics 365 directly.

== Installation ==

1. Install, activate and connect PR AI Connect Core.
2. Upload this ZIP under Plugins → Add New → Upload Plugin, and activate it.
3. Open Settings → PR AI Content Sync.

Shortcodes: None. Links are managed on the plugin settings page.

== Frequently Asked Questions ==

= What is stored on this site? =
Its settings, and for each linked page: the link, the time of the last update and the values that update replaced.

= What happens when the platform is unavailable? =
Linked pages stay as they are.

= How do I check it is working? =
Tools → Site Health lists a test named "PR AI Content Sync". The settings page shows the last successful request.

= What does deleting the plugin remove? =
Settings, links and undo information are removed. Page content stays as it is.

== Changelog ==

= 1.0.0 =
* First release.
