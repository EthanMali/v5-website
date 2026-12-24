import { useState } from "react";
import { cleanPhoto, Status, useSave } from "./Admin.jsx";
import { Attach, uploadFile } from "./AdminClients.jsx";
import { Copy } from "./AdminSchedule.jsx";
import { api, fileSize, STAGES, useApi } from "./lib.js";

const day = (d) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const pageUrl = (p) => `${location.origin}/project/${p.token}`;
const mailed = (done, emailed, to) => (emailed === null ? done : emailed ? `${done} Emailed to ${to}.` : `${done} The email didn't go out, so copy the link and send it yourself.`);

export function AdminProjects({ startFor }) {
  const { data, error, reload } = useApi("/admin/client-projects");
  const [openId, setOpenId] = useState(null);
  const [note, setNote] = useState("");
  if (!data) return <p>{error ? error.message : "Loading…"}</p>;
  const project = data.projects.find((p) => p.id === openId);
  const show = (id, message = "") => { setNote(message); setOpenId(id); scrollTo(0, 0); };
  if (project) return <Manage key={project.id} p={project} note={note} canSend={data.canSend} reload={reload} back={() => show(null)} />;
  return (
    <>
      <Create startFor={startFor} canSend={data.canSend} done={async (id, message) => { await reload(); show(id, message); }} />
      <section className="manage">
        <h2>Client projects</h2>
        {data.projects.length === 0 && <p>None yet. Create the first one above.</p>}
        {data.projects.map((p) => (
          <article key={p.id}>
            <div><h3>{p.title}</h3><p>{p.clientName}, {p.active ? STAGES[p.status] : "Turned off"}</p>
              <p className="hint">{p.updates.length ? `Last update ${day(p.updates[0].at)}` : "No updates yet"}</p></div>
            <div className="actions"><button className="btn" onClick={() => show(p.id)}>Open</button></div>
          </article>
        ))}
      </section>
    </>
  );
}

function Create({ startFor, canSend, done }) {
  const { status, busy, run } = useSave();
  const save = run(async (f) => {
    const v = Object.fromEntries(f), notify = f.get("notify") === "on";
    const { id, emailed } = await api("POST", "/admin/client-projects", { title: v.title, clientName: v.clientName, clientEmail: v.clientEmail, summary: v.summary, notify });
    await done(id, mailed("Project page created.", emailed, v.clientEmail));
  }, "");
  return (
    <form className="form" onSubmit={save}>
      <h1>Create a client project</h1>
      <p className="hint">This makes a private page your client can visit any day. You post updates and documents to it.</p>
      <div className="row">
        <label>Client name<input name="clientName" required maxLength="120" defaultValue={startFor?.name} placeholder="Jordan Lee" /></label>
        <label>Client email<input name="clientEmail" type="email" required={canSend} maxLength="200" defaultValue={startFor?.email} placeholder="jordan@example.com" /></label>
      </div>
      <label>Project name<input name="title" required maxLength="120" placeholder="Office network install" /></label>
      <label>What you're doing for them (optional)<textarea name="summary" rows="3" maxLength="3000" /></label>
      <label className="check"><input name="notify" type="checkbox" defaultChecked={canSend} disabled={!canSend} /> Email them the link now</label>
      <button className="btn solid" disabled={busy}>{busy ? "Creating…" : "Create project page"}</button>
      <Status {...status} />
    </form>
  );
}

