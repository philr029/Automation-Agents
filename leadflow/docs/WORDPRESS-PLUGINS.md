# WordPress plugins

| Plugin | Version | State |
| --- | --- | --- |
| PR AI Connect Core (`pr-ai-connect-core`) | 1.0.0 | Built; tested on a local WordPress 6.8.13 (PHP 8.3, SQLite). Not yet tried on a hosted site. |
| LeadFlow Connector (`leadflow-connector`) | 1.0.0 | Built earlier; read-only Flamingo access and signed Contact Form 7 events. Works on its own. |
| CRM Course Sync, Dynamic Pricing Sync | — | Planned, phase 2 |
| Intelligent Lead Capture | — | Planned, phase 3 |
| Availability and Booking, Content Sync, AI Course Assistant, Customer Portal | — | Planned, phase 4 |

Each plugin is installed separately and has its own version, settings, health checks and
activation and removal routines. The later plugins require Core.

## Build the ZIP files

```
npm run build:plugins     # checks PHP syntax, writes wordpress-plugin/dist/<slug>-<version>.zip
```

## Install PR AI Connect Core

Requirements: WordPress 6.0 or later, PHP 7.4 or later, HTTPS on both the site and the platform.

1. In Connect open **WordPress Plugins → Add a site**. Enter a name and the site's address exactly as
   WordPress has it (Settings → General → Site Address). Use *Sandbox* for staging sites.
2. Copy the platform address, key id and signing secret. The secret is shown once.
3. In WordPress: **Plugins → Add New → Upload Plugin**, choose the ZIP, activate.
4. **Settings → PR AI Connect**: enter the three values and save. The plugin checks the connection
   immediately.

Safer for production: put the values in `wp-config.php` instead, so they are not in the database.

```php
define( 'PRAI_CONNECT_URL', 'https://connect.example.org' );
define( 'PRAI_CONNECT_KEY_ID', 'pk_…' );
define( 'PRAI_CONNECT_SECRET', 'sk_…' );
```

## What Core does

- Signs every request to the platform (see `docs/openapi/connect-v1.yaml`). It never holds Dynamics
  credentials and never contacts Dynamics.
- Checks the connection hourly and on demand; reports WordPress, PHP and plugin versions.
- Adds a test to **Tools → Site Health** and a diagnostics table on its settings page.
- Caches platform answers. During an outage it returns the last good answer marked stale (kept up
  to 30 days); **Clear cache** removes them.
- Queues up to 50 error reports and sends them when the platform is reachable.
- Gives other PR AI plugins one API: `prai_connect()->client()`, `->register_plugin()`,
  `->has_capability()`, `->report()`.
- Deactivating stops the hourly check. Deleting the plugin removes its settings, cache and queue.

## Managing sites in Connect

- **Disable** refuses the site's requests at once (HTTP 403) without deleting anything.
- **New secret** (type `ROTATE`) replaces the secret; the old one stops working immediately.
- If a key is used from a different address than it was issued for, the site shows as *failed* with
  the reason. This is how a copied key or a staging clone of production is noticed.

## Troubleshooting

| Message | Cause and fix |
| --- | --- |
| The platform rejected the key or secret | Wrong key or secret, or the server clock is more than five minutes out. Diagnostics shows the clock difference. |
| The site reports X but this key was issued for Y | The address registered in Connect differs from the WordPress site address. Fix the registration or issue a key for the right address. |
| This site has been disabled | Enable it under WordPress Plugins in Connect. |
| The platform could not be reached | Network, DNS or firewall between the web host and the platform. Cached information continues to be served. |
| The platform address must use https | Plain http is refused. (`PRAI_CONNECT_ALLOW_HTTP` exists for local development only.) |

## How it was tested, and what was not

Done on a development machine on 17 December 2026: WordPress 6.8.13 from source with the official
SQLite integration, PHP 8.3.6 built-in web server, platform running locally. The ZIP was installed,
activated, deactivated and reactivated; settings saved through the admin screen; the handshake was
accepted with a matching address and flagged with a mismatched one; a wrong secret was refused; the
platform was stopped to confirm stale cache and queued reports, then restarted to confirm recovery.

Not done: a hosted site, MySQL or MariaDB, multisite, PHP 7.4–8.2, other WordPress versions,
caching or security plugins that alter outgoing requests, and real WP-Cron timing.

## The add-on plugins (Core 1.1.0 and later)

Each is its own ZIP with its own version, settings page (under Settings), Site Health test,
activation and deactivation routines, `uninstall.php` and `readme.txt`. All need Core active and
connected. None holds Dynamics credentials.

| Plugin | Shortcodes | Needs from Connect | Notes |
| --- | --- | --- | --- |
| PR AI Course Sync | `[prai_courses]`, `[prai_course_details]` | An approved course publication | Creates "Course" posts. Only touches posts it created; hand-edited text is kept; withdrawn courses become drafts |
| PR AI Pricing Sync | `[prai_price course="CODE"]` | An approved price publication | Public prices only. No approved price, or prices too old, shows your contact text |
| PR AI Lead Capture | `[prai_enquiry_form]` | — | Saves to a queue table first, then delivers with a retry-safe key. Appears in Connect as a lead source "Website forms — site name" |
| PR AI Availability | `[prai_course_dates course="CODE"]`, `[prai_booking_form session="…"]` | Course date mapping | Requests, never bookings. Staff decide under Booking Requests |
| PR AI Content Sync | none (box on the edit screen) | An approved course publication | Nothing is linked by default; one-step undo |
| PR AI Course Assistant | `[prai_course_assistant]` | Published courses and prices | Fixed rules, no language model; sends only the question |
| PR AI Customer Portal | `[prai_my_bookings]` | Portal switched on for the site, and access granted per email (Booking Requests page) | Signed-in users only; never cached |

Typical order: map Course, Price and Course date under Dynamics 365 → Sync & Publishing → approve
courses, then prices → install the plugins → place the shortcodes.

Deleting Lead Capture keeps its queue table if any enquiry is still undelivered. Deleting Course Sync
keeps the course posts.

### Tested on 17 December 2026 (local WordPress 6.8.13, SQLite, PHP 8.3.6, platform on the same machine)

All eight ZIPs installed and activated; handshake reported every feature; courses created from the
approved catalogue; prices absent before approval and present after; enquiry delivered, then held
during a platform stop and delivered once after restart; booking request placed, accepted in
Connect and shown as accepted in the portal; assistant answered a price question and handed over
on accreditation, an unknown course and an instruction-style question; content sync applied and
undone; three plugins deactivated and deleted cleanly. Forms checked at 390 px.

Not tested: everything listed under "Not done" above, the Content Sync edit-screen box, plugin
settings other than one save, real visitors, page-cache plugins, and translation.
