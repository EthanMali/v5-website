import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AdminClients } from "./AdminClients.jsx";
import { AdminProjects } from "./AdminProjects.jsx";
import { AdminSchedule } from "./AdminSchedule.jsx";
import { api, useApi } from "./lib.js";

const TABS = [["schedule", "Scheduling"], ["clients", "Clients"], ["work", "Client projects"], ["project", "Portfolio projects"], ["experience", "Experience"], ["hands", "Hands-on work"], ["gallery", "Gallery"]];

export default function Admin() {
  const { data, error, reload } = useApi("/admin/me");
  const [tab, setTab] = useState("schedule");
  const [writeTo, setWriteTo] = useState(null);
  if (!data) return <p className="loading">{error ? error.message : "Loading…"}</p>;
  if (!data.signedIn) return <Login ready={data.ready} onDone={reload} />;
  return (
    <div className="admin">
      <aside>
        <Link className="brand" to="/"><span>EM</span><strong>Admin</strong></Link>
        <nav aria-label="Admin">
          {TABS.map(([id, label]) => <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => { setWriteTo(null); setTab(id); }}>{label}</button>)}
        </nav>
        <div className="foot"><Link to="/">View portfolio</Link><button onClick={() => api("POST", "/admin/logout", {}).then(reload)}>Sign out</button></div>
      </aside>
      <main>
        {tab === "schedule" && <AdminSchedule onEmail={(person) => { setWriteTo(person); setTab("clients"); scrollTo(0, 0); }} />}
        {tab === "clients" && <AdminClients writeTo={writeTo} onProject={(person) => { setWriteTo(person); setTab("work"); scrollTo(0, 0); }} />}
        {tab === "work" && <AdminProjects startFor={writeTo} />}
        {tab === "project" && <ProjectForm />}
        {tab === "experience" && <ExperienceForm />}
        {tab === "hands" && <HandsOnAdmin />}
        {tab === "gallery" && <GalleryAdmin />}
      </main>
    </div>
  );
}

function Login({ ready, onDone }) {
  const { status, busy, run } = useSave();
  return (
    <main className="login">
      <form className="form" onSubmit={run(async (f) => { await api("POST", "/admin/login", { password: f.get("password") }); await onDone(); }, "")}>
        <h1>Admin</h1>
        {ready ? <>
          <input type="text" name="username" autoComplete="username" defaultValue="admin" hidden readOnly />
          <label>Password<input name="password" type="password" autoComplete="current-password" required autoFocus /></label>
          <button className="btn solid" disabled={busy}>Sign in</button>
        </> : <p>Admin is locked. Set ADMIN_PASSWORD (12 characters or more) on the Railway service, then reload.</p>}
        <Status {...status} />
        <Link to="/">Back to portfolio</Link>
      </form>
    </main>
  );
}

export const Status = ({ kind, text }) => (text ? <p className={`status ${kind}`} role={kind === "error" ? "alert" : "status"}>{text}</p> : null);

