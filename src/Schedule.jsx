import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { CalendarPlus, Clock, MapPin, Phone, Video } from "lucide-react";
import { Shell } from "./Shell.jsx";
import { api, lengthText, MODES, useApi } from "./lib.js";

const ICONS = { zoom: Video, in_person: MapPin, phone: Phone };
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const fmt = (options) => { const f = new Intl.DateTimeFormat("en-US", options); return (d) => f.format(new Date(d)); };
const dayKey = fmt({ year: "numeric", month: "2-digit", day: "2-digit" });
const weekday = fmt({ weekday: "short" });
const date = fmt({ month: "short", day: "numeric" });
const longDay = fmt({ weekday: "long", month: "long", day: "numeric" });
const time = fmt({ hour: "numeric", minute: "2-digit" });

export default function Schedule() {
  const { token } = useParams();
  return token ? <Meeting token={token} /> : (
    <Shell><section className="notice"><h1>You'll need a link</h1><p>Scheduling is by invitation. If Ethan sent you a link, open that one to see open times.</p></section></Shell>
  );
}

function Meeting({ token }) {
  const url = `/schedule/${encodeURIComponent(token)}`;
  const { data, error, reload } = useApi(url);
  const [made, setMade] = useState(null);
  // The confirmation replaces a long form, so bring its heading back on screen.
  const top = useRef(null);
  useEffect(() => { if (made) top.current?.focus(); }, [made]);
  const view = made ?? data;
  if (!view) return <Shell>{error ? <section className="notice"><h1>{error.status === 404 ? "This link isn't active" : "This didn't load"}</h1><p>{error.message}</p></section> : <p className="loading">Finding open times…</p>}</Shell>;
  const Icon = ICONS[view.mode];
  return (
    <Shell>
      <section className="meeting">
        <aside>
          <p className="meta">Ethan Malimon</p>
          <h1>{view.title}</h1>
          <p><Clock size={18} aria-hidden /> {lengthText(view.duration)}</p>
          <p><Icon size={18} aria-hidden /> {MODES[view.mode]}</p>
          {view.mode === "in_person" && <p className="address">{view.location}</p>}
          {view.message && <p className="message">{view.message}</p>}
        </aside>
        {view.booking ? <Booked top={top} url={url} view={view} onCancel={() => { setMade(null); return reload(); }} />
          : <Pick url={url} view={view} onBooked={setMade} reload={reload} />}
      </section>
    </Shell>
  );
}

function Pick({ url, view, onBooked, reload }) {
  const days = useMemo(() => {
    const map = new Map();
    for (const s of view.slots) { const k = dayKey(s); map.has(k) ? map.get(k).push(s) : map.set(k, [s]); }
    return [...map];
  }, [view.slots]);
  const [day, setDay] = useState(days[0]?.[0]);
  const [slot, setSlot] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // On a phone the form opens below the fold, so bring it into view when a time is picked.
  const form = useRef(null);
  useEffect(() => { if (slot) form.current?.scrollIntoView({ block: "nearest" }); }, [slot]);
  const times = days.find(([k]) => k === day)?.[1] ?? [];

  if (!days.length) return <div className="picker"><h2>No open times right now</h2><p>Reply to Ethan's message and ask for a new link.</p></div>;

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      onBooked(await api("POST", `${url}/book`, { ...Object.fromEntries(new FormData(e.currentTarget)), start: slot, timezone: zone }));
    } catch (err) {
      setError(err.message);
      if (err.status === 409) { setSlot(null); await reload(); }
      setBusy(false);
    }
  }

  return (
    <div className="picker">
      <h2>{view.guestName ? `Hi ${view.guestName.split(" ")[0]}, pick a time` : "Pick a time"}</h2>
      <p className="zone">Choose a day, then a time. Times are shown in your time zone, {zone.replace(/_/g, " ")}.</p>
      {error && <p className="status error" role="alert">{error}</p>}
      <div className="days" role="group" aria-label="Day">
        {days.map(([k, [first]]) => (
          <button key={k} type="button" aria-pressed={k === day} onClick={() => { setDay(k); setSlot(null); setError(""); }}>
            <span>{weekday(first)}</span><b>{date(first)}</b>
          </button>
        ))}
      </div>
      <div className="times" role="group" aria-label="Time">
        {times.map((s) => <button key={s} type="button" aria-pressed={s === slot} onClick={() => { setSlot(s); setError(""); }}>{time(s)}</button>)}
      </div>
      {slot && (
        <form className="form" ref={form} onSubmit={submit}>
          <h3>{longDay(slot)} at {time(slot)}</h3>
          <div className="row">
            <label>Your name<input name="name" required maxLength="120" autoComplete="name" defaultValue={view.guestName} /></label>
            <label>Email<input name="email" type="email" required maxLength="200" autoComplete="email" defaultValue={view.guestEmail} /></label>
          </div>
          {view.mode === "phone" && <label>Phone number Ethan should call<input name="phone" type="tel" required maxLength="40" autoComplete="tel" /></label>}
          <label>Anything Ethan should know? (optional)<textarea name="note" maxLength="1000" rows="3" /></label>
          <button className="btn solid" disabled={busy}>{busy ? "Booking…" : "Book this time"}</button>
        </form>
      )}
    </div>
  );
}

function Booked({ top, url, view, onCancel }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const { start, end, canCancel, phone } = view.booking;
  const cancel = () => api("POST", `${url}/cancel`, {}).then(onCancel, (e) => setError(e.message));
  return (
    <div className="picker booked">
      <h2 ref={top} tabIndex={-1}>You're booked</h2>
      <p className="when">{longDay(start)}<br />{time(start)} to {time(end)}</p>
      <p className="zone">{zone.replace(/_/g, " ")}</p>
      {view.mode === "zoom" && <p><a className="mail" href={view.location} target="_blank" rel="noreferrer"><Video size={18} aria-hidden /> Join on Zoom</a></p>}
      {view.mode === "phone" && <p>Ethan will call you at {phone}.</p>}
      <p>Keep this link. It's how you'll get back to these details.</p>
      <div className="actions">
        <a className="btn solid" href={`/api${url}/meeting.ics`}><CalendarPlus size={18} aria-hidden /> Add to calendar</a>
        {canCancel && !asking && <button className="btn" onClick={() => setAsking(true)}>Cancel or change time</button>}
      </div>
      {asking && <div className="confirm"><p>This frees up your time so you can pick another one.</p><div className="actions"><button className="btn danger" onClick={cancel}>Cancel this meeting</button><button className="btn" onClick={() => setAsking(false)}>Keep it</button></div></div>}
      {error && <p className="status error" role="alert">{error}</p>}
    </div>
  );
}
