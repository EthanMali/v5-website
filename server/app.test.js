import { once } from "node:events";
import path from "node:path";
import http from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import sharp from "sharp";
import { createApp } from "./app.js";
import { openDb } from "./db.js";
import { createMailer } from "./mail.js";
import { cleanHours, openSlots } from "./slots.js";

const PASSWORD = "local-test-password";
let clock = new Date("2027-01-04T14:00:00Z"); // Monday 08:00 in Springfield
let db, server, base, cookie;

const call = async (method, url, body, auth = true) => {
  const res = await fetch(base + url, {
    method, headers: { ...(body && { "Content-Type": "application/json" }), ...(auth && cookie && { cookie }) }, body: body && JSON.stringify(body) });
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, headers: res.headers, body: type.includes("json") ? await res.json() : await res.text() };
};
const newLink = async (extra) => {
  const r = await call("POST", "/api/admin/schedule/links", { title: "Intro", guestName: "Sam", duration: 30, mode: "zoom", location: "https://zoom.us/j/1", daysAhead: 14, ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.token;
};
const guest = { name: "Sam", email: "sam@example.com" };

before(async () => {
  db = await openDb();
  await db.query("update schedule_settings set timezone = $1", ["America/Chicago"]);
  server = createApp({ db, adminPassword: PASSWORD, now: () => clock }).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); });

test("ping answers with an empty reply that is never cached", async () => {
  const r = await fetch(base + "/api/ping");
  assert.deepEqual([r.status, r.headers.get("cache-control"), await r.text()], [204, "no-store", ""]);
});

test("admin is closed without signing in", async () => {
  for (const [m, u] of [["GET", "/api/admin/schedule"], ["POST", "/api/admin/schedule/links"], ["POST", "/api/admin/projects"], ["DELETE", "/api/admin/hands-on/1"], ["POST", "/api/admin/images"]])
    assert.equal((await call(m, u, m === "GET" ? undefined : {})).status, 401, u);
  assert.equal((await call("POST", "/api/admin/login", { password: "wrong" })).status, 401);
  const ok = await call("POST", "/api/admin/login", { password: PASSWORD });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("set-cookie"), /HttpOnly; SameSite=Strict/);
  cookie = ok.headers.get("set-cookie").split(";")[0];
  assert.equal((await call("GET", "/api/admin/schedule")).status, 200);
});

