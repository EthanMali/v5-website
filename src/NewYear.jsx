import { useCallback, useEffect, useRef } from "react";
import { Shell } from "./Shell.jsx";
import { HOPS, midnight, newYear, short, split } from "./newyear.js";
import { createFireworks } from "./fireworks.js";
import { useNow } from "./useNow.js";

function useFireworks(canvasRef) {
  const show = useRef(null);
  useEffect(() => {
    show.current = createFireworks(canvasRef.current);
    return () => show.current.stop();
  }, [canvasRef]);
  return useCallback((x, y) => show.current?.launch(x, y), []);
}

export default function NewYear() {
  const canvas = useRef(null);
  const fire = useFireworks(canvas);
  const now = useNow();
  const year = newYear(now);
  const left = midnight(year) - now;
  const reached = HOPS.filter(([, offset]) => midnight(year, offset) <= now).length;
  const party = left <= 0;

  const before = useRef(reached);
  useEffect(() => {
    if (reached > before.current) for (let i = 0; i < 5; i++) setTimeout(fire, i * 330);
    before.current = reached;
  }, [reached, fire]);
  useEffect(() => {
    const first = setTimeout(fire, 400);
    if (!party || matchMedia("(prefers-reduced-motion: reduce)").matches) return () => clearTimeout(first);
    const show = setInterval(fire, 1400);
    return () => { clearTimeout(first); clearInterval(show); };
  }, [party, fire]);

  const { days, hours, minutes, seconds } = split(left);
  const next = HOPS[reached];
  const tap = (e) => {
    const box = canvas.current.getBoundingClientRect();
    fire((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
  };

  return (
    <Shell className="night">
      <section className="launch" onPointerDown={(e) => { if (!e.target.closest("button")) tap(e); }}>
        <canvas ref={canvas} aria-hidden="true" />
        <div>
          <h1>{party ? `${year} is up.` : `Routing to ${year}`}</h1>
          {party ? <p className="lead">Happy New Year! Midnight made every hop on the list.</p> : (
            <div className="clock" role="timer" aria-label={`${days} days, ${hours} hours and ${minutes} minutes until ${year} in Gresham`}>
              {[[days, "days"], [hours, "hours"], [minutes, "min"], [seconds, "sec"]].map(([n, unit]) => (
                <span key={unit}><b>{String(n).padStart(2, "0")}</b>{unit}</span>
              ))}
            </div>
          )}
          <button className="btn solid" onClick={() => { for (let i = 0; i < 5; i++) setTimeout(fire, i * 330); }}>Launch fireworks</button>
        </div>
      </section>

      <section className="trace">
        <div className="head">
          <h2>Midnight, hop by hop</h2>
          <p>{party ? `All ${HOPS.length} hops reached.` : reached ? `${reached} of ${HOPS.length} hops reached. Next up: ${next[0]}.` : `The new year starts in ${next[0]} and takes 22 hours to reach me in Gresham.`}</p>
        </div>
        <ol className="hops">
          {HOPS.map(([place, offset, note], i) => {
            const wait = midnight(year, offset) - now;
            return (
              <li key={place} className={wait <= 0 ? "up" : i === reached ? "next" : ""}>
                <span className="num">{i + 1}</span>
                <span>{place}{note && <small>{note}</small>}</span>
                <span className="eta">{wait <= 0 ? `It's ${year}` : short(wait)}</span>
              </li>
            );
          })}
        </ol>
      </section>
    </Shell>
  );
}
