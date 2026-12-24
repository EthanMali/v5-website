import crypto from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import express from "express";
import sharp from "sharp";
import { DateTime, IANAZone } from "luxon";
import { projectRoutes } from "./clientProjects.js";
import { clientRoutes } from "./clients.js";
import { signRoutes } from "./sign.js";
import { calendarFile } from "./ics.js";
import { whenText } from "./mail.js";
import { cleanHours, openSlots } from "./slots.js";

const OWNER = "Ethan Malimon";
const SESSION_DAYS = 14;
const MODES = { zoom: "Zoom", in_person: "In person", phone: "Phone call" };
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const VIDEO_TYPES = ["video/mp4", "video/webm"];
const MB = 1024 * 1024;

class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

function text(body, key, { label = key, max = 300, required = false } = {}) {
  const value = String(body?.[key] ?? "").trim();
  if (required && !value) throw new Problem(400, `${label} is required.`);
  if (value.length > max) throw new Problem(400, `${label} is too long (${max} characters at most).`);
  return value;
}
function whole(body, key, label, min, max) {
  const n = Number(body?.[key]);
  if (!Number.isInteger(n) || n < min || n > max) throw new Problem(400, `${label} must be a whole number from ${min} to ${max}.`);
  return n;
}
function email(body, key, required) {
  const value = text(body, key, { label: "Email", max: 200, required });
  if (value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Problem(400, "That email address doesn't look right.");
  return value;
}
function image(body, key) {
  const value = body?.[key];
  if (!value) return null;
  if (!/^\/api\/images\/[0-9a-f-]{36}$/.test(value)) throw new Problem(400, "That image is not valid.");
  return value;
}
function id(req) {
  if (!/^\d{1,15}$/.test(req.params.id)) throw new Problem(404, "Not found.");
  return req.params.id;
}

function limiter(max, minutes) {
  const hits = new Map();
  return (req, _res, next) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    let entry = hits.get(req.ip);
    if (!entry || entry.until < now) hits.set(req.ip, (entry = { count: 0, until: now + minutes * 60_000 }));
    if (++entry.count > max) throw new Problem(429, "Too many tries. Wait a few minutes and try again.");
    next();
  };
}

// Phone-sized copies of photos, made on first request. The newest few stay in memory.
const WIDTHS = [480, 960, 1600];
sharp.concurrency(1);
function resizer(keep = 60) {
  const made = new Map();
  return (key, width, read) => {
    const name = `${key}/${width}`;
    let job = made.get(name);
    if (!job) {
      job = read().then((bytes) => sharp(bytes).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer());
      job.catch(() => made.delete(name));
    }
    made.delete(name);
    made.set(name, job);
    if (made.size > keep) made.delete(made.keys().next().value);
    return job;
  };
}

