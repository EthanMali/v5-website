// Signing a PDF online. The original is never changed: a copy gets a signature page at the end.
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import fontkit from "@pdf-lib/fontkit";
import { LineCapStyle, PDFDocument, rgb } from "pdf-lib";

const { resolve } = createRequire(import.meta.url);
const font = (name) => readFileSync(resolve(`dejavu-fonts-ttf/ttf/${name}.ttf`));
const PLAIN = font("DejaVuSans"), SLANTED = font("DejaVuSans-Oblique");
const glyphs = fontkit.create(PLAIN);
const canPrint = (s) => [...s].every((c) => glyphs.hasGlyphForCodePoint(c.codePointAt(0)));
const printable = (s) => [...s].map((c) => (canPrint(c) ? c : "?")).join("");
export const CONSENT = "I have read this document. I agree to sign it electronically, and my electronic signature counts the same as one on paper.";
const PAD = { width: 600, height: 200 };

// What pages and admin need to know about a file, without its contents.
export const FILE_COLUMNS = "f.id, f.name, f.type, f.size, f.sign_token, f.signer_name, f.signed_at";
export const fileInfo = (f) => ({ id: f.id, name: f.name, type: f.type, size: f.size, sign: f.sign_token, signed: f.signed_at ? { name: f.signer_name, at: f.signed_at } : null });

// Marks which of a message's files need a signature. Returns those files with their links' tokens.
export async function askToSign(q, ids, wanted, Problem) {
  const sign = Array.isArray(wanted) ? [...new Set(wanted)] : [];
  if (sign.some((id) => !ids.includes(id))) throw new Problem(400, "A file to sign is missing. Remove it, add it again, then send.");
  await q("update client_files set sign_token = null where id = any($1::text[]) and not (id = any($2::text[])) and signed_at is null", [ids, sign]);
  const asked = [];
  for (const id of sign) {
    const [file] = await q("select name, type, bytes from client_files where id = $1", [id]);
    if (file.type !== "application/pdf") throw new Problem(400, `${file.name} isn't a PDF. Only PDFs can be signed, so save it as a PDF first.`);
    await PDFDocument.load(Buffer.from(file.bytes), { updateMetadata: false }).catch(() => {
      throw new Problem(400, `${file.name} can't be signed. It may be locked with a password or damaged. Export it again as a normal PDF.`);
    });
    const [row] = await q("update client_files set sign_token = coalesce(sign_token, $2) where id = $1 returning sign_token", [id, crypto.randomBytes(18).toString("base64url")]);
    asked.push({ name: file.name, token: row.sign_token });
  }
  return asked;
}

function cleanStrokes(given, Problem) {
  if (given === undefined || given === null) return [];
  const bad = () => { throw new Problem(400, "That drawing didn't come through. Clear it and draw it again."); };
  if (!Array.isArray(given) || given.length > 200) bad();
  let points = 0;
  for (const stroke of given) {
    if (!Array.isArray(stroke) || !stroke.length || (points += stroke.length) > 5000) bad();
    for (const p of stroke) if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || p[0] < 0 || p[0] > PAD.width || p[1] < 0 || p[1] > PAD.height) bad();
  }
  return given;
}

async function signedCopy({ bytes, fileName, name, email, at, ip, strokes }) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  pdf.registerFontkit(fontkit);
  const plain = await pdf.embedFont(PLAIN, { subset: true }), slanted = await pdf.embedFont(SLANTED, { subset: true });
  const page = pdf.addPage([612, 792]), ink = rgb(0.09, 0.2, 0.3), soft = rgb(0.28, 0.38, 0.48);
  let y = 720;
  const write = (words, { size = 11, color = ink, face = plain, x = 60, width = 492 } = {}) => {
    let line = "";
    const flush = () => { page.drawText(line.trimEnd(), { x, y, size, color, font: face }); y -= size * 1.5; line = ""; };
    for (const word of printable(words).split(/(?<=\s)/)) {
      if (line && face.widthOfTextAtSize((line + word).trimEnd(), size) > width) flush();
      for (const c of word) { if (face.widthOfTextAtSize(line + c, size) > width) flush(); line += c; }
    }
    flush();
  };
  write("Signature page", { size: 22 });
  y -= 8;
  write(`This page was added when the document was signed. Pages before it: ${pdf.getPageCount() - 1}.`, { color: soft });
  y -= 24;
  if (strokes.length) {
    const scale = 0.5;
    page.drawSvgPath(strokes.map((s) => `M ${s[0].join(" ")} ${(s.length > 1 ? s.slice(1) : s).map((p) => `L ${p.join(" ")}`).join(" ")}`).join(" "),
      { x: 60, y, scale, borderColor: ink, borderWidth: 4, borderLineCap: LineCapStyle.Round });
    y -= PAD.height * scale + 6;
  } else { y -= 20; write(name, { size: 26, face: slanted }); }
  page.drawLine({ start: { x: 60, y }, end: { x: 360, y }, thickness: 1, color: ink });
  y -= 30;
  const row = (label, value) => { const top = y; write(label, { color: soft, width: 100 }); const after = y; y = top; write(value, { x: 170, width: 382 }); y = Math.min(y, after) - 8; };
  row("Signed by", name);
  row("Email", email);
  row("Date", `${at.toISOString().slice(0, 19).replace("T", " ")} UTC`);
  row("Document", fileName);
  row("Agreed to", CONSENT);
  row("IP address", ip);
  row("Fingerprint", `SHA-256 of the original file: ${crypto.createHash("sha256").update(bytes).digest("hex")}`);
  return Buffer.from(await pdf.save());
}

