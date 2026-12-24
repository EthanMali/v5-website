// Admin only: the people Ethan has met, emails to them, and the files that went along.
import crypto from "node:crypto";
import path from "node:path";
import express from "express";
import { askToSign, FILE_COLUMNS, fileInfo } from "./sign.js";

const MB = 1024 * 1024;
export const MAX_FILES = 10;
export const MAX_TOTAL = 15 * MB; // most inboxes refuse about 25 MB, and email adds a third
const TYPES = {
  ".pdf": "application/pdf", ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".csv": "text/csv", ".txt": "text/plain", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".heic": "image/heic",
};
export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function clientRoutes(admin, { db, sendMail, ownerEmail, siteUrl, now, Problem, text, email }) {
  admin.get("/clients", async (_req, res) => {
    const [meetings, links, emails, files, projects] = await Promise.all([
      db.query(`select b.guest_name, b.guest_email, b.guest_phone, b.start_at, b.cancelled_by, l.title
        from bookings b join schedule_links l on l.id = b.link_id order by b.start_at desc`),
      db.query("select guest_name, guest_email from schedule_links where guest_email <> '' order by created_at desc"),
      db.query("select id, to_name, to_email, subject, message, status, created_at from client_emails order by created_at desc, id desc"),
      db.query(`select ${FILE_COLUMNS}, f.email_id from client_files f where f.email_id is not null order by f.created_at, f.name`),
      db.query("select client_name, client_email from client_projects where client_email <> '' order by created_at desc"),
    ]);
    const people = new Map();
    const person = (address, name) => {
      const key = address.toLowerCase();
      if (!people.has(key)) people.set(key, { email: address, name, phone: "", meetings: [], emails: [] });
      return people.get(key);
    };
    for (const m of meetings) {
      const p = person(m.guest_email, m.guest_name);
      p.phone ||= m.guest_phone;
      p.meetings.push({ title: m.title, start: m.start_at, cancelled: Boolean(m.cancelled_by) });
    }
    for (const l of links) person(l.guest_email, l.guest_name);
    for (const c of projects) person(c.client_email, c.client_name);
    for (const e of emails) {
      const p = person(e.to_email, e.to_name);
      p.emails.push({ id: e.id, subject: e.subject, message: e.message, status: e.status, at: e.created_at,
        files: files.filter((f) => String(f.email_id) === String(e.id)).map(fileInfo) });
    }
    const latest = (p) => Math.max(0, ...p.meetings.map((m) => +new Date(m.start)), ...p.emails.map((e) => +new Date(e.at)));
    res.json({ canSend: Boolean(sendMail), people: [...people.values()].sort((a, b) => latest(b) - latest(a)) });
  });

  admin.post("/files", express.raw({ type: () => true, limit: MAX_TOTAL }), async (req, res) => {
    const name = path.basename(String(req.query.name ?? "").replace(/\\/g, "/")).replace(/[\p{Cc}"<>]/gu, "").trim();
    const type = TYPES[path.extname(name).toLowerCase()];
    if (!type || name.length > 150) throw new Problem(415, "Attach a PDF, Word, Excel, PowerPoint, CSV, text or photo file, with a name under 150 characters.");
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new Problem(400, `${name} is empty.`);
    // Files that were uploaded but never sent
    await db.query("delete from client_files where email_id is null and update_id is null and signed_at is null and created_at < now() - interval '1 day'");
    const id = crypto.randomUUID();
    await db.query("insert into client_files (id, name, type, size, bytes) values ($1,$2,$3,$4,$5)", [id, name, type, req.body.length, req.body]);
    res.status(201).json({ id });
  });
  admin.get("/files/:id", async (req, res) => {
    const [file] = UUID.test(req.params.id) ? await db.query("select name, type, bytes from client_files where id = $1", [req.params.id]) : [];
    if (!file) throw new Problem(404, "Not found.");
    res.attachment(file.name).set("Content-Type", file.type).end(Buffer.from(file.bytes));
  });

  admin.post("/clients/email", async (req, res) => {
    const b = req.body;
    if (!sendMail) throw new Problem(503, "Email is off. Set RESEND_API_KEY on the Railway service first.");
    if (!UUID.test(b?.key ?? "")) throw new Problem(400, "Reload the page and try again.");
    const name = text(b, "name", { label: "Name", max: 120 });
    const to = email(b, "to", true);
    if (/[,;<>"]/.test(to)) throw new Problem(400, "Send to one email address at a time.");
    const subject = text(b, "subject", { label: "Subject", max: 200, required: true });
    const message = text(b, "message", { label: "Message", max: 20000, required: true });
    const ids = Array.isArray(b.files) ? [...new Set(b.files)] : [];
    if (ids.length > MAX_FILES || ids.some((x) => !UUID.test(x))) throw new Problem(400, `Attach up to ${MAX_FILES} files.`);

    // The key belongs to one message on screen, so a double click or a retry can't make a second email.
    const { saved, asked } = await db.tx(async (q) => {
      const [row] = await q(`insert into client_emails (key, to_name, to_email, subject, message, created_at) values ($1,$2,$3,$4,$5,$6)
        on conflict (key) do update set to_name=$2, to_email=$3, subject=$4, message=$5, created_at=$6, status='sending' where client_emails.status = 'failed'
        returning id`, [b.key, name, to, subject, message, now()]);
      if (!row) throw new Problem(409, "This email was already sent. Check the history below.");
      await q("update client_files set email_id = null where email_id = $1", [row.id]);
      if (ids.length) await q("update client_files set email_id = $1 where id = any($2::text[]) and email_id is null and update_id is null", [row.id, ids]);
      const [{ count, total }] = await q("select count(*)::int as count, coalesce(sum(size), 0)::int as total from client_files where email_id = $1", [row.id]);
      if (count !== ids.length) throw new Problem(400, "An attachment is missing. Remove it, add it again, then send.");
      if (total > MAX_TOTAL) throw new Problem(413, "Attachments can be 15 MB in total.");
      return { saved: row, asked: await askToSign(q, ids, b.sign, Problem) };
    });
    const files = await db.query("select name, type, bytes from client_files where email_id = $1 order by created_at, name", [saved.id]);
    const toSign = asked.map((f) => `\n\nReview and sign ${f.name}:\n${siteUrl}/sign/${f.token}`).join("");
    // Same content, same key: if the last try did get through, Resend won't send it again.
    const print = crypto.createHash("sha256").update(JSON.stringify([b.key, to, subject, message, ids, Boolean(b.copy), ...(toSign ? [toSign] : [])])).digest("hex");
    const ok = await sendMail({
      key: `client-${print}`, to, replyTo: ownerEmail, bcc: b.copy ? ownerEmail : undefined, sender: "ethan", subject, message: message + toSign,
      files: files.map((f) => ({ filename: f.name, content: Buffer.from(f.bytes), type: f.type })),
    }).catch((e) => { console.error("Client email failed:", e.message); return false; });
    await db.query("update client_emails set status = $2 where id = $1", [saved.id, ok ? "sent" : "failed"]);
    if (!ok) throw new Problem(502, "The email didn't go out. Nothing was lost, so check the address and press Send again.");
    res.status(201).json({ ok: true });
  });
}