function Manage({ p, note, canSend, reload, back }) {
  const post = useSave(), details = useSave();
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState([]);
  const [stage, setStage] = useState(p.status);
  const [notify, setNotify] = useState(canSend && Boolean(p.clientEmail) && p.active);
  const canNotify = canSend && Boolean(p.clientEmail) && p.active;

  const send = post.run(async () => {
    const ids = [];
    for (const f of files) {
      // Photos are resized and lose their location data; documents go up exactly as they are.
      const photo = /\.(jpe?g|png|webp)$/i.test(f.name);
      ids.push(await uploadFile(f, photo ? await cleanPhoto(f) : f, photo ? f.name.replace(/\.\w+$/, ".jpg") : f.name));
    }
    const { emailed } = await api("POST", `/admin/client-projects/${p.id}/updates`, { message, status: stage, files: ids, notify: notify && canNotify });
    setMessage(""); setFiles([]);
    await reload();
    return mailed("Posted to the project page.", emailed, p.clientEmail);
  });
  const change = (values) => api("PUT", `/admin/client-projects/${p.id}`, { ...p, ...values }).then(reload);
  const saveDetails = details.run(async (f) => { await change({ ...Object.fromEntries(f), status: p.status }); }, "Details saved.");
  const act = async (work) => { try { await work(); await reload(); } catch (e) { post.setStatus({ kind: "error", text: e.message }); } };

  return (
    <>
      <section className="manage">
        <div><button className="text" onClick={back}>All client projects</button></div>
        <h1>{p.title}</h1>
        <p>{p.clientName}{p.clientEmail && `, ${p.clientEmail}`}</p>
        <Status kind="ok" text={note} />
        {p.active ? <><Copy url={pageUrl(p)} label="Project page link" /><p className="hint">Anyone with this link can read the page, so only send it to your client.</p></> : <p>This page is turned off, so the link doesn't open.</p>}
        <div className="actions">
          {p.active && <a className="btn" href={pageUrl(p)} target="_blank" rel="noreferrer">See what they see</a>}
          <button className="btn" onClick={() => act(() => change({ active: !p.active }))}>{p.active ? "Turn off page" : "Turn on page"}</button>
        </div>
      </section>
      <form className="form" onSubmit={send}>
        <h2>Post an update</h2>
        <label>Update<textarea rows="5" maxLength="20000" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What's done, what's next, anything you need from them" /></label>
        <Attach label="Add documents or photos" files={files} setFiles={setFiles} onError={(text) => post.setStatus(text ? { kind: "error", text } : {})} />
        <label>Status<select value={stage} onChange={(e) => setStage(e.target.value)}>{Object.entries(STAGES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
        <label className="check"><input type="checkbox" checked={notify && canNotify} disabled={!canNotify} onChange={(e) => setNotify(e.target.checked)} /> Email {p.clientName} about this update</label>
        <button className="btn solid" disabled={post.busy}>{post.busy ? "Posting…" : "Post update"}</button>
        <Status {...post.status} />
      </form>
      <section className="manage">
        <h2>Posted updates</h2>
        {p.updates.length === 0 && <p>Nothing posted yet.</p>}
        {p.updates.map((u) => (
          <article key={u.id}>
            <div><h3>{day(u.at)}</h3>{u.message && <p className="written">{u.message}</p>}
              {u.files.map((f) => <p key={f.id}><a href={`/api/admin/files/${f.id}`} download>{f.name}</a> <span className="hint">{fileSize(f.size)}</span></p>)}</div>
            <div className="actions"><button className="btn danger" onClick={() => confirm("Remove this update and its files? This can't be undone.") && act(() => api("DELETE", `/admin/client-projects/updates/${u.id}`))}>Remove</button></div>
          </article>
        ))}
      </section>
      <form className="form" onSubmit={saveDetails}>
        <h2>Project details</h2>
        <div className="row">
          <label>Client name<input name="clientName" required maxLength="120" defaultValue={p.clientName} /></label>
          <label>Client email<input name="clientEmail" type="email" maxLength="200" defaultValue={p.clientEmail} /></label>
        </div>
        <label>Project name<input name="title" required maxLength="120" defaultValue={p.title} /></label>
        <label>What you're doing for them<textarea name="summary" rows="3" maxLength="3000" defaultValue={p.summary} /></label>
        <button className="btn" disabled={details.busy}>{details.busy ? "Saving…" : "Save details"}</button>
        <Status {...details.status} />
      </form>
    </>
  );
}
