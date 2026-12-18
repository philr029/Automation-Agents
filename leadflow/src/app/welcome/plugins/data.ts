import { CalendarCheck, FileText, GraduationCap, Inbox, type LucideIcon, MessageCircle, Plug, Tag, UserRound } from "lucide-react";

/*
 * Wording for the plugin pages of the product website. Every statement here restates the plugin's own
 * readme.txt in wordpress-plugin/<slug>/ (description, shortcodes and frequently asked questions); a test
 * checks the shortcodes and Site Health names against the plugin source. Versions are not kept here: they
 * come from src/modules/connect/plugins.ts.
 */
export type PluginPage = {
  slug: string; icon: LucideIcon; name: string;
  /** One or two sentences for the list page. */
  text: string;
  needs: string;
  /** Longer opening for the plugin's own page. */
  intro: string;
  /** Shortcode and what it shows. Empty when the plugin adds none. */
  shortcodes: [string, string][];
  /** Where an administrator finds it in WordPress. */
  settings: string;
  stored: string; offline: string; check: string; removes: string;
};

export const CORE_SLUG = "pr-ai-connect-core";
const health = (name: string) => `Tools → Site Health lists a test named “${name}”. The settings page shows the last successful request.`;

export const PLUGIN_PAGES: PluginPage[] = [
  {
    slug: CORE_SLUG, icon: Plug, name: "Connect Core",
    text: "The signed connection between your website and Connect, with settings, diagnostics, caching and error reporting. Every other PR AI plugin needs it.",
    needs: "Your Connect address (https), a key id and signing secret from Connect, and WordPress 6.0 and PHP 7.4, or later.",
    intro: "Connects a WordPress site to Connect with signed requests, and provides the settings, diagnostics, caching and error reporting the other PR AI plugins use. On its own it changes nothing on the public site.",
    shortcodes: [], settings: "Settings → PR AI Connect",
    stored: "The Connect address and key id, the signing secret (unless it is kept in wp-config.php), the result of the last connection check, up to 50 unsent problem reports and cached responses. No visitor data is stored or sent by this plugin.",
    offline: "Add-on plugins keep serving the last approved information they fetched, marked as stale to administrators.",
    check: "Choose “Test connection” on the settings page. Tools → Site Health lists a test named “PR AI Connect connection”.",
    removes: "Everything it stored: settings, the secret, the connection state and unsent reports.",
  },
  {
    slug: "pr-ai-course-sync", icon: GraduationCap, name: "Course Sync",
    text: "Creates and updates course pages from the approved catalogue. Hand-edited text is left alone unless you say otherwise, and withdrawn courses move to draft.",
    needs: "The Course mapping, and an approved course publication.",
    intro: "Fetches approved, published courses from Connect and keeps one Course post for each. Changes are previewed before they are applied unless automatic updates are switched on. Only posts this plugin created are ever touched, and a course withdrawn in Connect is moved to draft, never deleted.",
    shortcodes: [["[prai_courses]", "Lists courses."], ["[prai_course_details]", "Shows the details of one course."]],
    settings: "Settings → PR AI Course Sync",
    stored: "Its settings, the result of the last sync, and the Course posts it created.",
    offline: "The course pages already on the site stay exactly as they are. Administrators see how long the information has gone unrefreshed.",
    check: health("PR AI Course Sync"),
    removes: "Settings and sync records. Course posts are kept as ordinary content: delete them under Courses first if you do not want them.",
  },
  {
    slug: "pr-ai-pricing-sync", icon: Tag, name: "Pricing Sync",
    text: "Shows approved public prices. Customer-specific and corporate prices never leave Connect; with no approved price it shows contact text.",
    needs: "The Price mapping with the public audience column, and an approved price publication.",
    intro: "Displays the public price your team approved in Connect. Connect only ever sends prices marked as public and approved, so customer-specific and corporate rates never reach the site. With no approved price, or prices older than the limit you set, it shows your contact text instead of a figure.",
    shortcodes: [["[prai_price course=\"ABC101\"]", "Shows one course price. On course pages the price can be added automatically."]],
    settings: "Settings → PR AI Pricing Sync",
    stored: "Its settings only. Prices live in the Core cache.",
    offline: "The last approved prices keep showing until the age limit you set, then the contact text replaces them.",
    check: health("PR AI Pricing Sync"),
    removes: "Its settings.",
  },
  {
    slug: "pr-ai-lead-capture", icon: Inbox, name: "Lead Capture",
    text: "An accessible enquiry form with a local queue and safe retries, so nothing is lost while Connect is unreachable.",
    needs: "Nothing further. Other form plugins are not captured yet.",
    intro: "Every submission is validated, saved to a queue on your site and only then acknowledged to the visitor. Delivery to Connect is retried automatically, and each enquiry carries a key so a retry can never create a second copy.",
    shortcodes: [["[prai_enquiry_form]", "Shows the enquiry form. Add course=\"ABC101\" to tag the enquiry with a course."]],
    settings: "Settings → PR AI Lead Capture",
    stored: "Its settings and the enquiry queue: the name, email address, telephone, organisation and message of each enquiry, until it is delivered and the retention period you choose has passed.",
    offline: "Visitors can still send enquiries. They are held in the queue and delivered when Connect returns, and administrators are warned.",
    check: health("PR AI Lead Capture"),
    removes: "Its settings. The queue is removed only when nothing in it is still waiting or failed; otherwise it is kept so no enquiry is lost.",
  },
  {
    slug: "pr-ai-availability", icon: CalendarCheck, name: "Availability and Booking",
    text: "Course dates with a live places check. Booking requests wait for a person; nothing is confirmed automatically.",
    needs: "The Course date and Booking mappings.",
    intro: "Lists upcoming dates for published courses with a simple availability indicator. A visitor can send a booking request; it is placed only after availability has been checked with the booking system. A request is always described as received and awaiting review: the plugin never says a place is booked.",
    shortcodes: [["[prai_course_dates course=\"ABC101\"]", "Lists the dates of a course."], ["[prai_booking_form session=\"…\"]", "Shows the request form for one date."]],
    settings: "Settings → PR AI Availability",
    stored: "Its settings only.",
    offline: "Dates already fetched are shown with the time they were last updated. Booking requests are not taken until availability can be checked again.",
    check: health("PR AI Availability"),
    removes: "Its settings.",
  },
  {
    slug: "pr-ai-content-sync", icon: FileText, name: "Content Sync",
    text: "Copies chosen fields of approved course information into pages an administrator has linked, with a preview and one-step undo.",
    needs: "Pages linked by an administrator.",
    intro: "For pages you link to a course, copies the fields you choose (for example the summary into the excerpt) from approved, published course information. Nothing is linked by default, changes are previewed first, and the previous values are kept so the last update can be undone.",
    shortcodes: [], settings: "Settings → PR AI Content Sync",
    stored: "Its settings and, for each linked page, the link, the time of the last update and the values that update replaced.",
    offline: "Linked pages stay as they are.",
    check: health("PR AI Content Sync"),
    removes: "Settings, links and undo information. Page content stays as it is.",
  },
  {
    slug: "pr-ai-course-assistant", icon: MessageCircle, name: "Course Assistant",
    text: "Answers visitors from published course information using fixed rules. Anything it does not hold is handed to a person.",
    needs: "Nothing further. No language model is involved.",
    intro: "Visitors type a question and Connect answers from approved, published course information using fixed rules. No language model is involved, so it cannot invent a price, date, qualification or accreditation. When it does not hold the answer it says so and shows your contact text. It works without JavaScript.",
    shortcodes: [["[prai_course_assistant]", "Shows the question box."]],
    settings: "Settings → PR AI Course Assistant",
    stored: "Its settings only. Only the question text leaves the site, and it is not stored there.",
    offline: "The box shows your contact text instead of an answer.",
    check: health("PR AI Course Assistant"),
    removes: "Its settings.",
  },
  {
    slug: "pr-ai-customer-portal", icon: UserRound, name: "Customer Portal",
    text: "Signed-in customers see their own booking requests, and no one else’s.",
    needs: "The portal switched on for the site, and WordPress accounts with verified email addresses.",
    intro: "Shows a signed-in visitor the booking requests made with the email address on their WordPress account. Connect decides what each address may see: its own requests, and an organisation’s requests only where staff have granted that. Pages holding the portal are marked as not cacheable.",
    shortcodes: [["[prai_my_bookings]", "Shows the visitor’s booking requests."]],
    settings: "Settings → PR AI Customer Portal",
    stored: "Its settings only. Nothing from the portal is cached or stored on the site.",
    offline: "The list is replaced by a “try again later” message.",
    check: health("PR AI Customer Portal"),
    removes: "Its settings.",
  },
];
export const ADDON_PAGES = PLUGIN_PAGES.filter((p) => p.slug !== CORE_SLUG);
export const pluginPage = (slug: string) => PLUGIN_PAGES.find((p) => p.slug === slug);

