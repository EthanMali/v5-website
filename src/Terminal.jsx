import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { EMAIL } from "./Shell.jsx";
import { BUSINESSES, JOBS, STRENGTHS } from "./pages.jsx";
import { createFireworks } from "./fireworks.js";
import { api, ping } from "./lib.js";

const PAGES = { work: "/", home: "/", experience: "/experience", projects: "/projects", business: "/business", gallery: "/gallery", "new-year": "/new-year" };
const COMMANDS = [
  ["show projects", "things I've built"],
  ["show experience", "where I've worked"],
  ["show business", "what I offer"],
  ["show interfaces", "what I bring"],
  ["show version", "what this site runs on"],
  ["show clock", "the time where I am"],
  ["ping", "time the trip to my server"],
  ["traceroute", "my route from 2019 to now"],
  ["contact", "how to reach me"],
  ["open", "go to a page, like: open gallery"],
  ["fireworks", "you know you want to"],
  ["clear", "empty the screen"],
  ["exit", "log out"],
];
const NAMES = ["help", ...COMMANDS.map(([name]) => name)];
const CHIPS = ["help", "show projects", "ping", "traceroute", "fireworks"];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Like a real switch, any short form works as long as it's clear: "sh proj" is "show projects". */
export function match(line) {
  const words = line.trim().toLowerCase().split(/\s+/);
  const hits = NAMES.filter((name) => {
    const want = name.split(" ");
    if (words.length < want.length || (words.length > want.length && !["ping", "open"].includes(name))) return false;
    return want.every((w, i) => w.startsWith(words[i]));
  });
  const exact = hits.find((name) => name === words.slice(0, name.split(" ").length).join(" "));
  const name = exact ?? (hits.length === 1 ? hits[0] : null);
  return { name, hits, arg: name ? words.slice(name.split(" ").length).join(" ") : "" };
}

const Entry = ({ title, note, children }) => <div className="entry"><b>{title}</b>{note && <span>{note}</span>}{children && <p>{children}</p>}</div>;

