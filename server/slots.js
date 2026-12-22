import { DateTime } from "luxon";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Weekly hours: { "1": [["09:00","17:00"]], ... "7": [] }, Monday = 1. Returns null when invalid. */
export function cleanHours(input) {
  if (!input || typeof input !== "object") return null;
  const out = {};
  for (let day = 1; day <= 7; day++) {
    const ranges = input[day] ?? [];
    if (!Array.isArray(ranges) || ranges.length > 6) return null;
    const sorted = [];
    for (const r of ranges) {
      if (!Array.isArray(r) || !TIME.test(r[0]) || !TIME.test(r[1]) || r[0] >= r[1]) return null;
      sorted.push([r[0], r[1]]);
    }
    sorted.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (sorted.some((r, i) => i && r[0] < sorted[i - 1][1])) return null;
    out[day] = sorted;
  }
  return out;
}

const at = (day, time) => {
  const [hour, minute] = time.split(":").map(Number);
  return day.set({ hour, minute });
};

/** Every start time (UTC ISO) a guest may book on this link right now. */
export function openSlots({ link, settings, busy, now = new Date() }) {
  const zone = settings.timezone;
  const hours = link.hours ?? settings.hours;
  const earliest = now.getTime() + settings.notice_hours * 3600_000;
  const length = link.duration * 60_000;
  const step = (link.duration < 30 ? 15 : 30) * 60_000;
  const buffer = settings.buffer_minutes * 60_000;
  const taken = busy.map((b) => [new Date(b.start_at).getTime() - buffer, new Date(b.end_at).getTime() + buffer]);
  const today = DateTime.fromJSDate(now, { zone }).startOf("day");
  // The window is fixed when the link is made, so an old link runs out.
  const last = DateTime.fromJSDate(new Date(link.created_at), { zone }).startOf("day").plus({ days: link.days_ahead });

  const slots = [];
  for (let day = today; day <= last; day = day.plus({ days: 1 })) {
    if (settings.days_off.includes(day.toISODate())) continue;
    for (const [from, to] of hours[day.weekday] ?? []) {
      const end = at(day, to).toMillis();
      for (let t = at(day, from).toMillis(); t + length <= end; t += step) {
        if (t < earliest) continue;
        if (taken.some(([a, b]) => t < b && t + length > a)) continue;
        slots.push(new Date(t).toISOString());
      }
    }
  }
  return slots;
}
