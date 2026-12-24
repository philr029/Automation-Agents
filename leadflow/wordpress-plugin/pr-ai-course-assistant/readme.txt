=== PR AI Course Assistant ===
Contributors: prai
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 7.4
Requires Plugins: pr-ai-connect-core
Stable tag: 1.0.0
License: GPL-2.0-or-later

A question box answered by the PR AI Connect platform from published course information only. Internal use: not distributed through wordpress.org.

== Description ==

Visitors type a question; the platform answers from approved, published course information using fixed rules. No language model is involved, so it cannot invent a price, date, qualification or accreditation. When it does not hold the answer it says so and shows your contact text. Only the question text leaves this site and it is not stored here. Works without JavaScript.

Needs PR AI Connect Core 1.1.0 or later, and the platform must offer "assistant" to this site.
This site never holds Dynamics 365 credentials and never talks to Dynamics 365 directly.

== Installation ==

1. Install, activate and connect PR AI Connect Core.
2. Upload this ZIP under Plugins → Add New → Upload Plugin, and activate it.
3. Open Settings → PR AI Course Assistant.

Shortcodes: [prai_course_assistant]

== Frequently Asked Questions ==

= What is stored on this site? =
Its settings only.

= What happens when the platform is unavailable? =
The box shows your contact text instead of an answer.

= How do I check it is working? =
Tools → Site Health lists a test named "PR AI Course Assistant". The settings page shows the last successful request.

= What does deleting the plugin remove? =
Settings are removed.

== Changelog ==

= 1.0.0 =
* First release.
