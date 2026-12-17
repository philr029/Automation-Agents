=== PR AI Availability ===
Contributors: prai
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Requires Plugins: pr-ai-connect-core
Stable tag: 1.0.0
License: GPL-2.0-or-later

Shows upcoming course dates with availability and takes booking requests through the PR AI Connect platform. Internal use: not distributed through wordpress.org.

== Description ==

Lists upcoming dates for published courses with a simple availability indicator. A visitor can send a booking request; before it is sent, the platform checks availability with the booking system, and the request is placed only if that check succeeds and enough places remain. A request is always described as received and awaiting review: this plugin never says a place is booked. Booking details are not stored on this site.

Needs PR AI Connect Core 1.1.0 or later, and the platform must offer "availability" to this site.
This site never holds Dynamics 365 credentials and never talks to Dynamics 365 directly.

== Installation ==

1. Install, activate and connect PR AI Connect Core.
2. Upload this ZIP under Plugins → Add New → Upload Plugin, and activate it.
3. Open Settings → PR AI Availability.

Shortcodes: [prai_course_dates course="ABC101"] lists dates; [prai_booking_form session="…"] shows the request form for one date.

== Frequently Asked Questions ==

= What is stored on this site? =
Its settings only.

= What happens when the platform is unavailable? =
Dates already fetched are shown with the time they were last updated. Booking requests are not taken until availability can be checked again.

= How do I check it is working? =
Tools → Site Health lists a test named "PR AI Availability". The settings page shows the last successful request.

= What does deleting the plugin remove? =
Settings are removed.

== Changelog ==

= 1.0.0 =
* First release.