/** Wraps a form submit: shows progress, the error if it fails, or the success line. */
export function useSave() {
  const [status, setStatus] = useState({});
  const [busy, setBusy] = useState(false);
  const run = (work, done) => async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true); setStatus({});
    try {
      const message = await work(new FormData(form), form);
      setStatus({ kind: "ok", text: message ?? done });
    } catch (err) {
      setStatus({ kind: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };
  return { status, setStatus, busy, run };
}

async function upload(file) {
  if (!file?.size) return null;
  return (await api("POST", "/admin/images", await cleanPhoto(file))).url;
}
const fields = (f, ...names) => Object.fromEntries(names.map((n) => [n, String(f.get(n) ?? "")]));
const Photo = ({ name, children }) => <label>{children}<input name={name} type="file" accept="image/jpeg,image/png,image/webp,image/gif" /></label>;

function ProjectForm() {
  const { status, busy, run } = useSave();
  const save = run(async (f, form) => {
    await api("POST", "/admin/projects", { ...fields(f, "title", "category", "summary", "details"), beforeImage: await upload(f.get("before")), afterImage: await upload(f.get("after")) });
    form.reset();
  }, "Project published to the portfolio.");
  return (
    <form className="form" onSubmit={save}>
      <h1>Add a field project</h1>
      <div className="row">
        <label>Project title<input name="title" required placeholder="Network rack cleanup" /></label>
        <label>Category<input name="category" required placeholder="Infrastructure" /></label>
      </div>
      <label>Short summary<textarea name="summary" rows="3" required placeholder="What was the problem and what did you improve?" /></label>
      <label>Technical details<textarea name="details" rows="5" placeholder="Equipment, process, configuration, testing, and result" /></label>
      <div className="row"><Photo name="before">Before image</Photo><Photo name="after">After image</Photo></div>
      <p className="hint">JPG, PNG, WebP or GIF. Photos are resized and their location data is removed. With both images, visitors get a before and after slider.</p>
      <button className="btn solid" disabled={busy}>{busy ? "Saving…" : "Publish project"}</button>
      <Status {...status} />
    </form>
  );
}

function ExperienceForm() {
  const { status, busy, run } = useSave();
  const save = run(async (f, form) => {
    await api("POST", "/admin/experiences", fields(f, "role", "company", "location", "startDate", "endDate", "summary", "skills"));
    form.reset();
  }, "Experience published to the portfolio.");
  return (
    <form className="form" onSubmit={save}>
      <h1>Add experience</h1>
      <div className="row">
        <label>Role<input name="role" required placeholder="Network Technician" /></label>
        <label>Company<input name="company" required placeholder="Organization" /></label>
      </div>
      <div className="row">
        <label>Start date<input name="startDate" required placeholder="Aug 2026" /></label>
        <label>End date<input name="endDate" required placeholder="Present" /></label>
      </div>
      <label>Location<input name="location" placeholder="Gresham, OR" /></label>
      <label>Summary<textarea name="summary" rows="4" required placeholder="Describe the work, responsibility, and impact." /></label>
      <label>Skills, separated by commas<input name="skills" placeholder="Switching, Wi-Fi, troubleshooting" /></label>
      <button className="btn solid" disabled={busy}>{busy ? "Saving…" : "Publish experience"}</button>
      <Status {...status} />
    </form>
  );
}

function HandsOnAdmin() {
  const { data, error, reload } = useApi("/admin/hands-on");
  const { status, setStatus, busy, run } = useSave();
  const [editing, setEditing] = useState(null);
  const [version, setVersion] = useState(0);
  useEffect(() => { if (editing) window.scrollTo({ top: 0 }); }, [editing]);
  const save = run(async (f) => {
    const body = { ...fields(f, "title", "category", "workDate", "location", "summary", "details", "tools"), sortOrder: Number(f.get("sortOrder") || 0),
      published: f.get("published") === "on", image: (await upload(f.get("photo"))) ?? editing?.image ?? null };
    await (editing ? api("PUT", `/admin/hands-on/${editing.id}`, body) : api("POST", "/admin/hands-on", body));
    setEditing(null); setVersion((v) => v + 1);
    await reload();
    return editing ? "Hands-on entry updated." : body.published ? "Hands-on entry published." : "Draft saved.";
  });
  async function remove(entry) {
    if (!confirm(`Remove “${entry.title}” and its photo? This can't be undone.`)) return;
    try {
      await api("DELETE", `/admin/hands-on/${entry.id}`);
      if (editing?.id === entry.id) setEditing(null);
      await reload();
      setStatus({ kind: "ok", text: "Hands-on entry removed." });
    } catch (e) { setStatus({ kind: "error", text: e.message }); }
  }
  const v = editing ?? {};
  return (
    <>
      <form className="form" key={editing?.id ?? `new-${version}`} onSubmit={save}>
        <h1>{editing ? "Edit hands-on work" : "Add hands-on work"}</h1>
        <div className="row">
          <label>Title<input name="title" required defaultValue={v.title} placeholder="Re-terminated network drops" /></label>
          <label>Category<input name="category" required defaultValue={v.category} placeholder="Cabling" /></label>
        </div>
        <div className="row">
          <label>Date or period<input name="workDate" required defaultValue={v.workDate} placeholder="Summer 2026" /></label>
          <label>Location<input name="location" defaultValue={v.location} placeholder="Gresham, OR" /></label>
        </div>
        <label>Short summary<textarea name="summary" rows="3" required defaultValue={v.summary} placeholder="Explain the hands-on job and the result." /></label>
        <label>What you did<textarea name="details" rows="4" defaultValue={v.details} placeholder="Steps, troubleshooting, installation details, testing, and what you learned." /></label>
        <div className="row">
          <label>Tools and skills, separated by commas<input name="tools" defaultValue={v.tools} placeholder="Cable tester, punch-down tool" /></label>
          <label>Display priority (higher shows first)<input name="sortOrder" type="number" defaultValue={v.sortOrder ?? 0} /></label>
        </div>
        <Photo name="photo">{v.image ? "Replace field photo" : "Field photo (optional)"}</Photo>
        <label className="check"><input name="published" type="checkbox" defaultChecked={v.published ?? true} /> Publish on the hands-on page</label>
        <div className="actions">
          <button className="btn solid" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Save entry"}</button>
          {editing && <button type="button" className="btn" onClick={() => setEditing(null)}>Cancel edit</button>}
        </div>
        <Status {...status} />
      </form>
      <section className="manage">
        <h2>Hands-on archive</h2>
        {error && <Status kind="error" text={error.message} />}
        {data?.length === 0 && <p>No hands-on work yet. Add the first entry above.</p>}
        {data?.map((e) => (
          <article key={e.id}>
            <div><h3>{e.title}</h3><p>{e.published ? "Published" : "Draft"}, {e.category}, {e.workDate}</p></div>
            <div className="actions"><button className="btn" onClick={() => { setStatus({}); setEditing(e); }}>Edit</button><button className="btn danger" onClick={() => remove(e)}>Remove</button></div>
          </article>
        ))}
      </section>
    </>
  );
}

/** Redraws a photo at screen size. This also drops hidden details such as where it was taken. */
export async function cleanPhoto(file) {
  if (file.type === "image/gif") return file;
  const picture = await createImageBitmap(file).catch(() => { throw new Error(`${file.name} couldn't be opened as a photo. Try a JPG or PNG.`); });
  const scale = Math.min(1, 1800 / Math.max(picture.width, picture.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.86));
  if (!blob) throw new Error(`${file.name} couldn't be prepared. Try a smaller photo.`);
  return blob;
}

function GalleryAdmin() {
  const { data, error, reload } = useApi("/gallery");
  const { status, setStatus, busy, run } = useSave();
  const save = run(async (f, form) => {
    const files = f.getAll("files").filter((x) => x.size);
    if (!files.length) throw new Error("Choose a photo or video first.");
    for (const file of files) if (file.type.startsWith("video/") && file.size > 50 * 1024 * 1024) throw new Error(`${file.name} is over 50 MB. Trim it or export a smaller copy.`);
    let added = 0;
    try {
      for (const file of files) {
        const { url } = await api("POST", "/admin/images", file.type.startsWith("video/") ? file : await cleanPhoto(file));
        await api("POST", "/admin/gallery", { url, caption: String(f.get("caption") ?? "") });
        added++;
      }
    } catch (e) {
      throw added ? new Error(`Added ${added} of ${files.length}, then stopped: ${e.message}`) : e;
    } finally { await reload(); }
    form.reset();
    return added === 1 ? "Added to the gallery." : `Added ${added} items to the gallery.`;
  });
  async function remove(item) {
    if (!confirm("Remove this from the gallery? This can't be undone.")) return;
    try {
      await api("DELETE", `/admin/gallery/${item.id}`);
      await reload();
      setStatus({ kind: "ok", text: "Removed from the gallery." });
    } catch (e) { setStatus({ kind: "error", text: e.message }); }
  }
  return (
    <>
      <form className="form" onSubmit={save}>
        <h1>Add to the gallery</h1>
        <label>Photos or videos<input name="files" type="file" multiple required accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" /></label>
        <label>Caption (optional)<input name="caption" maxLength="300" placeholder="Finished rack, ready for power" /></label>
        <p className="hint">Pick several at once and they share the caption. Photos are resized and their location data is removed. Videos: MP4 or WebM, up to 50 MB, posted exactly as they are.</p>
        <button className="btn solid" disabled={busy}>{busy ? "Uploading…" : "Add to gallery"}</button>
        <Status {...status} />
      </form>
      <section className="manage">
        <h2>In the gallery</h2>
        {error && <Status kind="error" text={error.message} />}
        {data?.length === 0 && <p>Nothing here yet. Add the first photo or video above.</p>}
        {data?.map((item) => (
          <article key={item.id}>
            <div className="thumb">{item.type.startsWith("video/") ? <video src={`${item.url}#t=0.1`} preload="metadata" muted playsInline /> : <img src={`${item.url}?w=480`} alt="" loading="lazy" />}<p>{item.caption || "No caption"}</p></div>
            <div className="actions"><button className="btn danger" onClick={() => remove(item)}>Remove</button></div>
          </article>
        ))}
      </section>
    </>
  );
}
