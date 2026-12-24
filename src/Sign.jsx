import { useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { FileText } from "lucide-react";
import { EMAIL, Shell } from "./Shell.jsx";
import { api, fileSize, useApi } from "./lib.js";

const when = (d) => new Date(d).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" });

export default function Sign() {
  const { token } = useParams();
  const url = `/sign/${encodeURIComponent(token)}`;
  const { data, error, reload } = useApi(url);
  if (!data) return (
    <Shell>
      {error ? <section className="notice"><h1>{error.status === 404 ? "This link isn't active" : "This didn't load"}</h1><p>{error.message}</p>
        {error.status === 404 ? <a className="btn" href={`mailto:${EMAIL}`}>Email Ethan</a> : <button className="btn" onClick={reload}>Try again</button>}</section>
        : <p className="loading">Loading…</p>}
    </Shell>
  );
  if (data.signed) return (
    <Shell>
      <section className="notice" role="status">
        <h1>Signed</h1>
        <p>{data.signed.name} signed {data.name} on {when(data.signed.at)}.{data.emails && " A copy was sent by email too."}</p>
        <a className="btn solid" href={`/api${url}/signed`} download>Download signed copy</a>
      </section>
    </Shell>
  );
  return (
    <Shell>
      <div className="pagehead">
        <p className="meta">{data.about}</p>
        <h1>Review and sign</h1>
      </div>
      <div className="signing">
        <section>
          <h2>1. Read the document</h2>
          <a className="btn" href={`/api${url}/document`} target="_blank" rel="noreferrer"><FileText size={20} strokeWidth={1.5} aria-hidden /> <span>Open {data.name}</span></a>
          <p className="hint">{fileSize(data.size)}, opens in a new tab. Not ready to sign? Email <a href={`mailto:${EMAIL}?subject=${encodeURIComponent(data.name)}`}>{EMAIL}</a> with your questions.</p>
        </section>
        <SignForm url={url} data={data} done={async () => { await reload(); scrollTo(0, 0); }} />
      </div>
    </Shell>
  );
}

function SignForm({ url, data, done }) {
  const [strokes, setStrokes] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError("");
    try {
      await api("POST", url, { name: f.get("name"), email: f.get("email"), agree: f.get("agree") === "on", strokes });
      await done();
    } catch (problem) {
      setError(problem.message);
      if (problem.status === 409) await done();
    } finally { setBusy(false); }
  }
  return (
    <form className="form" onSubmit={send}>
      <h2>2. Sign it</h2>
      <div className="row">
        <label>Full name<input name="name" required maxLength="120" autoComplete="name" /></label>
        <label>Email<input name="email" type="email" required maxLength="200" autoComplete="email" /></label>
      </div>
      <Pad strokes={strokes} setStrokes={setStrokes} />
      <label className="check agree"><input name="agree" type="checkbox" required /> <span>{data.consent}</span></label>
      <button className="btn solid" disabled={busy}>{busy ? "Signing…" : "Sign document"}</button>
      {error && <p className="status error" role="alert">{error}</p>}
      <p className="hint">Your name, email, IP address and the time are saved with the signature.</p>
    </form>
  );
}

function Pad({ strokes, setStrokes }) {
  const drawing = useRef(false);
  const point = (e) => {
    const box = e.currentTarget.getBoundingClientRect(), fit = (v, max) => Math.round(Math.min(max, Math.max(0, v * max)));
    return [fit((e.clientX - box.left) / box.width, 600), fit((e.clientY - box.top) / box.height, 200)];
  };
  const down = (e) => {
    if (e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = point(e);
    setStrokes((all) => [...all, [p]]);
  };
  const move = (e) => {
    if (!drawing.current) return;
    const p = point(e);
    setStrokes((all) => { const last = all.at(-1), [x, y] = last.at(-1); return Math.hypot(p[0] - x, p[1] - y) < 3 ? all : [...all.slice(0, -1), [...last, p]]; });
  };
  const up = () => { drawing.current = false; };
  return (
    <div className="pad">
      <div><strong>Draw your signature (optional)</strong>{strokes.length > 0 && <button type="button" className="text" onClick={() => setStrokes([])}>Clear</button>}</div>
      <svg viewBox="0 0 600 200" role="img" aria-label="Signature drawing area" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <path className="line" d="M 40 160 H 560" />
        {strokes.map((s, i) => <polyline key={i} points={(s.length > 1 ? s : [s[0], s[0]]).join(" ")} />)}
      </svg>
      <p className="hint">Use your finger or mouse. If you leave it blank, your typed name is your signature.</p>
    </div>
  );
}
