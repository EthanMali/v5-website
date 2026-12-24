import { useRef, useState } from "react";
import { Status, useSave } from "./Admin.jsx";
import { api, fileSize, useApi } from "./lib.js";

const MB = 1024 * 1024;
const KINDS = ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.jpg,.jpeg,.png,.webp,.heic";
const SIGN = "\n\nThanks,\nEthan Malimon\nhttps://ethanmalimon.dev";
const STARTS = {
  blank: ["Blank", "", ""],
  estimate: ["Estimate", "Your estimate", "Thanks for meeting with me. Your estimate is attached.\n\nTake a look and let me know if you have questions or want to change anything. If it looks good, reply to this email and we'll pick a start date."],
  followup: ["Follow-up", "Following up on our meeting", "Thanks for taking the time to meet. I wanted to follow up on what we talked about.\n\nIf you have any questions, reply to this email."],
};
const first = (name) => name.trim().split(/\s+/)[0];
const letter = (kind, name) => `Hi${first(name) ? ` ${first(name)}` : ""},\n\n${STARTS[kind][2]}${SIGN}`;
const day = (d) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

// Remembered per file, so a second try doesn't upload the same one again.
const uploaded = new WeakMap();
export async function uploadFile(file, bytes = file, name = file.name) {
  if (!uploaded.has(file)) uploaded.set(file, (await api("POST", `/admin/files?name=${encodeURIComponent(name)}`, new Blob([bytes], { type: "application/octet-stream" }))).id);
  return uploaded.get(file);
}

export function Attach({ label, files, setFiles, onError }) {
  const add = (e) => {
    // Fresh copies, so picking the same file for another message uploads it again.
    const all = [...files, ...[...e.target.files].map((f) => new File([f], f.name, { type: f.type }))];
    e.target.value = "";
    if (all.length > 10) return onError("Add up to 10 files at a time.");
    if (all.reduce((sum, f) => sum + f.size, 0) > 15 * MB) return onError("Files can be 15 MB in total. Use a smaller file or a link instead.");
    onError(""); setFiles(all);
  };
  return (
    <>
      <label>{label}<input type="file" multiple accept={KINDS} onChange={add} /></label>
      {files.length > 0 && <ul className="files" aria-label="Added files">{files.map((f, i) => (
        <li key={i}><span>{f.name}, {fileSize(f.size)}</span>
          {/\.pdf$/i.test(f.name) && <label className="check"><input type="checkbox" checked={Boolean(f.sign)} onChange={(e) => { f.sign = e.target.checked; setFiles([...files]); }} /> Needs signature</label>}
          <button type="button" className="text" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}>Remove</button></li>
      ))}</ul>}
      <p className="hint">PDF, Word, Excel, PowerPoint, CSV, text or photos, up to 15 MB in total. Any PDF can ask for a signature.</p>
    </>
  );
}

// A sent file, and where its signature stands.
export function AdminFile({ f, reload }) {
  const [note, setNote] = useState("");
  const copy = () => navigator.clipboard.writeText(`${location.origin}/sign/${f.sign}`).then(() => setNote("Copied"), () => setNote("Couldn't copy"));
  const cancel = async () => {
    if (!confirm(`Stop asking for a signature on ${f.name}? The signing link will stop working.`)) return;
    try { await api("DELETE", `/admin/files/${f.id}/sign`); } catch (e) { setNote(e.message); }
    await reload();
  };
  return (
    <div className="afile">
      <p><a href={`/api/admin/files/${f.id}`} download>{f.name}</a> <span className="hint">{fileSize(f.size)}</span></p>
      {f.signed ? <p><strong>Signed</strong> by {f.signed.name}, {day(f.signed.at)}. <a href={`/api/admin/files/${f.id}/signed`} download>Download signed copy</a></p>
        : f.sign && <p>Waiting for signature <button type="button" className="text" onClick={copy}>Copy signing link</button> <button type="button" className="text" onClick={cancel}>Cancel request</button> <span role="status">{note}</span></p>}
    </div>
  );
}

export function AdminClients({ writeTo, onProject }) {
  const { data, error, reload } = useApi("/admin/clients");
  const [to, setTo] = useState(writeTo);
  const [draft, setDraft] = useState(0);
  if (!data) return <p>{error ? error.message : "Loading…"}</p>;
  const write = (person) => { setTo(person); setDraft((n) => n + 1); scrollTo(0, 0); };
  return (
    <>
      <Compose key={draft} to={to} people={data.people} canSend={data.canSend} reload={reload} />
      <People people={data.people} write={write} onProject={onProject} reload={reload} />
    </>
  );
}