/** Questions on the plugins page. Each answer restates the plugin readmes; nothing here is a promise beyond them. */
export const QUESTIONS: [string, string][] = [
  ["What happens if Connect is unavailable?", "Add-ons keep showing the last approved information they fetched. Lead Capture still takes enquiries and holds them in a queue on your site until Connect returns. Booking requests are not taken until availability can be checked again."],
  ["What leaves my website?", "Signed requests to Connect, the enquiries and booking requests visitors choose to send, and the text of a question typed into the Course Assistant. Connect Core itself stores and sends no visitor data."],
  ["Can a plugin read or change Dynamics 365?", "No. A site never holds Dynamics credentials and never talks to Dynamics directly. It holds one key id and one signing secret issued by Connect for that site, which can be disabled or replaced in Connect at any time."],
  ["Will a plugin overwrite pages we edited by hand?", "Course Sync only touches posts it created, and text an editor changed by hand is not overwritten unless you choose to. Content Sync changes only the pages you linked and the fields you chose, previews changes first and can undo its last update."],
  ["What does deleting a plugin remove?", "Its settings and cached data. Course posts are kept as ordinary content, and Lead Capture keeps its queue while any enquiry is still waiting, so nothing is lost."],
  ["The connection test fails. What should I check?", "The key id and secret, that the site address registered in Connect matches this site, and that the server clock is correct: requests more than five minutes out are rejected."],
];
