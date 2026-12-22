import { useCallback, useEffect, useRef } from "react";
import { Shell } from "./Shell.jsx";
import { HOPS, midnight, newYear, short, split } from "./newyear.js";
import { useNow } from "./useNow.js";

const COLORS = ["#ffffff", "#ff8379", "#ffd166", "#7cc4ff"];

/** Fireworks drawn as a broadcast: one node, a ring of neighbours, then theirs. */
function useBroadcast(canvasRef) {
  const bursts = useRef([]);
  const frame = useRef(0);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const now = performance.now();
    g.clearRect(0, 0, canvas.width, canvas.height);
    bursts.current = bursts.current.filter((b) => now - b.born < 2600);
    for (const b of bursts.current) {
      const t = still ? 0.5 : (now - b.born) / 2600;
      const first = 1 - (1 - Math.min(1, t / 0.35)) ** 3;
      const second = 1 - (1 - Math.min(1, Math.max(0, (t - 0.22) / 0.4))) ** 3;
      const drop = still ? 0 : t * t * b.size * 0.5;
      g.globalAlpha = Math.min(1, (1 - t) * 1.8);
      g.strokeStyle = g.fillStyle = b.color;
      g.lineWidth = b.unit;
      const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r * b.unit, 0, 7); g.fill(); };
      const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
      dot(b.x, b.y, 3);
      for (const arm of b.arms) {
        const x = b.x + Math.cos(arm.angle) * arm.length * first;
        const y = b.y + Math.sin(arm.angle) * arm.length * first + drop * 0.5;
        line(b.x, b.y, x, y);
        dot(x, y, 2.6);
        if (second > 0) for (const twig of arm.twigs) {
          const tx = x + Math.cos(twig.angle) * twig.length * second;
          const ty = y + Math.sin(twig.angle) * twig.length * second + drop;
          line(x, y, tx, ty);
          dot(tx, ty, 1.8);
        }
      }
    }
    g.globalAlpha = 1;
    frame.current = bursts.current.length ? requestAnimationFrame(draw) : 0;
  }, [canvasRef]);

  const fire = useCallback((fx = 0.15 + Math.random() * 0.7, fy = 0.15 + Math.random() * 0.45) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = Math.min(canvas.width, canvas.height * 1.4) * (0.16 + Math.random() * 0.1);
    const count = 7 + Math.floor(Math.random() * 4);
    const spin = Math.random() * 7;
    bursts.current.push({
      x: fx * canvas.width, y: fy * canvas.height, size, unit: devicePixelRatio, born: performance.now(),
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      arms: Array.from({ length: count }, (_, i) => {
        const angle = spin + (i / count) * Math.PI * 2;
        return { angle, length: size * (0.55 + Math.random() * 0.25),
          twigs: [-0.55, 0, 0.55].map((o) => ({ angle: angle + o, length: size * (0.3 + Math.random() * 0.2) })) };
      }),
    });
    if (!frame.current) frame.current = requestAnimationFrame(draw);
  }, [canvasRef, draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const size = () => {
      canvas.width = canvas.clientWidth * devicePixelRatio;
      canvas.height = canvas.clientHeight * devicePixelRatio;
    };
    size();
    const fit = new ResizeObserver(size);
    fit.observe(canvas);
    return () => { fit.disconnect(); cancelAnimationFrame(frame.current); frame.current = 0; };
  }, [canvasRef]);
  return fire;
}

export default function NewYear() {
  const canvas = useRef(null);
  const fire = useBroadcast(canvas);
  const now = useNow();
  const year = newYear(now);
  const left = midnight(year) - now;
  const reached = HOPS.filter(([, offset]) => midnight(year, offset) <= now).length;
  const party = left <= 0;

  const before = useRef(reached);
  useEffect(() => {
    if (reached > before.current) for (let i = 0; i < 5; i++) setTimeout(fire, i * 260);
    before.current = reached;
  }, [reached, fire]);
  useEffect(() => {
    const first = setTimeout(fire, 500, 0.8, 0.35);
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
          <button className="btn solid" onClick={() => { for (let i = 0; i < 3; i++) setTimeout(fire, i * 220); }}>Broadcast fireworks</button>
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