export function createApp({ db, adminPassword = "", dist, siteUrl = "", canonicalHost = "", sendMail = null, ownerEmail = "", now = () => new Date() }) {
  const app = express();
  const canLogIn = adminPassword.length >= 12;
  const passwordHash = sha(adminPassword);

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  // One official address: every other one (www, *.up.railway.app) forwards to it.
  if (canonicalHost) app.use((req, res, next) => {
    if (req.hostname === canonicalHost || req.path === "/api/health" || !["GET", "HEAD"].includes(req.method)) return next();
    res.redirect(301, new URL(req.originalUrl.replace(/^\/+/, "/"), siteUrl).href);
  });
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      // Schedule links are secrets, so never pass the address on to other sites.
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    });
    if (/^\/(schedule|project|sign|admin|api)(\/|$)/.test(req.path)) res.set("X-Robots-Tag", "noindex, nofollow");
    if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
    next();
  });
  app.use("/api", express.json({ limit: "100kb" }));

  app.get("/api/ping", (_req, res) => res.status(204).end());
  app.get("/api/health", async (_req, res) => { await db.query("select 1"); res.json({ ok: true }); });

  /* ---------- public content ---------- */
  const PROJECT = `id, title, category, summary, details, before_image as "beforeImage", after_image as "afterImage"`;
  const EXPERIENCE = `id, role, company, location, start_date as "startDate", end_date as "endDate", summary, skills`;
  const HANDS = `id, title, category, work_date as "workDate", location, summary, details, tools, image, published, sort_order as "sortOrder"`;

  app.get("/api/content", async (_req, res) => {
    const [projects, experiences] = await Promise.all([
      db.query(`select ${PROJECT} from projects order by created_at desc`),
      db.query(`select ${EXPERIENCE} from experiences order by created_at desc`),
    ]);
    res.json({ projects, experiences });
  });
  app.get("/api/hands-on", async (_req, res) => {
    res.json(await db.query(`select ${HANDS} from hands_on_entries where published order by sort_order desc, id desc`));
  });
  const resized = resizer();
  app.get("/api/images/:id", async (req, res) => {
    const [file] = await db.query("select type, octet_length(bytes) as size from images where id = $1", [req.params.id]);
    if (!file) throw new Problem(404, "Not found.");
    const width = Number(req.query.w);
    if (WIDTHS.includes(width) && ["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      const small = await resized(req.params.id, width, async () => Buffer.from((await db.query("select bytes from images where id = $1", [req.params.id]))[0].bytes)).catch(() => null);
      if (small) return res.set({ "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" }).end(small);
    }
    // Browsers ask for video in pieces (Safari won't play it otherwise), so honour ranges, 2 MB at a time.
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const first = range ? Number(range[1]) : 0;
    if (first >= file.size) return res.status(416).set("Content-Range", `bytes */${file.size}`).end();
    const last = range ? Math.min(file.size - 1, range[2] ? Number(range[2]) : Infinity, first + 2 * MB - 1) : file.size - 1;
    if (last < first) throw new Problem(400, "That range is not valid.");
    const [part] = await db.query("select substring(bytes from $2::int for $3::int) as bytes from images where id = $1", [req.params.id, first + 1, last - first + 1]);
    if (!part) throw new Problem(404, "Not found.");
    if (range) res.status(206).set("Content-Range", `bytes ${first}-${last}/${file.size}`);
    res.set({ "Content-Type": file.type, "Accept-Ranges": "bytes", "Cache-Control": "public, max-age=31536000, immutable" }).end(Buffer.from(part.bytes));
  });
  app.get("/api/gallery", async (_req, res) => {
    res.json(await db.query("select id, url, type, caption from gallery order by created_at desc, id desc"));
  });

  /* ---------- admin sign-in ---------- */
  const cookie = (req) => /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
  async function signedIn(req) {
    const token = cookie(req);
    if (!token || !canLogIn) return false;
    // Matching the password hash signs every device out when the password changes.
    const rows = await db.query("select 1 from sessions where token_hash = $1 and password_hash = $2 and expires_at > now()", [sha(token), passwordHash]);
    return rows.length > 0;
  }
  const cookieOptions = (req) => ({ httpOnly: true, sameSite: "strict", secure: req.secure, path: "/" });

  app.get("/api/admin/me", async (req, res) => res.json({ signedIn: await signedIn(req), ready: canLogIn }));
  app.post("/api/admin/login", limiter(10, 15), async (req, res) => {
    if (!canLogIn) throw new Problem(503, "Admin is locked until ADMIN_PASSWORD (12 characters or more) is set on the server.");
    const given = Buffer.from(sha(String(req.body?.password ?? "")));
    if (!crypto.timingSafeEqual(given, Buffer.from(passwordHash))) throw new Problem(401, "That password isn't right.");
    const token = crypto.randomBytes(32).toString("base64url");
    await db.query("delete from sessions where expires_at < now()");
    await db.query("insert into sessions values ($1, $2, $3)", [sha(token), passwordHash, new Date(Date.now() + SESSION_DAYS * 864e5)]);
    res.cookie("session", token, { ...cookieOptions(req), maxAge: SESSION_DAYS * 864e5 }).json({ ok: true });
  });
  app.post("/api/admin/logout", async (req, res) => {
    const token = cookie(req);
    if (token) await db.query("delete from sessions where token_hash = $1", [sha(token)]);
    res.clearCookie("session", cookieOptions(req)).json({ ok: true });
  });

  const admin = express.Router();
  app.use("/api/admin", async (req, _res, next) => {
    if (!(await signedIn(req))) throw new Problem(401, "Please sign in.");
    next();
  }, admin);

  /* ---------- admin content ---------- */
  admin.post("/images", express.raw({ type: () => true, limit: "50mb" }), async (req, res) => {
    const type = req.headers["content-type"];
    const video = VIDEO_TYPES.includes(type);
    if (!(video || IMAGE_TYPES.includes(type)) || !Buffer.isBuffer(req.body)) throw new Problem(415, "Use a JPG, PNG, WebP or GIF image, or an MP4 or WebM video.");
    if (!video && req.body.length > 8 * MB) throw new Problem(413, "Images must be under 8 MB.");
    const key = crypto.randomUUID();
    await db.query("insert into images (id, type, bytes) values ($1, $2, $3)", [key, type, req.body]);
    res.status(201).json({ url: `/api/images/${key}` });
  });
  const dropImage = (url) => url && db.query("delete from images where id = $1", [url.split("/").pop()]);

  admin.post("/gallery", async (req, res) => {
    const url = image(req.body, "url");
    const caption = text(req.body, "caption", { label: "Caption" });
    const [file] = url ? await db.query("select type from images where id = $1", [url.split("/").pop()]) : [];
    if (!file) throw new Problem(400, "Choose a photo or video first.");
    const rows = await db.query("insert into gallery (url, type, caption) values ($1,$2,$3) returning id, url, type, caption", [url, file.type, caption]);
    res.status(201).json(rows[0]);
  });
  admin.delete("/gallery/:id", async (req, res) => {
    const [old] = await db.query("delete from gallery where id = $1 returning url", [id(req)]);
    await dropImage(old?.url);
    res.json({ ok: true });
  });

  admin.post("/projects", async (req, res) => {
    const b = req.body;
    const rows = await db.query(
      `insert into projects (title, category, summary, details, before_image, after_image) values ($1,$2,$3,$4,$5,$6) returning ${PROJECT}`,
      [text(b, "title", { label: "Title", required: true }), text(b, "category", { label: "Category", required: true }),
        text(b, "summary", { label: "Summary", max: 3000, required: true }), text(b, "details", { label: "Details", max: 20000 }),
        image(b, "beforeImage"), image(b, "afterImage")]);
    res.status(201).json(rows[0]);
  });
  admin.post("/experiences", async (req, res) => {
    const b = req.body;
    const need = (key, label) => text(b, key, { label, required: true });
    const rows = await db.query(
      `insert into experiences (role, company, location, start_date, end_date, summary, skills) values ($1,$2,$3,$4,$5,$6,$7) returning ${EXPERIENCE}`,
      [need("role", "Role"), need("company", "Company"), text(b, "location") || "Gresham, OR", need("startDate", "Start date"),
        need("endDate", "End date"), text(b, "summary", { label: "Summary", max: 3000, required: true }), text(b, "skills", { label: "Skills", max: 1000 })]);
    res.status(201).json(rows[0]);
  });

  const handsValues = (b) => [
    text(b, "title", { label: "Title", required: true }), text(b, "category", { label: "Category", required: true }),
    text(b, "workDate", { label: "Date", required: true }), text(b, "location") || "Gresham, OR",
    text(b, "summary", { label: "Summary", max: 3000, required: true }), text(b, "details", { label: "Details", max: 20000 }),
    text(b, "tools", { label: "Tools", max: 1000 }), image(b, "image"), Boolean(b.published), whole(b, "sortOrder", "Display priority", -100000, 100000)];
  admin.get("/hands-on", async (_req, res) => {
    res.json(await db.query(`select ${HANDS} from hands_on_entries order by sort_order desc, id desc`));
  });
  admin.post("/hands-on", async (req, res) => {
    const rows = await db.query(
      `insert into hands_on_entries (title, category, work_date, location, summary, details, tools, image, published, sort_order)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning ${HANDS}`, handsValues(req.body));
    res.status(201).json(rows[0]);
  });
  admin.put("/hands-on/:id", async (req, res) => {
    const values = handsValues(req.body);
    const [old] = await db.query("select image from hands_on_entries where id = $1", [id(req)]);
    if (!old) throw new Problem(404, "That entry no longer exists.");
    const rows = await db.query(
      `update hands_on_entries set title=$1, category=$2, work_date=$3, location=$4, summary=$5, details=$6, tools=$7, image=$8, published=$9, sort_order=$10
       where id=$11 returning ${HANDS}`, [...values, id(req)]);
    if (old.image !== values[7]) await dropImage(old.image);
    res.json(rows[0]);
  });
  admin.delete("/hands-on/:id", async (req, res) => {
    const [old] = await db.query("delete from hands_on_entries where id = $1 returning image", [id(req)]);
    await dropImage(old?.image);
    res.json({ ok: true });
  });

  clientRoutes(admin, { db, sendMail, ownerEmail, siteUrl, now, Problem, text, email });
  projectRoutes(app, admin, { db, sendMail, ownerEmail, siteUrl, now, Problem, text, email, id });
  signRoutes(app, admin, { db, sendMail, ownerEmail, now, Problem, text, email, limiter });

  /* ---------- admin scheduling ---------- */
  const getSettings = async (q = db.query) => (await q("select * from schedule_settings where id = 1"))[0];
  const settingsOut = (s) => ({ timezone: s.timezone, hours: s.hours, daysOff: s.days_off, bufferMinutes: s.buffer_minutes, noticeHours: s.notice_hours });

  admin.get("/schedule", async (_req, res) => {
    const settings = await getSettings();
    const links = await db.query(`
      select l.*, b.id as booking_id, b.start_at, b.end_at, b.guest_name as booked_name, b.guest_email as booked_email, b.guest_phone, b.note
      from schedule_links l left join bookings b on b.link_id = l.id and b.cancelled_by is null
      order by l.created_at desc`);
    res.json({
      settings: settingsOut(settings),
      links: links.map((l) => ({
        id: l.id, token: l.token, title: l.title, guestName: l.guest_name, guestEmail: l.guest_email, duration: l.duration,
        mode: l.mode, location: l.location, customHours: Boolean(l.hours), revoked: l.revoked,
        expired: !l.booking_id && isExpired(l, settings),
        booking: l.booking_id && { id: l.booking_id, start: l.start_at, end: l.end_at, name: l.booked_name, email: l.booked_email, phone: l.guest_phone, note: l.note },
      })),
    });
  });
  admin.put("/schedule/settings", async (req, res) => {
    const b = req.body;
    const hours = cleanHours(b.hours);
    if (!hours) throw new Problem(400, "Check your hours: each end time must be after its start, and times can't overlap.");
    if (!IANAZone.isValidZone(b.timezone)) throw new Problem(400, "Choose a valid time zone.");
    const daysOff = Array.isArray(b.daysOff) ? [...new Set(b.daysOff)].sort() : [];
    if (daysOff.length > 400 || daysOff.some((d) => !/^\d{4}-\d\d-\d\d$/.test(d))) throw new Problem(400, "Check your days off.");
    await db.query("update schedule_settings set timezone=$1, hours=$2, days_off=$3, buffer_minutes=$4, notice_hours=$5 where id = 1",
      [b.timezone, JSON.stringify(hours), JSON.stringify(daysOff), whole(b, "bufferMinutes", "Gap between meetings", 0, 240), whole(b, "noticeHours", "Minimum notice", 0, 720)]);
    res.json(settingsOut(await getSettings()));
  });
  admin.post("/schedule/links", async (req, res) => {
    const b = req.body;
    if (!Object.hasOwn(MODES, b.mode)) throw new Problem(400, "Choose how you'll meet.");
    const location = text(b, "location", { label: b.mode === "zoom" ? "Zoom link" : "Address", max: 500, required: b.mode !== "phone" });
    if (b.mode === "zoom" && !/^https:\/\/\S+$/.test(location)) throw new Problem(400, "Paste the full Zoom link, starting with https://");
    const hours = b.hours ? cleanHours(b.hours) : null;
    if (b.hours && !hours) throw new Problem(400, "Check the hours for this link: each end time must be after its start, and times can't overlap.");
    if (hours && !Object.values(hours).some((r) => r.length)) throw new Problem(400, "Turn on at least one day for this link.");
    const token = crypto.randomBytes(18).toString("base64url");
    await db.query(
      `insert into schedule_links (token, title, guest_name, guest_email, duration, mode, location, message, hours, days_ahead, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [token, text(b, "title", { label: "Meeting name", max: 120, required: true }), text(b, "guestName", { label: "Person's name", max: 120, required: true }),
        email(b, "guestEmail"), whole(b, "duration", "Meeting length", 5, 480), b.mode, location, text(b, "message", { label: "Message", max: 1000 }),
        hours && JSON.stringify(hours), whole(b, "daysAhead", "Booking window", 1, 180), now()]);
    res.status(201).json({ token });
  });
  admin.post("/schedule/links/:id/revoke", async (req, res) => {
    await db.query("update schedule_links set revoked = $2 where id = $1", [id(req), req.body?.revoked !== false]);
    res.json({ ok: true });
  });
  admin.post("/schedule/bookings/:id/cancel", async (req, res) => {
    const [booking] = await db.query("update bookings set cancelled_by = 'host' where id = $1 and cancelled_by is null returning *", [id(req)]);
    res.json({ ok: true });
    if (booking) notify("host-cancelled", booking);
  });

  /* ---------- the guest's side: everything needs the link's token ---------- */
  function isExpired(link, settings) {
    const day = (d) => DateTime.fromJSDate(new Date(d), { zone: settings.timezone }).startOf("day");
    return day(now()) > day(link.created_at).plus({ days: link.days_ahead });
  }

  async function loadLink(token, q = db.query) {
    const [link] = await q("select * from schedule_links where token = $1", [token]);
    if (!link || link.revoked) throw new Problem(404, "This scheduling link isn't active. Ask Ethan for a new one.");
    const [booking] = await q("select * from bookings where link_id = $1 and cancelled_by is null", [link.id]);
    return { link, booking };
  }
  async function slotsFor(link, q = db.query) {
    const busy = await q("select start_at, end_at from bookings where cancelled_by is null and end_at > $1", [new Date(now().getTime() - 864e5)]);
    return openSlots({ link, settings: await getSettings(q), busy, now: now() });
  }
  const guestView = (link, booking, slots, timezone) => ({
    title: link.title, guestName: link.guest_name, guestEmail: link.guest_email, duration: link.duration, mode: link.mode,
    message: link.message, hostTimezone: timezone,
    // The Zoom link is only handed over once a time is booked.
    location: link.mode === "zoom" && !booking ? "" : link.location,
    slots, booking: booking ? { start: booking.start_at, end: booking.end_at, name: booking.guest_name, phone: booking.guest_phone,
      canCancel: new Date(booking.start_at) > now() } : null,
  });

  /* ---------- booking emails: sent after the reply, so a mail problem never blocks a booking ---------- */
  const calendarFor = (link, booking, title) => {
    const where = link.mode === "phone" ? `Phone: ${booking.guest_phone}` : link.location;
    return calendarFile({ uid: `booking-${booking.id}@portfolio`, start: booking.start_at, end: booking.end_at, title, location: where,
      description: [`${MODES[link.mode]}, ${link.duration} minutes`, where, booking.note].filter(Boolean).join("\n") });
  };
  async function notify(event, booking) {
    if (!sendMail) return;
    try {
      const [link] = await db.query("select * from schedule_links where id = $1", [booking.link_id]);
      const { timezone } = await getSettings();
      const guestWhen = whenText(booking, booking.guest_timezone, timezone);
      const ownerWhen = whenText(booking, timezone, timezone);
      const booked = event === "booked";
      const how = [["How", `${MODES[link.mode]}, ${link.duration} minutes`],
        [{ zoom: "Zoom link", in_person: "Where", phone: "Phone" }[link.mode], link.mode === "phone" ? booking.guest_phone : link.location]];
      const invite = `${siteUrl}/schedule/${link.token}`;
      const toGuest = {
        key: `booking-${booking.id}-${event}-guest`, to: booking.guest_email, replyTo: ownerEmail,
        subject: `${booked ? "Booked" : "Cancelled"}: ${link.title} with ${OWNER}`,
        heading: booked ? "Your meeting is booked" : event === "host-cancelled" ? `${OWNER} cancelled this meeting` : "Your meeting is cancelled",
        rows: [["Meeting", link.title], ["When", guestWhen], ...(booked ? how : [])],
        link: booked ? { label: "View, change or cancel", url: invite } : link.revoked ? null : { label: "Pick another time", url: invite },
        calendar: booked && calendarFor(link, booking, `${link.title} with ${OWNER}`),
      };
      const toOwner = {
        key: `booking-${booking.id}-${event}-owner`, to: ownerEmail, replyTo: booking.guest_email,
        subject: `${booking.guest_name} ${booked ? "booked" : "cancelled"}: ${link.title}`,
        heading: `${booking.guest_name} ${booked ? "booked a meeting" : "cancelled a meeting"}`,
        rows: [["Meeting", link.title], ["When", ownerWhen], ["Name", booking.guest_name], ["Email", booking.guest_email], ...(booked ? [...how, ["Note", booking.note]] : [])],
        link: { label: "Open admin", url: `${siteUrl}/admin` },
        calendar: booked && calendarFor(link, booking, `${link.title} with ${booking.guest_name}`),
      };
      await Promise.all((event === "host-cancelled" ? [toGuest] : [toGuest, toOwner]).map(sendMail));
    } catch (e) { console.error("Booking emails failed:", e); }
  }

  const guestLimit = limiter(120, 5);
  app.get("/api/schedule/:token", guestLimit, async (req, res) => {
    const { link, booking } = await loadLink(req.params.token);
    const settings = await getSettings();
    res.json(guestView(link, booking, booking ? [] : await slotsFor(link), settings.timezone));
  });
  app.post("/api/schedule/:token/book", limiter(20, 10), async (req, res) => {
    const b = req.body;
    const name = text(b, "name", { label: "Your name", max: 120, required: true });
    const mail = email(b, "email", true);
    const note = text(b, "note", { label: "Note", max: 1000 });
    const zone = IANAZone.isValidZone(b?.timezone) ? b.timezone : "";
    const start = new Date(b?.start);
    if (Number.isNaN(start.getTime())) throw new Problem(400, "Pick a time first.");
    let made;
    const view = await db.tx(async (q) => {
      await q("select pg_advisory_xact_lock(7461)"); // one booking at a time, so gaps between meetings hold too
      const { link, booking } = await loadLink(req.params.token, q);
      if (booking) throw new Problem(409, "This link already has a meeting booked. Reload the page to see it.");
      const phone = text(b, "phone", { label: "Your phone number", max: 40, required: link.mode === "phone" });
      if (!(await slotsFor(link, q)).includes(start.toISOString())) throw new Problem(409, "That time was just taken. Please pick another.");
      [made] = await q(
        "insert into bookings (link_id, start_at, end_at, guest_name, guest_email, guest_phone, note, guest_timezone) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *",
        [link.id, start, new Date(start.getTime() + link.duration * 60_000), name, mail, phone, note, zone]);
      return guestView(link, made, [], (await getSettings(q)).timezone);
    });
    res.status(201).json(view);
    notify("booked", made);
  });
  app.post("/api/schedule/:token/cancel", guestLimit, async (req, res) => {
    const { booking } = await loadLink(req.params.token);
    if (!booking) throw new Problem(409, "There's no meeting to cancel.");
    if (new Date(booking.start_at) <= now()) throw new Problem(409, "This meeting has already started.");
    const [cancelled] = await db.query("update bookings set cancelled_by = 'guest' where id = $1 and cancelled_by is null returning *", [booking.id]);
    res.json({ ok: true });
    if (cancelled) notify("guest-cancelled", cancelled);
  });

  const sendCalendar = (res, link, booking, title) => {
    res.set({ "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="meeting.ics"' })
      .send(calendarFor(link, booking, title));
  };
  app.get("/api/schedule/:token/meeting.ics", guestLimit, async (req, res) => {
    const { link, booking } = await loadLink(req.params.token);
    if (!booking) throw new Problem(404, "No meeting is booked.");
    sendCalendar(res, link, booking, `${link.title} with ${OWNER}`);
  });
  admin.get("/schedule/bookings/:id/meeting.ics", async (req, res) => {
    const [booking] = await db.query("select * from bookings where id = $1 and cancelled_by is null", [id(req)]);
    if (!booking) throw new Problem(404, "No meeting is booked.");
    const [link] = await db.query("select * from schedule_links where id = $1", [booking.link_id]);
    sendCalendar(res, link, booking, `${link.title} with ${booking.guest_name}`);
  });

  app.use("/api", () => { throw new Problem(404, "Not found."); });

  /* ---------- the site itself ---------- */
  if (dist && existsSync(dist)) {
    app.use("/assets", express.static(path.join(dist, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
    app.use(express.static(dist, { index: false }));
    const page = readFileSync(path.join(dist, "index.html"), "utf8");
    const escape = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    app.use((req, res) => {
      const invite = req.path.startsWith("/schedule");
      const values = {
        SITE: siteUrl, PATH: req.path,
        SHARE_TITLE: invite ? "Schedule a meeting with Ethan Malimon" : "Ethan Malimon | Portfolio",
        SHARE_TEXT: invite ? "Pick a time that works for you." : "Development, technical systems, hands-on work, and leadership.",
      };
      if (invite || req.path.startsWith("/admin")) res.set("X-Robots-Tag", "noindex");
      res.set("Cache-Control", "no-cache").type("html").send(page.replace(/%(SITE|PATH|SHARE_TITLE|SHARE_TEXT)%/g, (_m, key) => escape(values[key])));
    });
  }

  app.use((err, _req, res, _next) => {
    const status = err.status ?? (err.code === "23P01" || err.code === "23505" ? 409 : 500);
    if (status >= 500 && !(err instanceof Problem)) console.error(err);
    const message = err instanceof Problem ? err.message
      : status === 413 ? "Files must be under 50 MB."
      : status === 409 ? "That time was just taken. Please pick another."
      : status < 500 ? "That request didn't work." : "Something went wrong on our side. Please try again.";
    res.status(status).json({ error: message });
  });
  return app;
}