export function signRoutes(app, admin, { db, sendMail, ownerEmail, now, Problem, text, email, limiter }) {
  const signedName = (name) => name.replace(/\.pdf$/i, " (signed).pdf");
  async function open(token, columns = "") {
    const [f] = await db.query(`select ${FILE_COLUMNS}, coalesce(p.client_email, e.to_email, '') as known, coalesce(p.title, e.subject) as about ${columns}
      from client_files f left join project_updates u on u.id = f.update_id left join client_projects p on p.id = u.project_id left join client_emails e on e.id = f.email_id
      where f.sign_token = $1 and (e.id is not null or p.active)`, [token]);
    if (!f) throw new Problem(404, "This signing link isn't active. Ask Ethan for a new one.");
    return f;
  }
  app.get("/api/sign/:token", async (req, res) => {
    const f = await open(req.params.token);
    res.json({ name: f.name, size: f.size, about: f.about, consent: CONSENT, emails: Boolean(sendMail), signed: fileInfo(f).signed });
  });
  app.get("/api/sign/:token/document", async (req, res) => {
    const f = await open(req.params.token, ", f.bytes");
    // Browsers' own PDF viewers need a looser policy than the site's pages.
    res.set("Content-Security-Policy", "frame-ancestors 'none'").attachment(f.name);
    res.set({ "Content-Type": "application/pdf", "Content-Disposition": res.get("Content-Disposition").replace(/^attachment/, "inline") }).end(Buffer.from(f.bytes));
  });
  app.get("/api/sign/:token/signed", async (req, res) => {
    const f = await open(req.params.token, ", f.signed_bytes");
    if (!f.signed_at) throw new Problem(404, "This document hasn't been signed yet.");
    res.attachment(signedName(f.name)).set("Content-Type", "application/pdf").end(Buffer.from(f.signed_bytes));
  });
  app.post("/api/sign/:token", limiter(20, 15), async (req, res) => {
    const b = req.body;
    const f = await open(req.params.token, ", f.bytes");
    if (f.signed_at) throw new Problem(409, "This document is already signed. Reload the page to see it.");
    const name = text(b, "name", { label: "Full name", max: 120, required: true }), from = email(b, "email", true);
    if (!canPrint(name)) throw new Problem(400, "Type your name in English letters, then draw your signature any way you like.");
    if (b.agree !== true) throw new Problem(400, "Tick the box to agree before signing.");
    const strokes = cleanStrokes(b.strokes, Problem), at = now(), ip = req.ip ?? "";
    const signed = await signedCopy({ bytes: Buffer.from(f.bytes), fileName: f.name, name, email: from, at, ip, strokes });
    // Only the first signature counts, and only if the request wasn't cancelled meanwhile.
    const done = await db.query(`update client_files set signer_name=$3, signer_email=$4, signer_ip=$5, signed_at=$6, signed_bytes=$7
      where id = $1 and sign_token = $2 and signed_at is null returning id`, [f.id, req.params.token, name, from, ip, at, signed]);
    if (!done.length) throw new Problem(409, "This document was just signed or cancelled. Reload the page to see it.");
    res.status(201).json({ ok: true });

    if (!sendMail) return;
    const copy = { subject: `Signed: ${f.name}`, sender: "ethan", files: [{ filename: signedName(f.name), content: signed, type: "application/pdf" }] };
    const clients = new Map([f.known, from].filter(Boolean).map((a) => [a.toLowerCase(), a]));
    const letters = [
      { key: `signed-${f.id}-owner`, to: ownerEmail, replyTo: from, message: `${name} (${from}) signed ${f.name}.\n\nThe signed copy is attached. You can also find it in admin.` },
      ...[...clients.values()].map((to, i) => ({ key: `signed-${f.id}-client-${i}`, to, replyTo: ownerEmail, message: `${name} signed ${f.name}. The signed copy is attached for your records.\n\nIf this wasn't you, reply to this email.\n\nThanks,\nEthan Malimon` })),
    ];
    await Promise.all(letters.map((l) => sendMail({ ...copy, ...l }).catch((e) => console.error("Signed copy email failed:", e.message))));
  });

  admin.get("/files/:id/signed", async (req, res) => {
    const [f] = await db.query("select name, signed_bytes from client_files where id = $1 and signed_at is not null", [req.params.id]);
    if (!f) throw new Problem(404, "Not found.");
    res.attachment(signedName(f.name)).set("Content-Type", "application/pdf").end(Buffer.from(f.signed_bytes));
  });
  admin.delete("/files/:id/sign", async (req, res) => {
    const rows = await db.query("update client_files set sign_token = null where id = $1 and signed_at is null returning id", [req.params.id]);
    if (!rows.length) throw new Problem(409, "This document is already signed, so the request can't be cancelled.");
    res.json({ ok: true });
  });
}