test("a missing or short password keeps admin locked", async () => {
  for (const adminPassword of [undefined, "short"]) {
    const s = createApp({ db, adminPassword }).listen(0);
    await new Promise((r) => s.once("listening", r));
    const r = await fetch(`http://127.0.0.1:${s.address().port}/api/admin/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: adminPassword ?? "" }) });
    assert.equal(r.status, 503);
    s.close();
  }
});

test("without a valid link there is nothing to see or book", async () => {
  assert.equal((await call("GET", "/api/schedule/nope", undefined, false)).status, 404);
  assert.equal((await call("POST", "/api/schedule/nope/book", { ...guest, start: clock }, false)).status, 404);
});

test("guest books, Zoom link appears only then, link is single use, cancel reopens", async () => {
  const token = await newLink();
  const url = `/api/schedule/${token}`;
  const open = (await call("GET", url, undefined, false)).body;
  assert.equal(open.location, "");
  assert.equal(open.slots[0], "2027-01-05T15:00:00.000Z"); // 12h notice rules out Monday; Tuesday opens 09:00 Central
  assert.equal((await call("POST", url + "/book", { ...guest, start: "2027-01-05T03:00:00Z" }, false)).status, 409);
  assert.equal((await call("POST", url + "/book", { name: "Sam", email: "bad", start: open.slots[0] }, false)).status, 400);
  const made = await call("POST", url + "/book", { ...guest, start: open.slots[0] }, false);
  assert.equal(made.status, 201);
  assert.equal(made.body.location, "https://zoom.us/j/1");
  assert.equal((await call("POST", url + "/book", { ...guest, start: open.slots[5] }, false)).status, 409);
  const ics = (await call("GET", url + "/meeting.ics", undefined, false)).body;
  assert.match(ics, /DTSTART:20270105T150000Z\r\nDTEND:20270105T153000Z/);
  // Another guest can't take that time, nor one inside the 15 minute gap.
  const other = (await call("GET", `/api/schedule/${await newLink()}`, undefined, false)).body.slots;
  assert.equal(other[0], "2027-01-05T16:00:00.000Z");
  assert.equal((await call("GET", "/api/admin/schedule")).body.links.find((l) => l.token === token).booking.email, guest.email);
  assert.equal((await call("POST", url + "/cancel", {}, false)).status, 200);
  assert.equal((await call("GET", url, undefined, false)).body.slots[0], open.slots[0]);
});

test("two people racing for one time: exactly one wins", async () => {
  const [a, b] = [await newLink(), await newLink()];
  const start = "2027-01-06T16:00:00.000Z";
  const results = await Promise.all([a, b].map((t) => call("POST", `/api/schedule/${t}/book`, { ...guest, start }, false)));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
});

test("custom hours, phone rules, turned-off and expired links", async () => {
  const token = await newLink({ mode: "phone", location: "", duration: 60, hours: { 6: [["10:00", "12:00"]] } });
  const url = `/api/schedule/${token}`;
  const { slots } = (await call("GET", url, undefined, false)).body;
  assert.deepEqual(slots.slice(0, 3), ["2027-01-09T16:00:00.000Z", "2027-01-09T16:30:00.000Z", "2027-01-09T17:00:00.000Z"]);
  assert.equal((await call("POST", url + "/book", { ...guest, start: slots[0] }, false)).status, 400);
  const { id } = (await call("GET", "/api/admin/schedule")).body.links.find((l) => l.token === token);
  await call("POST", `/api/admin/schedule/links/${id}/revoke`, { revoked: true });
  assert.equal((await call("GET", url, undefined, false)).status, 404);
  const old = await newLink({ daysAhead: 1 });
  const saved = clock;
  clock = new Date("2027-01-07T14:00:00Z");
  assert.deepEqual((await call("GET", `/api/schedule/${old}`, undefined, false)).body.slots, []);
  assert.equal((await call("GET", "/api/admin/schedule")).body.links.find((l) => l.token === old).expired, true);
  clock = saved;
});

test("bad link and settings input is refused", async () => {
  const link = { title: "x", guestName: "y", duration: 30, mode: "zoom", location: "https://z", daysAhead: 7 };
  for (const bad of [{ duration: 0 }, { duration: 1.5 }, { mode: "constructor" }, { location: "javascript:alert(1)" }, { guestName: "" }, { hours: {} }])
    assert.equal((await call("POST", "/api/admin/schedule/links", { ...link, ...bad })).status, 400, JSON.stringify(bad));
  const { settings } = (await call("GET", "/api/admin/schedule")).body;
  assert.equal((await call("PUT", "/api/admin/schedule/settings", { ...settings, timezone: "Mars/Base" })).status, 400);
  assert.equal((await call("PUT", "/api/admin/schedule/settings", { ...settings, daysOff: ["2027-01-05"] })).body.daysOff[0], "2027-01-05");
  assert.equal((await call("GET", `/api/schedule/${await newLink()}`, undefined, false)).body.slots[0].slice(0, 10), "2027-01-06");
});

test("hours validation and daylight saving", () => {
  assert.equal(cleanHours({ 1: [["10:00", "09:00"]] }), null);
  assert.equal(cleanHours({ 1: [["09:00", "11:00"], ["10:00", "12:00"]] }), null);
  const settings = { timezone: "America/Chicago", hours: cleanHours({ 5: [["09:00", "09:30"]], 1: [["09:00", "09:30"]] }), days_off: [], buffer_minutes: 0, notice_hours: 0 };
  const now = new Date("2027-03-12T06:00:00Z");
  assert.deepEqual(openSlots({ link: { duration: 30, days_ahead: 4, created_at: now, hours: null }, settings, busy: [], now }),
    ["2027-03-12T15:00:00.000Z", "2027-03-15T14:00:00.000Z"]);
});

test("content and images round-trip; drafts stay private; the photo goes with its entry", async () => {
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const up = await fetch(base + "/api/admin/images", { method: "POST", headers: { cookie, "Content-Type": "image/png" }, body: png });
  const { url } = await up.json();
  assert.deepEqual(Buffer.from(await (await fetch(base + url)).arrayBuffer()), png);
  const svg = await fetch(base + "/api/admin/images", { method: "POST", headers: { cookie, "Content-Type": "image/svg+xml" }, body: "<svg/>" });
  assert.equal(svg.status, 415);
  const entry = { title: "Rack", category: "Cabling", workDate: "2026", summary: "s", sortOrder: 0, image: url, published: false };
  const { body } = await call("POST", "/api/admin/hands-on", entry);
  assert.equal((await call("GET", "/api/hands-on")).body.length, 0);
  assert.equal((await call("PUT", `/api/admin/hands-on/${body.id}`, { ...entry, published: true })).status, 200);
  assert.equal((await call("GET", "/api/hands-on")).body[0].image, url);
  await call("DELETE", `/api/admin/hands-on/${body.id}`);
  assert.equal((await fetch(base + url)).status, 404);
  assert.equal((await call("POST", "/api/admin/projects", { title: "P", category: "C", summary: "S" })).status, 201);
  assert.equal((await call("POST", "/api/admin/experiences", { role: "R", company: "C", startDate: "a", endDate: "b", summary: "s" })).status, 201);
  const content = (await call("GET", "/api/content")).body;
  assert.equal(content.projects.length + content.experiences.length, 2);
  await call("POST", "/api/admin/logout", {});
  assert.equal((await call("GET", "/api/admin/schedule")).status, 401);
});

test("one official address: redirects, share tags, no indexing of invites", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "site-"));
  await writeFile(path.join(dir, "index.html"), await readFile(new URL("../index.html", import.meta.url)));
  const s = createApp({ db, dist: dir, siteUrl: "https://example.dev", canonicalHost: "example.dev" }).listen(0);
  await once(s, "listening");
  const get = (url, host) => new Promise((resolve, reject) => http.get({ port: s.address().port, path: url, headers: { host } }, (res) => {
    let body = ""; res.on("data", (d) => (body += d)); res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).on("error", reject));
  try {
    const moved = await get("/schedule/abc?x=1", "old.up.railway.app");
    assert.equal(moved.status, 301);
    assert.equal(moved.headers.location, "https://example.dev/schedule/abc?x=1");
    assert.equal((await get("//evil.test/x", "www.example.dev")).headers.location, "https://example.dev/evil.test/x");
    assert.equal((await get("/api/health", "healthcheck.railway.app")).status, 200);
    const home = await get("/", "example.dev");
    assert.equal(home.status, 200);
    assert.match(home.body, /og:image" content="https:\/\/example\.dev\/og\.png"/);
    assert.doesNotMatch(home.body, /%(SITE|PATH|SHARE)/);
    const invite = await get('/schedule/a"><script>', "example.dev");
    assert.match(invite.body, /Schedule a meeting with Ethan Malimon/);
    assert.equal(invite.headers["x-robots-tag"], "noindex");
    assert.ok(!invite.body.includes('a"><script>'));
  } finally { s.close(); await rm(dir, { recursive: true }); }
});

test("booking emails reach both people; cancelling tells the right ones", async () => {
  cookie = (await call("POST", "/api/admin/login", { password: PASSWORD })).headers.get("set-cookie").split(";")[0];
  const sent = [];
  const s = createApp({ db, adminPassword: PASSWORD, siteUrl: "https://example.dev", ownerEmail: "owner@example.com", sendMail: async (m) => sent.push(m), now: () => clock }).listen(0);
  await once(s, "listening");
  const root = `http://127.0.0.1:${s.address().port}/api`;
  const post = (url, body = {}) => fetch(root + url, { method: "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) });
  const until = async (n) => { for (let i = 0; i < 100 && sent.length < n; i++) await new Promise((r) => setTimeout(r, 10)); assert.equal(sent.length, n); };
  try {
    const token = await newLink();
    const { slots } = await (await fetch(`${root}/schedule/${token}`)).json();
    const book = () => post(`/schedule/${token}/book`, { ...guest, start: slots.at(-1), timezone: "America/New_York" });
    assert.equal((await book()).status, 201);
    await until(2);
    const [toGuest, toOwner] = sent;
    assert.deepEqual([toGuest.to, toGuest.replyTo, toOwner.to, toOwner.replyTo], [guest.email, "owner@example.com", "owner@example.com", guest.email]);
    assert.match(toGuest.rows[1][1], /E[SD]T/);
    assert.match(toOwner.rows[1][1], /C[SD]T/);
    assert.equal(toGuest.link.url, `https://example.dev/schedule/${token}`);
    assert.match(toGuest.calendar, /BEGIN:VCALENDAR/);
    assert.equal((await book()).status, 409);
    await post(`/schedule/${token}/cancel`);
    await until(4);
    assert.match(sent[3].subject, /Sam cancelled/);
    assert.equal((await book()).status, 201);
    await until(6);
    const { booking } = (await call("GET", "/api/admin/schedule")).body.links.find((l) => l.token === token);
    await post(`/admin/schedule/bookings/${booking.id}/cancel`);
    await post(`/admin/schedule/bookings/${booking.id}/cancel`);
    await until(7);
    assert.equal(sent[6].to, guest.email);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(sent.length, 7);
  } finally { s.close(); }
});

test("mailer escapes guest text, retries outages with one key, and gives up on refusals", async () => {
  assert.equal(createMailer({ apiKey: "" }), null);
  const calls = [];
  const replies = [500, 200, 403];
  const send = createMailer({ apiKey: "k", from: "a@b.c", wait: 1, fetch: async (_u, o) => { calls.push(o); return new Response("{}", { status: replies.shift() }); } });
  const mail = { key: "one", to: "x@y.z", replyTo: "o@y.z", subject: "Hi\nthere", heading: "<b>Sam</b>", rows: [["Note", "<script>"], ["Empty", ""]], calendar: "ICS" };
  assert.equal(await send(mail), true);
  assert.deepEqual(calls.map((c) => c.headers["Idempotency-Key"]), ["one", "one"]);
  const body = JSON.parse(calls[0].body);
  assert.equal(body.subject, "Hi there");
  assert.ok(!body.html.includes("<script>") && !body.html.includes("<b>Sam") && !body.html.includes("Empty"));
  assert.equal(Buffer.from(body.attachments[0].content, "base64").toString(), "ICS");
  assert.equal(await send(mail), false);
  assert.equal(calls.length, 3);
});

test("gallery: photos and video, ranges for playback, removal deletes the file", async () => {
  const put = (type, body) => fetch(base + "/api/admin/images", { method: "POST", headers: { cookie, "Content-Type": type }, body });
  const bytes = Buffer.from(Array.from({ length: 100 }, (_, i) => i));
  const { url } = await (await put("video/mp4", bytes)).json();
  assert.equal((await call("POST", "/api/admin/gallery", { url }, false)).status, 401);
  assert.equal((await call("POST", "/api/admin/gallery", {})).status, 400);
  const added = await call("POST", "/api/admin/gallery", { url, caption: "Rack" });
  assert.equal(added.status, 201);
  assert.deepEqual((await call("GET", "/api/gallery", undefined, false)).body.map((g) => [g.url, g.type, g.caption]), [[url, "video/mp4", "Rack"]]);
  const part = await fetch(base + url, { headers: { Range: "bytes=10-19" } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), "bytes 10-19/100");
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(10, 20));
  assert.equal((await fetch(base + url, { headers: { Range: "bytes=100-" } })).status, 416);
  assert.deepEqual(Buffer.from(await (await fetch(base + url)).arrayBuffer()), bytes);
  assert.equal((await put("image/png", Buffer.alloc(8 * 1024 * 1024 + 1))).status, 413);
  await call("DELETE", `/api/admin/gallery/${added.body.id}`);
  assert.equal((await fetch(base + url)).status, 404);
  assert.equal((await call("GET", "/api/gallery", undefined, false)).body.length, 0);
});

test("photos come in phone sizes; odd widths and unreadable files fall back to the original", async () => {
  const put = async (body) => (await (await fetch(base + "/api/admin/images", { method: "POST", headers: { cookie, "Content-Type": "image/jpeg" }, body })).json()).url;
  const original = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#17324d" } }).jpeg().toBuffer();
  const url = await put(original);
  for (let i = 0; i < 2; i++) {
    const small = await fetch(`${base}${url}?w=480`);
    assert.equal(small.headers.get("content-type"), "image/webp");
    const { width, height } = await sharp(Buffer.from(await small.arrayBuffer())).metadata();
    assert.deepEqual([width, height], [480, 240]);
  }
  assert.deepEqual(Buffer.from(await (await fetch(`${base}${url}?w=481`)).arrayBuffer()), original);
  const broken = Buffer.from("not a photo");
  assert.deepEqual(Buffer.from(await (await fetch(`${base}${await put(broken)}?w=480`)).arrayBuffer()), broken);
});

test("client emails: private files, history, no doubles, retry after a failure", async () => {
  const sent = [];
  let works = true;
  const s = createApp({ db, adminPassword: PASSWORD, ownerEmail: "owner@example.com", sendMail: async (m) => { sent.push(m); return works; }, now: () => clock }).listen(0);
  await once(s, "listening");
  const root = `http://127.0.0.1:${s.address().port}/api/admin`;
  const signIn = await fetch(`${root}/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
  const mine = { cookie: signIn.headers.get("set-cookie").split(";")[0] };
  const put = (name, body, headers = mine) => fetch(`${root}/files?name=${encodeURIComponent(name)}`, { method: "POST", headers: { ...headers, "Content-Type": "application/octet-stream" }, body });
  const post = (body, headers = mine) => fetch(`${root}/clients/email`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    assert.equal((await put("a.pdf", "x", {})).status, 401);
    assert.equal((await post({}, {})).status, 401);
    assert.equal((await fetch(`${root}/clients`)).status, 401);
    assert.equal((await put("virus.exe", "x")).status, 415);
    const file = (await (await put("../Estimate é.pdf", "PDF bytes")).json()).id;
    const mail = { key: crypto.randomUUID(), to: "Pat@Example.com", name: "Pat", subject: "Your estimate", message: "Hi\n<b>there</b>", files: [file], copy: true };
    for (const bad of [{ to: "nope" }, { to: "a@b.co,c@d.co" }, { subject: "" }, { files: [crypto.randomUUID()] }, { key: "x" }]) assert.equal((await post({ ...mail, ...bad })).status, 400, JSON.stringify(bad));
    assert.equal(sent.length, 0);

    works = false;
    assert.equal((await post(mail)).status, 502);
    works = true;
    assert.equal((await post(mail)).status, 201);
    assert.equal((await post(mail)).status, 409);
    assert.equal(sent.length, 2);
    assert.equal(sent[0].key, sent[1].key);
    assert.deepEqual([sent[1].to, sent[1].replyTo, sent[1].bcc, sent[1].files[0].filename, sent[1].files[0].content.toString()], ["Pat@Example.com", "owner@example.com", "owner@example.com", "Estimate é.pdf", "PDF bytes"]);

    const { people, canSend } = await (await fetch(`${root}/clients`, { headers: mine })).json();
    const pat = people.find((p) => p.email === "Pat@Example.com");
    assert.equal(canSend, true);
    assert.deepEqual([pat.emails.length, pat.emails[0].status, pat.emails[0].files[0].name], [1, "sent", "Estimate é.pdf"]);
    assert.ok(people.some((p) => p.meetings.length), "people who booked are listed");
    assert.equal((await fetch(`${root}/files/${file}`)).status, 401);
    const got = await fetch(`${root}/files/${file}`, { headers: mine });
    assert.match(got.headers.get("content-disposition"), /^attachment/);
    assert.equal(await got.text(), "PDF bytes");
  } finally { s.close(); }

  const calls = [];
  const send = createMailer({ apiKey: "k", from: "Ethan <meetings@x.dev>", fetch: async (_u, o) => { calls.push(JSON.parse(o.body)); return new Response("{}"); } });
  assert.equal(await send({ key: "c", ...sent[1] }), true);
  assert.equal(calls[0].from, "Ethan <ethan@x.dev>");
  assert.deepEqual(calls[0].bcc, ["owner@example.com"]);
  assert.ok(calls[0].html.includes("<br>") && !calls[0].html.includes("<b>there"));
  assert.equal(Buffer.from(calls[0].attachments[0].content, "base64").toString(), "PDF bytes");
});

test("client project pages: private link, updates with files, email, off switch", async () => {
  const sent = [];
  const s = createApp({ db, adminPassword: PASSWORD, ownerEmail: "owner@example.com", siteUrl: "https://example.dev", sendMail: async (m) => { sent.push(m); return true; }, now: () => clock }).listen(0);
  await once(s, "listening");
  const root = `http://127.0.0.1:${s.address().port}/api`;
  const signIn = await fetch(`${root}/admin/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
  const mine = { cookie: signIn.headers.get("set-cookie").split(";")[0] };
  const ask = (method, url, body, headers = mine) => fetch(root + url, { method, headers: { ...headers, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const file = async (name) => (await (await fetch(`${root}/admin/files?name=${name}`, { method: "POST", headers: { ...mine, "Content-Type": "application/octet-stream" }, body: name })).json()).id;
  try {
    for (const [m, u] of [["GET", "/admin/client-projects"], ["POST", "/admin/client-projects"], ["POST", "/admin/client-projects/1/updates"], ["PUT", "/admin/client-projects/1"], ["DELETE", "/admin/client-projects/updates/1"]])
      assert.equal((await ask(m, u, m === "GET" ? undefined : {}, {})).status, 401, u);
    const make = async (title) => (await (await ask("POST", "/admin/client-projects", { title, clientName: "Pat", clientEmail: "pat@example.com", notify: true })).json()).id;
    const a = await make("Office"), b = await make("Other");
    const all = async () => (await (await ask("GET", "/admin/client-projects")).json()).projects;
    const [pa, pb] = [a, b].map((x) => x).map(((list) => (x) => list.find((p) => p.id === x))(await all()));
    assert.equal(sent[0].link.url, `https://example.dev/project/${pa.token}`);

    assert.equal((await ask("POST", `/admin/client-projects/${a}/updates`, { message: "", status: "review" })).status, 400);
    assert.equal((await ask("POST", `/admin/client-projects/${a}/updates`, { message: "x", status: "nope" })).status, 400);
    const pdf = await file("plan.pdf");
    const posted = await ask("POST", `/admin/client-projects/${a}/updates`, { message: "Racks are in", status: "review", files: [pdf], notify: true });
    assert.deepEqual([posted.status, await posted.json()], [201, { emailed: true }]);
    assert.equal(sent.at(-1).to, "pat@example.com");
    assert.equal((await ask("POST", `/admin/client-projects/${b}/updates`, { message: "x", status: "review", files: [pdf] })).status, 400, "a file can't be moved to another project");

    const page = await fetch(`${root}/project/${pa.token}`);
    const seen = await page.json();
    assert.equal(page.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.deepEqual([seen.status, seen.updates[0].message, seen.updates[0].files[0].name], ["review", "Racks are in", "plan.pdf"]);
    assert.ok(!JSON.stringify(seen).includes("pat@example.com"));
    assert.equal(await (await fetch(`${root}/project/${pa.token}/files/${pdf}`)).text(), "plan.pdf");
    assert.equal((await fetch(`${root}/project/${pb.token}/files/${pdf}`)).status, 404, "one client can't open another's files");
    assert.equal((await fetch(`${root}/project/wrong`)).status, 404);

    assert.equal((await ask("PUT", `/admin/client-projects/${a}`, { ...pa, status: "done", active: false })).status, 200);
    assert.equal((await fetch(`${root}/project/${pa.token}`)).status, 404);
    assert.equal((await fetch(`${root}/project/${pa.token}/files/${pdf}`)).status, 404);
    await ask("DELETE", `/admin/client-projects/updates/${seen.updates[0].id}`);
    assert.equal((await fetch(`${root}/admin/files/${pdf}`, { headers: mine })).status, 404, "removing an update removes its files");
  } finally { s.close(); }
});

test("signing: a PDF from an email or a project page, once, with a signed copy", async () => {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create(); doc.addPage(); const pdf = Buffer.from(await doc.save());
  const sent = [];
  const s = createApp({ db, adminPassword: PASSWORD, ownerEmail: "owner@example.com", siteUrl: "https://example.dev", sendMail: async (m) => { sent.push(m); return true; }, now: () => clock }).listen(0);
  await once(s, "listening");
  const root = `http://127.0.0.1:${s.address().port}/api`;
  const signIn = await fetch(`${root}/admin/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
  const mine = { cookie: signIn.headers.get("set-cookie").split(";")[0] };
  const ask = (method, url, body, headers = {}) => fetch(root + url, { method, headers: { ...headers, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const file = async (name, bytes) => (await (await fetch(`${root}/admin/files?name=${encodeURIComponent(name)}`, { method: "POST", headers: { ...mine, "Content-Type": "application/octet-stream" }, body: bytes })).json()).id;
  try {
    const mail = { key: crypto.randomUUID(), to: "kim@example.com", name: "Kim", subject: "Contract", message: "Hi" };
    const broken = await file("broken.pdf", "not a pdf"), word = await file("a.docx", "x"), good = await file("Contract.pdf", pdf), extra = await file("Plan.pdf", pdf);
    for (const id of [broken, word]) assert.equal((await ask("POST", "/admin/clients/email", { ...mail, files: [id], sign: [id] }, mine)).status, 400);
    assert.equal((await ask("POST", "/admin/clients/email", { ...mail, files: [], sign: [good] }, mine)).status, 400);
    assert.equal((await ask("POST", "/admin/clients/email", { ...mail, files: [good, extra], sign: [good] }, mine)).status, 201);
    const token = /https:\/\/example\.dev\/sign\/([\w-]+)$/.exec(sent[0].message)[1];
    const kim = async () => (await (await ask("GET", "/admin/clients", undefined, mine)).json()).people.find((p) => p.email === "kim@example.com").emails[0].files;
    assert.deepEqual((await kim()).map((f) => [f.name, Boolean(f.sign), f.signed]), [["Contract.pdf", true, null], ["Plan.pdf", false, null]]);

    const before = await (await ask("GET", `/sign/${token}`)).json();
    assert.equal(before.signed, null);
    assert.ok(!JSON.stringify(before).includes("kim@example.com"));
    const seen = await ask("GET", `/sign/${token}/document`);
    assert.match(seen.headers.get("content-disposition"), /^inline/);
    assert.deepEqual(Buffer.from(await seen.arrayBuffer()), pdf);
    assert.equal((await ask("GET", `/sign/${token}/signed`)).status, 404);
    assert.equal((await ask("GET", "/sign/wrong")).status, 404);

    const yes = { name: "Кім Łee", email: "kim@work.example", agree: true, strokes: [[[10, 10], [300, 150]], [[5, 5]]] };
    for (const bad of [{ agree: false }, { name: "" }, { name: "金" }, { email: "x" }, { strokes: [[[999, 1]]] }, { strokes: "x" }]) assert.equal((await ask("POST", `/sign/${token}`, { ...yes, ...bad })).status, 400, JSON.stringify(bad));
    const both = await Promise.all([1, 2].map(() => ask("POST", `/sign/${token}`, yes)));
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409], "only one signature counts");
    const copy = Buffer.from(await (await ask("GET", `/sign/${token}/signed`)).arrayBuffer());
    assert.equal((await PDFDocument.load(copy)).getPageCount(), 2);
    assert.deepEqual(sent.slice(1).map((m) => m.to).sort(), ["kim@example.com", "kim@work.example", "owner@example.com"]);
    assert.deepEqual(sent[1].files[0].content, copy);
    assert.equal((await kim())[0].signed.name, "Кім Łee");
    assert.equal((await ask("GET", `/admin/files/${good}/signed`)).status, 401);
    assert.equal((await ask("GET", `/admin/files/${good}/signed`, undefined, mine)).status, 200);
    assert.equal((await ask("DELETE", `/admin/files/${good}/sign`, undefined, mine)).status, 409);

    const { id } = await (await ask("POST", "/admin/client-projects", { title: "Site", clientName: "Kim" }, mine)).json();
    const [a, b] = [await file("A.pdf", pdf), await file("B.pdf", pdf)];
    assert.equal((await ask("POST", `/admin/client-projects/${id}/updates`, { message: "Sign", status: "planning", files: [a, b], sign: [a, b] }, mine)).status, 201);
    const project = async () => (await (await ask("GET", "/admin/client-projects", undefined, mine)).json()).projects.find((p) => p.id === id);
    const p = await project(), [fa, fb] = p.updates[0].files;
    assert.equal((await ask("DELETE", `/admin/files/${b}/sign`, undefined, mine)).status, 200);
    assert.equal((await ask("GET", `/sign/${fb.sign}`)).status, 404, "a cancelled request stops working");
    assert.equal((await ask("POST", `/sign/${fa.sign}`, { ...yes, strokes: [] })).status, 201);
    assert.equal((await (await ask("GET", `/project/${p.token}`)).json()).updates[0].files[0].signed.name, "Кім Łee");
    assert.equal((await ask("DELETE", `/admin/client-projects/updates/${p.updates[0].id}`, undefined, mine)).status, 409, "signed documents are kept");
    await ask("PUT", `/admin/client-projects/${id}`, { ...p, active: false }, mine);
    assert.equal((await ask("GET", `/sign/${fa.sign}`)).status, 404, "turning the page off closes its signing links");
  } finally { s.close(); }
});
