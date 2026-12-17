=== PR AI Course Sync ===
Contributors: prai
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Requires Plugins: pr-ai-connect-core
Stable tag: 1.0.0
License: GPL-2.0-or-later

Creates and updates course pages from the courses your team has approved for the website on the PR AI Connect platform. Internal use: not distributed through wordpress.org.

== Description ==

Fetches approved, published courses from the platform and keeps one "Course" post for each. Changes are previewed before they are applied unless automatic updates are switched on. Only posts this plugin created are ever touched; text an editor changed by hand is not overwritten unless you choose to. A course withdrawn on the platform is moved to draft, never deleted.

Needs PR AI Connect Core 1.1.0 or later, and the platform must offer "catalog" to this site.
This site never holds Dynamics 365 credentials and never talks to Dynamics 365 directly.

== Installation ==

1. Install, activate and connect PR AI Connect Core.
2. Upload this ZIP under Plugins → Add New → Upload Plugin, and activate it.
3. Open Settings → PR AI Course Sync.

Shortcodes: [prai_courses] lists courses; [prai_course_details] shows the details of one.

== Frequently Asked Questions ==

= What is stored on this site? =
Its settings, the result of the last sync, and the Course posts it created with their platform fields.

= What happens when the platform is unavailable? =
The course pages already on the site stay exactly as they are. Administrators see how long the information has been unrefreshed.

= How do I check it is working? =
Tools → Site Health lists a test named "PR AI Course Sync". The settings page shows the last successful request.

= What does deleting the plugin remove? =
Settings and sync records are removed. Course posts are kept as ordinary content: delete them under Courses first if you do not want them.

== Changelog ==

= 1.0.0 =
* First release.