function Compose({ to, people, canSend, reload }) {
  const { status, setStatus, busy, run } = useSave();
  const [email, setEmail] = useState(to?.email ?? "");
  const [name, setName] = useState(to?.name ?? "");
  const [kind, setKind] = useState("blank");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState(() => letter("blank", to?.name ?? ""));
  const [files, setFiles] = useState([]);
  const [copy, setCopy] = useState(true);
  const key = useRef(crypto.randomUUID());
  const untouched = message === letter(kind, name);

  const rename = (value) => { setName(value); if (untouched) setMessage(letter(kind, value)); };
  const address = (value) => {
    setEmail(value);
    const known = people.find((p) => p.email.toLowerCase() === value.trim().toLowerCase());
    if (known) rename(known.name);
  };
  const start = (next) => {
    if (!untouched && !confirm("Replace the message you've written?")) return;
    setKind(next); setSubject(STARTS[next][1]); setMessage(letter(next, name));
  };
  const send = run(async () => {
    const forgot = !files.length && /attach/i.test(message) ? "\n\nYour message mentions an attachment, but nothing is attached." : "";
    const listed = files.length ? `\n\nAttached: ${files.map((f) => f.name + (f.sign ? " (to sign)" : "")).join(", ")}` : "";
    if (!confirm(`Send this email to ${email.trim()}?${listed}${forgot}`)) return "";
    const ids = [];
    for (const f of files) ids.push(await uploadFile(f));
    try {
      await api("POST", "/admin/clients/email", { key: key.current, to: email, name, subject, message, files: ids, sign: ids.filter((_, i) => files[i].sign), copy });
    } finally { await reload(); }
    const sentTo = email.trim();
    key.current = crypto.randomUUID();
    setEmail(""); setName(""); setKind("blank"); setSubject(""); setMessage(letter("blank", "")); setFiles([]);
    return `Sent to ${sentTo}. Replies will go to your Gmail.`;
  }, "");

  return (
    <form className="form" onSubmit={send}>
      <h1>Email a client</h1>
      {!canSend && <Status kind="error" text="Email is off. Set RESEND_API_KEY on the Railway service to turn it on." />}
      <div className="row">
        <label>Their email<input type="email" required maxLength="200" list="people" autoComplete="off" value={email} onChange={(e) => address(e.target.value)} placeholder="jordan@example.com" /></label>
        <label>Their name<input maxLength="120" autoComplete="off" value={name} onChange={(e) => rename(e.target.value)} placeholder="Jordan Lee" /></label>
        <datalist id="people">{people.map((p) => <option key={p.email} value={p.email}>{p.name}</option>)}</datalist>
      </div>
      <fieldset><legend>Start from</legend>
        <div className="choices">{Object.entries(STARTS).map(([k, [label]]) => <label key={k} className="check"><input type="radio" name="kind" checked={kind === k} onChange={() => start(k)} /> {label}</label>)}</div>
      </fieldset>
      <label>Subject<input required maxLength="200" value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
      <label>Message<textarea required rows="12" maxLength="20000" value={message} onChange={(e) => setMessage(e.target.value)} /></label>
      <Attach label="Attach estimates or other files" files={files} setFiles={setFiles} onError={(text) => setStatus(text ? { kind: "error", text } : {})} />
      <label className="check"><input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} /> Send me a copy</label>
      <button className="btn solid" disabled={busy || !canSend}>{busy ? "Sending…" : "Send email"}</button>
      <Status {...status} />
    </form>
  );
}

function People({ people, write, onProject, reload }) {
  const [find, setFind] = useState("");
  const shown = people.filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <section className="manage">
      <h2>Your clients</h2>
      {people.length === 0 && <p>No one yet. People show up here when they book a meeting or you email them.</p>}
      {people.length > 5 && <div className="form"><label>Find someone<input type="search" value={find} onChange={(e) => setFind(e.target.value)} /></label></div>}
      {people.length > 0 && shown.length === 0 && <p>No one matches that.</p>}
      {shown.map((p) => (
        <article key={p.email}>
          <div>
            <h3>{p.name || p.email}</h3>
            <p>{p.email}</p>{p.phone && <p>{p.phone}</p>}
            {p.meetings.map((m, i) => <p key={i} className="hint">{m.title}, {day(m.start)}{m.cancelled && " (cancelled)"}</p>)}
          </div>
          <div className="actions"><button className="btn" onClick={() => write({ name: p.name, email: p.email })}>Email</button><button className="btn" onClick={() => onProject({ name: p.name, email: p.email })}>Start a project</button></div>
          {p.emails.length > 0 && <details className="sent"><summary>{p.emails.length === 1 ? "1 email" : `${p.emails.length} emails`}</summary>
            <ul className="sent">{p.emails.map((e) => (
              <li key={e.id} className={e.status}>
                <strong>{e.subject}</strong>
                <p className="hint">{{ sent: "Sent", failed: "Not sent", sending: "Not confirmed" }[e.status]}, {day(e.at)}</p>
                <p className="written">{e.message}</p>
                {e.files.map((f) => <AdminFile key={f.id} f={f} reload={reload} />)}
              </li>
            ))}</ul>
          </details>}
        </article>
      ))}
    </section>
  );
}
