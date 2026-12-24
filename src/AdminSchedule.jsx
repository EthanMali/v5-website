import { useState } from "react";
import { Status, useSave } from "./Admin.jsx";
import { api, lengthText, MODES, useApi } from "./lib.js";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const linkUrl = (token) => `${location.origin}/schedule/${token}`;

export function AdminSchedule({ onEmail }) {
  const { data, error, reload } = useApi("/admin/schedule");
  if (!data) return <p>{error ? error.message : "Loading…"}</p>;
  return (
    <>
      <NewLink settings={data.settings} reload={reload} />
      <Links links={data.links} timezone={data.settings.timezone} onEmail={onEmail} reload={reload} />
      <Availability settings={data.settings} reload={reload} />
    </>
  );
}

function Hours({ value, onChange }) {
  const set = (day, ranges) => onChange({ ...value, [day]: ranges });
  return (
    <div className="hours">
      {DAYS.map((name, i) => {
        const day = i + 1, ranges = value[day] ?? [];
        return (
          <div key={name}>
            <label className="check"><input type="checkbox" checked={ranges.length > 0} onChange={(e) => set(day, e.target.checked ? [["09:00", "17:00"]] : [])} /> {name}</label>
            <div>
              {ranges.length === 0 && <span className="hint">Not available</span>}
              {ranges.map((r, n) => {
                const edit = (at, v) => set(day, ranges.map((x, k) => (k === n ? (at ? [x[0], v] : [v, x[1]]) : x)));
                return (
                  <span className="range" key={n}>
                    <input type="time" required aria-label={`${name} from`} value={r[0]} onChange={(e) => edit(0, e.target.value)} /> to
                    <input type="time" required aria-label={`${name} until`} value={r[1]} onChange={(e) => edit(1, e.target.value)} />
                    {ranges.length > 1 && <button type="button" className="text" onClick={() => set(day, ranges.filter((_, k) => k !== n))}>Remove</button>}
                  </span>
                );
              })}
              {ranges.length > 0 && ranges.length < 6 && <button type="button" className="text" onClick={() => set(day, [...ranges, ["18:00", "19:00"]])}>Add hours</button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Copy({ url, label = "Scheduling link" }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the field stays selectable */ }
  };
  return <div className="copy"><input readOnly value={url} aria-label={label} onFocus={(e) => e.target.select()} /><button type="button" className="btn" onClick={copy}>{copied ? "Copied" : "Copy link"}</button></div>;
}

function NewLink({ settings, reload }) {
  const { status, busy, run } = useSave();
  const [mode, setMode] = useState("zoom");
  const [custom, setCustom] = useState(false);
  const [hours, setHours] = useState(settings.hours);
  const [made, setMade] = useState(null);
  const save = run(async (f, form) => {
    const v = Object.fromEntries(f);
    const { token } = await api("POST", "/admin/schedule/links", { title: v.title, guestName: v.guestName, guestEmail: v.guestEmail, mode, location: v.location, message: v.message,
      duration: Number(v.duration), daysAhead: Number(v.daysAhead), hours: custom ? hours : null });
    setMade({ token, name: v.guestName });
    form.reset(); setCustom(false); setMode("zoom");
    await reload();
  }, "");
  return (
    <form className="form" onSubmit={save}>
      <h1>Create a scheduling link</h1>
      <div className="row">
        <label>Who is it for?<input name="guestName" required maxLength="120" placeholder="Jordan Lee" /></label>
        <label>Their email (optional)<input name="guestEmail" type="email" maxLength="200" /></label>
      </div>
      <div className="row">
        <label>Meeting name<input name="title" required maxLength="120" placeholder="Project intro" /></label>
        <label>Length in minutes<input name="duration" type="number" required min="5" max="480" step="5" defaultValue="30" list="lengths" /></label>
        <datalist id="lengths">{[15, 30, 45, 60, 90].map((n) => <option key={n} value={n} />)}</datalist>
      </div>
      <fieldset><legend>How will you meet?</legend>
        <div className="choices">{Object.entries(MODES).map(([k, label]) => <label key={k} className="check"><input type="radio" name="mode" checked={mode === k} onChange={() => setMode(k)} /> {label}</label>)}</div>
      </fieldset>
      {mode === "zoom" && <label key="zoom">Zoom link (they see it after booking)<input name="location" type="url" pattern="https://.*" required maxLength="500" placeholder="https://zoom.us/j/..." /></label>}
      {mode === "in_person" && <label key="place">Address<input name="location" required maxLength="500" placeholder="Coffee shop, street, city" /></label>}
      {mode === "phone" && <p className="hint">They'll enter the number you should call.</p>}
      <label>Message to them (optional)<textarea name="message" rows="2" maxLength="1000" /></label>
      <label>How many days ahead can they book?<input name="daysAhead" type="number" required min="1" max="180" defaultValue="14" /></label>
      <label className="check"><input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} /> Use different hours for this person</label>
      {custom && <Hours value={hours} onChange={setHours} />}
      <button className="btn solid" disabled={busy}>{busy ? "Creating…" : "Create link"}</button>
      <Status {...status} />
      {made && <div className="made" role="status"><p>Link ready for {made.name}. It's good for one meeting.</p><Copy url={linkUrl(made.token)} /></div>}
    </form>
  );
}

function Links({ links, timezone, onEmail, reload }) {
  const [error, setError] = useState("");
  const when = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const act = (url, body) => { setError(""); return api("POST", url, body).then(reload, (e) => setError(e.message)); };
  const state = (l) => (l.booking ? "Booked" : l.revoked ? "Turned off" : l.expired ? "Expired" : "Waiting for them to pick");
  return (
    <section className="manage">
      <h2>Links and meetings</h2>
      <Status kind="error" text={error} />
      {links.length === 0 && <p>No links yet. Create one above and send it to someone.</p>}
      {links.map((l) => (
        <article key={l.id} className={l.booking ? "is-booked" : ""}>
          <div>
            <h3>{l.guestName}: {l.title}</h3>
            <p>{state(l)}, {lengthText(l.duration)}, {MODES[l.mode]}{l.customHours && ", custom hours"}</p>
            {l.booking && <div className="detail">
              <p><strong>{when.format(new Date(l.booking.start))}</strong></p>
              <p>{l.booking.name}, <a href={`mailto:${l.booking.email}`}>{l.booking.email}</a>{l.booking.phone && <>, {l.booking.phone}</>}</p>
              {l.booking.note && <p>“{l.booking.note}”</p>}
            </div>}
            {!l.booking && !l.revoked && !l.expired && <Copy url={linkUrl(l.token)} />}
          </div>
          <div className="actions">
            {l.booking ? <>
              <button className="btn" onClick={() => onEmail({ name: l.booking.name, email: l.booking.email })}>Email</button>
              <a className="btn" href={`/api/admin/schedule/bookings/${l.booking.id}/meeting.ics`}>Add to calendar</a>
              <button className="btn danger" onClick={() => confirm(`Cancel the meeting with ${l.booking.name}? They'll get an email if booking emails are turned on.`) && act(`/admin/schedule/bookings/${l.booking.id}/cancel`, {})}>Cancel meeting</button>
            </> : !l.expired && <button className="btn" onClick={() => act(`/admin/schedule/links/${l.id}/revoke`, { revoked: !l.revoked })}>{l.revoked ? "Turn on" : "Turn off"}</button>}
          </div>
        </article>
      ))}
    </section>
  );
}

function Availability({ settings, reload }) {
  const { status, busy, run } = useSave();
  const [hours, setHours] = useState(settings.hours);
  const [daysOff, setDaysOff] = useState(settings.daysOff);
  const [day, setDay] = useState("");
  const save = run(async (f) => {
    await api("PUT", "/admin/schedule/settings", { hours, daysOff, timezone: f.get("timezone"), bufferMinutes: Number(f.get("buffer")), noticeHours: Number(f.get("notice")) });
    await reload();
  }, "Availability saved.");
  const zones = Intl.supportedValuesOf("timeZone");
  return (
    <form className="form" onSubmit={save}>
      <h2>Your usual availability</h2>
      <Hours value={hours} onChange={setHours} />
      <div className="row three">
        <label>Time zone<select name="timezone" defaultValue={settings.timezone}>{(zones.includes(settings.timezone) ? zones : [settings.timezone, ...zones]).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</select></label>
        <label>Minutes between meetings<input name="buffer" type="number" min="0" max="240" required defaultValue={settings.bufferMinutes} /></label>
        <label>Hours of notice you need<input name="notice" type="number" min="0" max="720" required defaultValue={settings.noticeHours} /></label>
      </div>
      <fieldset><legend>Days off</legend>
        <div className="copy"><input type="date" aria-label="Day off" value={day} onChange={(e) => setDay(e.target.value)} />
          <button type="button" className="btn" onClick={() => { if (day) { setDaysOff([...new Set([...daysOff, day])].sort()); setDay(""); } }}>Add day off</button></div>
        {daysOff.length > 0 && <ul className="off">{daysOff.map((d) => <li key={d}>{new Date(`${d}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} <button type="button" className="text" onClick={() => setDaysOff(daysOff.filter((x) => x !== d))}>Remove</button></li>)}</ul>}
      </fieldset>
      <button className="btn solid" disabled={busy}>{busy ? "Saving…" : "Save availability"}</button>
      <Status {...status} />
    </form>
  );
}
