import { Link, useParams } from "react-router-dom";
import { FileText, Mail } from "lucide-react";
import { EMAIL, Shell } from "./Shell.jsx";
import { fileSize, STAGES, useApi } from "./lib.js";

const PICTURES = ["image/jpeg", "image/png", "image/webp"];
const day = (d) => new Date(d).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

export default function ClientProject() {
  const { token } = useParams();
  const { data, error, reload } = useApi(`/project/${encodeURIComponent(token)}`);
  if (!data) return (
    <Shell>
      {error ? <section className="notice"><h1>{error.status === 404 ? "This page isn't open" : "This didn't load"}</h1><p>{error.message}</p>
        {error.status === 404 ? <a className="btn" href={`mailto:${EMAIL}`}>Email Ethan</a> : <button className="btn" onClick={reload}>Try again</button>}</section>
        : <p className="loading">Loading…</p>}
    </Shell>
  );
  const stages = Object.entries(STAGES), at = stages.findIndex(([key]) => key === data.status);
  return (
    <Shell>
      <div className="pagehead">
        <p className="meta">Project page for {data.clientName}</p>
        <h1>{data.title}</h1>
        {data.summary && <p className="written">{data.summary}</p>}
      </div>
      <ol className="stages" aria-label="Project status">
        {stages.map(([key, label], i) => <li key={key} className={i < at ? "past" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>{label}</li>)}
      </ol>
      <section className="section posts">
        <h2>Updates</h2>
        {data.updates.length === 0 && <p>Nothing posted yet. Updates and documents will show up here.</p>}
        {data.updates.map((u) => (
          <article key={u.id}>
            <h3>{day(u.at)}</h3>
            {u.message && <p className="written">{u.message}</p>}
            {u.files.length > 0 && <ul className="docs">{u.files.map((f) => {
              const url = `/api/project/${encodeURIComponent(token)}/files/${f.id}`;
              return <li key={f.id}><a href={url} download>
                {PICTURES.includes(f.type) ? <img src={url} alt="" loading="lazy" /> : <FileText size={22} strokeWidth={1.5} aria-hidden />}
                <span>{f.name}</span></a> <span className="hint">{fileSize(f.size)}</span>
                {f.signed ? <span className="signed">Signed by {f.signed.name}. <a href={`/api/sign/${f.sign}/signed`} download>Download signed copy</a></span>
                  : f.sign && <Link className="btn solid" to={`/sign/${f.sign}`}>Review and sign</Link>}</li>;
            })}</ul>}
          </article>
        ))}
      </section>
      <section className="contact">
        <h2>Got a question?</h2>
        <div><p>Email me any time and I'll get back to you.</p>
          <a className="mail" href={`mailto:${EMAIL}?subject=${encodeURIComponent(data.title)}`}><Mail size={18} aria-hidden /> {EMAIL}</a></div>
      </section>
    </Shell>
  );
}
