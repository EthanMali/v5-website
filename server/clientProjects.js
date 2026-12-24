// A private page per client project. Whoever has the link can read it; only admin can change it.
import crypto from "node:crypto";
import { MAX_FILES, MAX_TOTAL, UUID } from "./clients.js";
import { askToSign, FILE_COLUMNS, fileInfo } from "./sign.js";

const STATUS = { planning: "Planning", in_progress: "In progress", review: "Ready for review", done: "Done" };

export function projectRoutes(app, admin, { db, sendMail, ownerEmail, siteUrl, now, Problem, text, email, id }) {
  const pageUrl = (p) => `${siteUrl}/project/${p.token}`;
  const statusOf = (b) => { if (!Object.hasOwn(STATUS, b?.status)) throw new Problem(400, "Choose a status."); return b.status; };
  const write = async (mail) => Boolean(sendMail) && sendMail({ replyTo: ownerEmail, sender: "ethan", ...mail }).catch((e) => { console.error("Project email failed:", e.message); return false; });

  async function updatesFor(ids) {
    if (!ids.length) return [];
    const [updates, files] = await Promise.all([
      db.query("select id, project_id, message, created_at from project_updates where project_id = any($1::bigint[]) order by created_at desc, id desc", [ids]),
      db.query(`select ${FILE_COLUMNS}, f.update_id from client_files f join project_updates u on u.id = f.update_id where u.project_id = any($1::bigint[]) order by f.created_at, f.name`, [ids]),
    ]);
    return updates.map((u) => ({ id: u.id, projectId: u.project_id, message: u.message, at: u.created_at,
      files: files.filter((f) => String(f.update_id) === String(u.id)).map(fileInfo) }));
  }

  /* ---------- admin ---------- */
  admin.get("/client-projects", async (_req, res) => {
    const projects = await db.query("select * from client_projects order by active desc, created_at desc, id desc");
    const updates = await updatesFor(projects.map((p) => p.id));
    res.json({ canSend: Boolean(sendMail), projects: projects.map((p) => ({ id: p.id, token: p.token, title: p.title, clientName: p.client_name, clientEmail: p.client_email,
      summary: p.summary, status: p.status, active: p.active, updates: updates.filter((u) => String(u.projectId) === String(p.id)) })) });
  });
  admin.post("/client-projects", async (req, res) => {
    const b = req.body;
    const [p] = await db.query(
      "insert into client_projects (token, title, client_name, client_email, summary, created_at) values ($1,$2,$3,$4,$5,$6) returning *",
      [crypto.randomBytes(18).toString("base64url"), text(b, "title", { label: "Project name", max: 120, required: true }), text(b, "clientName", { label: "Client name", max: 120, required: true }),
        email(b, "clientEmail", Boolean(b?.notify)), text(b, "summary", { label: "Summary", max: 3000 }), now()]);
    const emailed = b.notify ? await write({
      key: `project-${p.token}-new`, to: p.client_email, subject: `Your project page: ${p.title}`, heading: "Your project page is ready",
      rows: [["Project", p.title], ["What it's for", "Updates and documents, all in one place. Visit any time."], ["Keep it private", "Anyone with this link can open the page."]],
      link: { label: "Open project page", url: pageUrl(p) },
    }) : null;
    res.status(201).json({ id: p.id, emailed });
  });
  admin.put("/client-projects/:id", async (req, res) => {
    const b = req.body;
    const rows = await db.query("update client_projects set title=$2, client_name=$3, client_email=$4, summary=$5, status=$6, active=$7 where id = $1 returning id",
      [id(req), text(b, "title", { label: "Project name", max: 120, required: true }), text(b, "clientName", { label: "Client name", max: 120, required: true }),
        email(b, "clientEmail"), text(b, "summary", { label: "Summary", max: 3000 }), statusOf(b), b.active !== false]);
    if (!rows.length) throw new Problem(404, "That project no longer exists.");
    res.json({ ok: true });
  });
  admin.post("/client-projects/:id/updates", async (req, res) => {
    const b = req.body;
    const project = id(req), status = statusOf(b);
    const message = text(b, "message", { label: "Update", max: 20000 });
    const ids = Array.isArray(b.files) ? [...new Set(b.files)] : [];
    if (!message && !ids.length) throw new Problem(400, "Write an update or add a file.");
    if (ids.length > MAX_FILES || ids.some((x) => !UUID.test(x))) throw new Problem(400, `Add up to ${MAX_FILES} files at a time.`);
    const { p, u, files, asked } = await db.tx(async (q) => {
      const [p] = await q("update client_projects set status = $2 where id = $1 returning *", [project, status]);
      if (!p) throw new Problem(404, "That project no longer exists.");
      if (b.notify && !p.active) throw new Problem(400, "This page is turned off, so the link in the email wouldn't open. Turn it on first.");
      if (b.notify && !p.client_email) throw new Problem(400, "Add the client's email to this project first, or untick the email box.");
      const [u] = await q("insert into project_updates (project_id, message, created_at) values ($1,$2,$3) returning id", [project, message, now()]);
      const files = ids.length ? await q("update client_files set update_id = $1 where id = any($2::text[]) and email_id is null and update_id is null returning name, size", [u.id, ids]) : [];
      if (files.length !== ids.length) throw new Problem(400, "A file is missing. Remove it, add it again, then post.");
      if (files.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL) throw new Problem(413, "Files can be 15 MB in total for each update.");
      return { p, u, files, asked: await askToSign(q, ids, b.sign, Problem) };
    });
    const emailed = b.notify ? await write({
      key: `project-update-${p.token}-${u.id}`, to: p.client_email, subject: `Update on ${p.title}`, heading: `Update on ${p.title}`,
      rows: [["Status", STATUS[p.status]], ["Update", message], ["New files", files.map((f) => f.name).join("\n")], ["Needs your signature", asked.map((f) => f.name).join("\n")]],
      link: { label: "Open project page", url: pageUrl(p) },
    }) : null;
    res.status(201).json({ emailed });
  });
  admin.delete("/client-projects/updates/:id", async (req, res) => {
    // Its files go with it, so an update holding a signed document has to stay.
    await db.tx(async (q) => {
      const files = await q("select signed_at from client_files where update_id = $1 for update", [id(req)]);
      if (files.some((f) => f.signed_at)) throw new Problem(409, "This update has a signed document, so it can't be removed. You can turn the page off instead.");
      await q("delete from project_updates where id = $1", [id(req)]);
    });
    res.json({ ok: true });
  });

  /* ---------- the client's side ---------- */
  async function open(token) {
    const [p] = await db.query("select * from client_projects where token = $1 and active", [token]);
    if (!p) throw new Problem(404, "This project page isn't active. Ask Ethan for a new link.");
    return p;
  }
  app.get("/api/project/:token", async (req, res) => {
    const p = await open(req.params.token);
    const updates = await updatesFor([p.id]);
    res.json({ title: p.title, clientName: p.client_name, summary: p.summary, status: p.status, updates: updates.map(({ projectId, ...u }) => u) });
  });
  app.get("/api/project/:token/files/:file", async (req, res) => {
    const p = await open(req.params.token);
    const [file] = UUID.test(req.params.file) ? await db.query(
      "select f.name, f.type, f.bytes from client_files f join project_updates u on u.id = f.update_id where f.id = $1 and u.project_id = $2", [req.params.file, p.id]) : [];
    if (!file) throw new Problem(404, "That file isn't here any more.");
    res.attachment(file.name).set("Content-Type", file.type).end(Buffer.from(file.bytes));
  });
}
