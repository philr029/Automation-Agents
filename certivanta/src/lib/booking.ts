import "server-only";
import { asService } from "./db";
/** Bank holidays in England and Wales. Add the next year when GOV.UK publishes it. */
export const bankHolidays = ["2026-12-25", "2026-12-28", "2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-27", "2027-12-28"];
/** The instant of a given UK wall-clock hour, correct on both sides of a clock change. */
export function ukInstant(day: string, hour: number) {
  const guess = new Date(`${day}T${String(hour).padStart(2, "0")}:00:00Z`), shown = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(guess));
  return new Date(guess.getTime() - ((shown - hour + 24) % 24) * 36e5);
}
export async function bookingSlots(now = new Date()) {
  const d = await asService(async (q) => ({ cfg: (await q("select value from settings where key = 'booking'"))[0]?.value as { days: number[]; hours: number[]; minutes: number; noticeHours: number; weeks: number } | undefined, taken: (await q("select starts_at from bookings where status <> 'cancelled' and starts_at > now()")).map((x) => new Date(x.starts_at).toISOString()) })), c = d.cfg ?? { days: [1, 2, 3, 4, 5], hours: [10, 14], minutes: 30, noticeHours: 24, weeks: 3 }, slots: string[] = [];
  for (let i = 0; i < c.weeks * 7; i++) { const day = new Date(now.getTime() + i * 864e5).toISOString().slice(0, 10); if (bankHolidays.includes(day) || !c.days.includes(new Date(`${day}T12:00:00Z`).getUTCDay())) continue; for (const h of c.hours) { const t = ukInstant(day, h); if (t.getTime() > now.getTime() + c.noticeHours * 36e5 && !d.taken.includes(t.toISOString())) slots.push(t.toISOString()); } }
  return { slots, minutes: c.minutes };
}
