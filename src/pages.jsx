import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Cable, Code2, Hammer, Languages, Mail, MapPin, Network, Server, Users } from "lucide-react";
import { EMAIL, Shell, YEAR } from "./Shell.jsx";
import { Topology, TopologyNarrow } from "./Topology.jsx";
import { list, photo, useApi } from "./lib.js";
import { NewYearStrip } from "./NewYearStrip.jsx";

const STRENGTHS = [
  ["Technical curiosity", "Learning fast and going deeper than the surface."],
  ["Practical problem-solving", "Moving from diagnosis to a working result."],
  ["Ownership", "Planning, documenting, and finishing the job."],
  ["People skills", "Communicating clearly and helping teams improve."],
];
const DIRECTIONS = [
  [Hammer, "Hands-on work", "Installation, electrical support, cabling, repairs, and the practical work behind a finished result.", "/projects", "See field projects"],
  [Network, "Technical systems", "Networks, live production, troubleshooting, equipment, and infrastructure that people depend on.", "/experience", "See experience"],
  [Code2, "Digital projects", "Websites, business tools, full-stack products, automation, and ideas turned into useful software.", "/projects", "View projects"],
  [Users, "Leadership", "Team coordination, training, planning, communication, and steady execution in live environments.", "/experience", "Read background"],
];
const BUSINESSES = [
  { Icon: Languages, name: "Babel", kind: "Live translation for churches", site: "https://babeltranslation.org",
    summary: "Translates a sermon while it's being preached. Everyone picks from 120+ languages on their own phone, then listens to a natural voice or reads captions. No app and no headsets." },
  { Icon: Server, name: "NextGen IT Supply", kind: "Networking equipment", site: "https://nextgenitsupply.com",
    summary: "Networking hardware, fiber, optics and cabling, with sourcing for special orders and quotes. Ships across the US, with emergency local delivery in parts of the Portland metro area." },
];
const JOBS = [
  { dates: "2022 - 2026", role: "Network Engineer", company: "House of God Ministry", location: "Springfield, MO",
    detail: "Designed, configured, and maintained routers, switches, firewalls, wired networks, and wireless infrastructure. Monitored performance, solved connectivity issues, documented systems, and planned upgrades.",
    tags: ["Infrastructure", "Troubleshooting", "Documentation"] },
  { dates: "2019 - 2026", role: "Live Video Production Team Lead", company: "HG Ministry", location: "Springfield, MO",
    detail: "Led weekly production operations, coordinated people and resources, trained new team members, and improved repeatable workflows in a live technical environment.",
    tags: ["Leadership", "Training", "Live production"] },
  { dates: "2025 - 2026", role: "Electrical Apprentice", company: "Century Electric LLC", location: "Springfield, MO",
    detail: "Supported electrical installations and repairs, prepared conductors and terminations, maintained tools, and worked safely alongside field crews.",
    tags: ["Field work", "Installation", "Safety"] },
];