export default function Terminal({ onClose }) {
  const box = useRef(null), input = useRef(null), sky = useRef(null), canvas = useRef(null), end = useRef(null);
  const alive = useRef(true), busy = useRef(false), history = useRef([]), at = useRef(0);
  const [line, setLine] = useState("");
  const [running, setRunning] = useState(false);
  const [rows, setRows] = useState([<p key="hi">Connected to ethan-gw. You're logged in as guest.<br />Type a command, or tap one below.</p>]);
  const go = useNavigate();
  const { pathname } = useLocation();

  useEffect(() => {
    alive.current = true;
    box.current.showModal();
    // On a phone, focusing the input would open the keyboard over everything.
    if (matchMedia("(hover: hover)").matches) input.current.focus(); else box.current.focus();
    sky.current = createFireworks(canvas.current);
    return () => { alive.current = false; sky.current.stop(); };
  }, []);
  // Follow the output, but never push the command that made it off the top.
  useEffect(() => {
    const out = end.current.parentElement, typed = [...out.querySelectorAll(".typed")].at(-1);
    const top = typed ? typed.getBoundingClientRect().top - out.getBoundingClientRect().top + out.scrollTop - 16 : Infinity;
    out.scrollTop = Math.min(top, out.scrollHeight);
  }, [rows]);

  const say = (node) => { if (alive.current) setRows((all) => [...all.slice(-150), <div key={crypto.randomUUID()}>{node}</div>]); };

  const run = {
    help: () => say(<><dl>{COMMANDS.map(([name, what]) => <div key={name}><dt>{name}</dt><dd>{what}</dd></div>)}</dl><p>Short forms work too. Try: sh proj</p></>),
    "show projects": async () => {
      const { projects } = await api("GET", "/content");
      if (!projects.length) return say(<p>No projects posted yet.</p>);
      projects.forEach((p) => say(<Entry title={p.title} note={p.category}>{p.summary}</Entry>));
    },
    "show experience": async () => {
      const { experiences } = await api("GET", "/content");
      experiences.forEach((e) => say(<Entry title={e.role} note={`${e.startDate} - ${e.endDate}, ${e.company}`} />));
      JOBS.forEach((j) => say(<Entry title={j.role} note={`${j.dates}, ${j.company}`} />));
    },
    "show business": () => BUSINESSES.forEach((b) => say(<Entry title={b.name} note={b.kind}><a href={b.site}>{b.site.replace("https://", "")}</a></Entry>)),
    "show interfaces": () => STRENGTHS.forEach(([name, what], i) => say(<Entry title={`port ${i + 1} is up: ${name}`}>{what}</Entry>)),
    "show version": () => say(<p>ethan-gw, handmade in Gresham, Oregon.<br />React in front, Express and Postgres behind, hosted on Railway.<br />Configuration last saved by Ethan.</p>),
    "show clock": () => say(<p>{new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" })}</p>),
    ping: async (arg) => {
      if (arg && !/^(ethan|ethan-gw|ethanmalimon\.dev)$/.test(arg)) return say(<p>From here I can only ping my own server. Try: ping</p>);
      await ping(); // the first trip also opens the connection, so it isn't counted
      const times = [];
      for (let i = 1; i <= 4 && alive.current; i++) {
        const ms = await ping();
        times.push(ms);
        say(<p>reply {i} from ethan-gw: {ms} ms</p>);
        await wait(250);
      }
      say(<p className="good">4 sent, 4 received. Average {Math.round(times.reduce((a, b) => a + b) / times.length)} ms there and back.</p>);
    },
    traceroute: async () => {
      say(<p>Tracing the route to ethan, from 2019 to now:</p>);
      const hops = [...JOBS].sort((a, b) => parseInt(a.dates) - parseInt(b.dates));
      for (const [i, j] of hops.entries()) { await wait(420); say(<Entry title={`${i + 1}  ${parseInt(j.dates)}  ${j.role}`} note={`${j.company}, ${j.location}`} />); }
      await wait(420);
      say(<Entry title={`${hops.length + 1}  now   Gresham, Oregon`} />);
      say(<p className="good">Destination reached. Next hop could be you: type contact</p>);
    },
    contact: () => say(<p>Email me: <a href={`mailto:${EMAIL}`}>{EMAIL}</a></p>),
    open: (arg) => {
      const page = arg && Object.keys(PAGES).find((name) => name.startsWith(arg.replace(/\s+/g, "-")));
      if (!page) return say(<p>Pages: {Object.keys(PAGES).filter((name) => name !== "home").join(", ")}</p>);
      box.current.close();
      if (PAGES[page] !== pathname) go(PAGES[page]);
    },
    fireworks: async () => {
      say(<p className="good">Look up.</p>);
      for (let i = 0; i < 6 && alive.current; i++) { sky.current.launch(0.15 + Math.random() * 0.7, 0.18 + Math.random() * 0.3); await wait(300); }
    },
    clear: () => setRows([]),
    exit: () => box.current.close(),
  };

  async function submit(text) {
    const typed = text.trim();
    if (!typed || busy.current) return;
    setLine("");
    history.current.push(typed); at.current = history.current.length;
    say(<p className="typed"><span>guest@ethan-gw&gt;</span> {typed}</p>);
    if (typed === "?") return run.help();
    if (/^sudo\b/i.test(typed)) return say(<p>Nice try. Only Ethan has sudo here.</p>);
    if (/^conf/i.test(typed)) return say(<p>You have read-only access. The network works, so nobody touches it.</p>);
    const { name, hits, arg } = match(typed);
    const more = NAMES.filter((n) => n.includes(" ") && n.split(" ")[0].startsWith(typed.toLowerCase()));
    if (!name && !hits.length && more.length) return say(<p>Show what? Try: {more.join(", ")}</p>);
    if (!name) return say(<p className="bad">{hits.length > 1 ? `Ambiguous command. Did you mean: ${hits.join(", ")}?` : "Unknown command. Type help to see what works."}</p>);
    busy.current = true; setRunning(true);
    try { await run[name](arg); } catch (e) { say(<p className="bad">{e.message}</p>); }
    busy.current = false; if (alive.current) setRunning(false);
  }

  function onKeyDown(e) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      at.current = Math.max(0, Math.min(history.current.length, at.current + (e.key === "ArrowUp" ? -1 : 1)));
      setLine(history.current[at.current] ?? "");
    } else if (e.key === "Tab" && !e.shiftKey && line.trim()) {
      const name = NAMES.filter((n) => n.startsWith(line.trimStart().toLowerCase()));
      const best = match(line).name ?? (name.length === 1 ? name[0] : null);
      if (best && best !== line.trim()) { e.preventDefault(); setLine(best); } // otherwise Tab moves on as usual
    }
  }

  return (
    <dialog className="term night" ref={box} tabIndex={-1} aria-label="Terminal" onClose={onClose}
      onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
      <div className="screen">
        <canvas ref={canvas} aria-hidden="true" />
        <header><span>guest@ethan-gw</span><button onClick={() => box.current.close()} aria-label="Close terminal"><X size={20} aria-hidden /></button></header>
        <div className="out" role="log" tabIndex={0} aria-label="Terminal output">{rows}<div ref={end} /></div>
        <div className="chips">{CHIPS.map((c) => <button key={c} disabled={running} onClick={() => submit(c)}>{c}</button>)}</div>
        <form onSubmit={(e) => { e.preventDefault(); submit(line); }}>
          <label htmlFor="cmd">&gt;<span className="sr">Command</span></label>
          <input id="cmd" ref={input} value={line} onChange={(e) => setLine(e.target.value)} onKeyDown={onKeyDown}
            autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" placeholder="show projects" />
        </form>
      </div>
    </dialog>
  );
}
