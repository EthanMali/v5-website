import { useEffect, useState } from "react";
import { Topology, TopologyNarrow } from "./Topology.jsx";
import { ping } from "./lib.js";

const REPAIR = 7000;

/** The home page network. Pull a cable and its link drops; leave it alone and it gets fixed, which is the point. */
export function Strengths({ items }) {
  const [active, setActive] = useState(-1);
  const [down, setDown] = useState([]);
  const [said, setSaid] = useState("");
  const [ms, setMs] = useState(null);

  useEffect(() => {
    let live = true;
    (async () => {
      await ping(); // opens the connection
      const times = [await ping(), await ping(), await ping()].sort((a, b) => a - b);
      if (live) setMs(times[1]);
    })().catch(() => {});
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!down.length) return;
    const fix = setTimeout(() => { setSaid(down.length > 1 ? "Found it, fixed it. All links are up." : `${items[down[0]][0]} is back up. Fixing things is what I do.`); setDown([]); }, REPAIR);
    return () => clearTimeout(fix);
  }, [down, items]);

  const toggle = (i) => {
    const next = down.includes(i) ? down.filter((x) => x !== i) : [...down, i];
    setDown(next);
    setSaid(!next.length ? "All links are up. Nice work."
      : next.length === items.length ? "Total outage. Give me a second."
      : next.includes(i) ? `${items[i][0]} is down. I'm on it.` : `${items[i][0]} is back up.`);
  };
  const pull = () => {
    const up = items.map((_, i) => i).filter((i) => !down.includes(i));
    toggle(up[Math.floor(Math.random() * up.length)]);
  };
  const cables = { active, down, onToggle: toggle, onHover: setActive };

  return (
    <div>
      <div className="strengths">
        <Topology {...cables} /><TopologyNarrow {...cables} />
        <ol aria-label="What I bring">
          {items.map(([name, copy], i) => (
            <li key={name} className={down.includes(i) ? "down" : ""} onPointerEnter={() => setActive(i)} onPointerLeave={() => setActive(-1)}>
              <strong>{name}</strong><span>{copy}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="netbar">
        <p role="status">{said || "All links are up. Go ahead, pull a cable."}</p>
        {down.length < items.length
          ? <button className="text" onClick={pull}>Pull a cable</button>
          : <button className="text" onClick={() => { setDown([]); setSaid("All links are up. Nice work."); }}>Plug them back in</button>}
        <p className="rtt">{ms !== null && <>You're <b>{ms} ms</b> from my server</>}</p>
      </div>
    </div>
  );
}