export function Home() {
  const [active, setActive] = useState(-1);
  return (
    <Shell>
      <NewYearStrip />
      <section className="hero">
        <div>
          <p className="meta">Gresham, Oregon / Portfolio / {YEAR}</p>
          <h1>I make things <em>work.</em></h1>
          <p className="lead">I'm Ethan - a developer, technician, hands-on builder, and team lead. I like learning how things work, fixing what doesn't, and leaving every project better than I found it.</p>
          <div className="actions">
            <a className="btn solid" href="#work">Explore my work</a>
            <Link className="btn" to="/projects">See my projects</Link>
          </div>
        </div>
        <div className="strengths">
          <Topology active={active} /><TopologyNarrow active={active} />
          <ol aria-label="What I bring">
            {STRENGTHS.map(([name, copy], i) => (
              <li key={name} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(-1)}>
                <strong>{name}</strong><span>{copy}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section" id="work">
        <div className="head">
          <h2>More than one kind of builder.</h2>
          <p>My portfolio brings together the technical, physical, creative, and leadership work I've done.</p>
        </div>
        <div className="directions">
          {DIRECTIONS.map(([Icon, name, copy, to, label]) => (
            <article key={name}>
              <Icon size={26} strokeWidth={1.5} aria-hidden />
              <h3>{name}</h3>
              <p>{copy}</p>
              <Link to={to}>{label} <ArrowRight size={16} aria-hidden /></Link>
            </article>
          ))}
        </div>
      </section>

      <Contact />
    </Shell>
  );
}

function Contact() {
  return (
    <section className="contact" id="contact">
      <h2>Let's make something work.</h2>
      <div>
        <p>I'm open to technical, hands-on, development, and team opportunities where curiosity and follow-through matter.</p>
        <a className="mail" href={`mailto:${EMAIL}`}><Mail size={18} aria-hidden /> {EMAIL} <ArrowUpRight size={18} aria-hidden /></a>
        <p className="place"><MapPin size={16} aria-hidden /> Gresham, Oregon</p>
      </div>
    </section>
  );
}

const PageHead = ({ title, children }) => (
  <div className="pagehead"><h1>{title}</h1><p>{children}</p></div>
);

export function Experience() {
  const { data } = useApi("/content");
  const added = (data?.experiences ?? []).map((e) => ({ dates: `${e.startDate} - ${e.endDate}`, role: e.role, company: e.company, location: e.location, detail: e.summary, tags: list(e.skills) }));
  return (
    <Shell>
      <PageHead title="Work that shaped how I think.">Different roles, one through-line: learn the system, support the people, and make the outcome stronger.</PageHead>
      <ol className="trunk">
        {[...added, ...JOBS].map((j, i) => (
          <li key={i}>
            <p className="dates">{j.dates}</p>
            <div>
              <h2>{j.role}</h2>
              <p className="where">{j.company}, {j.location}</p>
              <p>{j.detail}</p>
              <ul className="tags">{j.tags.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          </li>
        ))}
      </ol>
      <Contact />
    </Shell>
  );
}

const CARD = "(max-width: 48rem) 92vw, 36rem";
function BeforeAfter({ title, before, after }) {
  const [at, setAt] = useState(50);
  return (
    <div className="compare" style={{ "--at": `${at}%` }}>
      <img {...photo(after, CARD)} loading="lazy" alt={`${title}, after`} />
      <img className="before" {...photo(before, CARD)} loading="lazy" alt={`${title}, before`} />
      <input type="range" min="0" max="100" value={at} onChange={(e) => setAt(e.target.value)} aria-label="Slide between before and after" />
      <span>Before</span><span>After</span>
    </div>
  );
}

const LoadError = ({ error, reload }) => <div className="empty"><h2>This didn't load.</h2><p>{error.message}</p><button className="btn" onClick={reload}>Try again</button></div>;

export function Projects() {
  const { data, error, reload } = useApi("/content");
  return (
    <Shell>
      <PageHead title="Selected things I've made better.">Digital products and documented project work.</PageHead>
      {error && <LoadError error={error} reload={reload} />}
      {data && (data.projects.length ? (
        <div className="projects">
          {data.projects.map((p) => (
            <article key={p.id}>
              {p.beforeImage && p.afterImage ? <BeforeAfter title={p.title} before={p.beforeImage} after={p.afterImage} />
                : (p.afterImage || p.beforeImage) && <img {...photo(p.afterImage ?? p.beforeImage, CARD)} alt={p.title} loading="lazy" />}
              <p className="where">{p.category}</p>
              <h2>{p.title}</h2>
              <p>{p.summary}</p>
              {p.details && <details><summary>Project details</summary><p>{p.details}</p></details>}
            </article>
          ))}
        </div>
      ) : <div className="empty"><Network size={34} strokeWidth={1.3} aria-hidden /><h2>Project archive ready.</h2><p>New work will appear here.</p></div>)}
    </Shell>
  );
}

export function Business() {
  return (
    <Shell>
      <PageHead title="What I offer.">Beyond my own projects, these are the businesses I run. Tell me what you need and I'll get back to you.</PageHead>
      <div className="directions offers">
        {BUSINESSES.map(({ Icon, name, kind, summary, site }) => (
          <article key={name}>
            <Icon size={34} strokeWidth={1.3} aria-hidden />
            <p className="where">{kind}</p>
            <h2>{name}</h2>
            <p>{summary}</p>
            {site && <a href={site}>Visit website <ArrowUpRight size={16} aria-hidden /></a>}
            <a href={`mailto:${EMAIL}?subject=${encodeURIComponent(name)}`}>Ask about {name} <ArrowRight size={16} aria-hidden /></a>
          </article>
        ))}
      </div>
    </Shell>
  );
}

export function HandsOn() {
  const { data, error, reload } = useApi("/hands-on");
  return (
    <Shell>
      <PageHead title="Built, wired, tested.">A record of the work behind the résumé: installations, troubleshooting, repairs, network improvements, production systems, and lessons learned in the field.</PageHead>
      {error && <LoadError error={error} reload={reload} />}
      {data && (data.length ? (
        <div className="log">
          {data.map((e) => (
            <article key={e.id} className={e.image ? "" : "plain"}>
              {e.image && <img {...photo(e.image, CARD)} alt={e.title} loading="lazy" />}
              <div>
                <p className="where">{e.category}, {e.workDate}</p>
                <h2>{e.title}</h2>
                <p className="place"><MapPin size={15} aria-hidden /> {e.location}</p>
                <p>{e.summary}</p>
                {e.details && <details><summary>What I did</summary><p>{e.details}</p></details>}
                <ul className="tags">{list(e.tools).map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
            </article>
          ))}
        </div>
      ) : <div className="empty"><Cable size={34} strokeWidth={1.3} aria-hidden /><h2>Field log ready.</h2><p>Hands-on work will appear here with photos, tools, dates, and technical notes.</p></div>)}
    </Shell>
  );
}
