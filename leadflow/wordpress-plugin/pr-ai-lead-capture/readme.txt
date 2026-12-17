=== PR AI Lead Capture ===
Contributors: prai
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Requires Plugins: pr-ai-connect-core
Stable tag: 1.0.0
License: GPL-2.0-or-later

An accessible enquiry form whose submissions are queued on this site and delivered to the PR AI Connect platform. Internal use: not distributed through wordpress.org.

== Description ==

Every submission is validated, saved to a queue table on this site and only then acknowledged to the visitor. Delivery to the platform is retried automatically, each enquiry carrying a key so a retry can never create a second copy. If the platform is unreachable nothing is lost: enquiries wait in the queue and administrators are warned. Sent enquiries are removed from this site after the number of days you choose. Includes a honeypot, a per-address limit and a consent tick box.

Needs PR AI Connect Core 1.1.0 or later, and the platform must offer "leads" to this site.
This site never holds Dynamics 365 credentials and never talks to Dynamics 365 directly.

== Installation ==

1. Install, activate and connect PR AI Connect Core.
2. Upload this ZIP under Plugins → Add New → Upload Plugin, and activate it.
3. Open Settings → PR AI Lead Capture.

Shortcodes: [prai_enquiry_form] shows the form; add course="ABC101" to tag the enquiry with a course.

== Frequently Asked Questions ==

= What is stored on this site? =
Its settings and the enquiry queue (name, email address, telephone, organisation and message of each enquiry until it is delivered and the retention period has passed).

= What happens when the platform is unavailable? =
Visitors can still send enquiries. They are held in the queue and delivered when the platform returns.

= How do I check it is working? =
Tools → Site Health lists a test named "PR AI Lead Capture". The settings page shows the last successful request.

= What does deleting the plugin remove? =
Settings are removed. The queue table is removed only when nothing in it is still waiting or failed; otherwise it is kept so no enquiry is lost, and you can deliver or export those enquiries after reinstalling.

== Changelog ==

= 1.0.0 =
* First release.
