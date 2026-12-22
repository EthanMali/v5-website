// Real-looking fireworks on a transparent canvas: shells climb, flash, and burst into
// sparks with drag and gravity. Trails come from fading the last frame instead of clearing it.
const HUES = [[8, 45], [44, 44], [205, 190], [330, 285], [130, 50], [265, 200], [20, 48]];
const STYLES = ["peony", "peony", "willow", "ring", "crackle"];
const STEP = 1000 / 60;
const DRAG = 0.962;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export function createFireworks(canvas) {
  const g = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let shells = [], sparks = [], flashes = [];
  let frame = 0, last = 0, quiet = 0, timer = 0;

  const unit = () => canvas.width / Math.max(1, canvas.clientWidth);
  const reach = () => Math.min(canvas.width * 0.42, canvas.height * 0.42);
  const gravity = () => canvas.height * 0.00011;

  function resize() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
  }

  function burst(x, y) {
    const style = pick(STYLES);
    const [hue, tipHue] = style === "willow" ? [42, 36] : pick(HUES);
    const size = reach() * rand(0.75, 1.05);
    const count = style === "ring" ? 64 : style === "willow" ? 110 : 150;
    const tilt = rand(0.35, 0.8), spin = rand(0, 3);
    flashes.push({ x, y, size: size * 0.9, hue, life: 1 });
    for (let i = 0; i < count; i++) {
      let dx, dy;
      if (style === "ring") {
        const a = (i / count) * Math.PI * 2;
        const ex = Math.cos(a), ey = Math.sin(a) * tilt;
        dx = ex * Math.cos(spin) - ey * Math.sin(spin);
        dy = ex * Math.sin(spin) + ey * Math.cos(spin);
      } else {
        // An even sphere seen from the ground, so the edge is crisp and the middle is full.
        const z = rand(-1, 1), a = rand(0, Math.PI * 2), r = Math.sqrt(1 - z * z);
        dx = Math.cos(a) * r; dy = Math.sin(a) * r;
      }
      const speed = size * (1 - DRAG) * rand(0.9, 1.06);
      sparks.push({
        x, y, vx: dx * speed, vy: dy * speed, life: 1,
        fade: 1 / (style === "willow" ? rand(120, 170) : rand(60, 100)),
        fall: style === "willow" ? 1.5 : 1,
        hue: i % 3 ? hue : tipHue, width: rand(0.9, 1.7), crackle: style === "crackle",
      });
    }
    // The core: a smaller, paler burst inside the big one.
    if (style === "peony") for (let i = 0; i < 45; i++) {
      const a = rand(0, Math.PI * 2), speed = size * (1 - DRAG) * rand(0.1, 0.42);
      sparks.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: 1, fade: 1 / rand(45, 70), fall: 1, hue: tipHue, width: 1.1, pale: true });
    }
  }

  function step() {
    const u = unit(), pull = gravity();
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = "rgba(0,0,0,0.16)";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round";
    const streak = (x1, y1, x2, y2, width, color) => {
      g.strokeStyle = color; g.lineWidth = width * u;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    };

    shells = shells.filter((s) => {
      const px = s.x, py = s.y;
      s.t += 1 / s.steps;
      const ease = 1 - (1 - Math.min(1, s.t)) ** 2;
      s.x = s.x0 + (s.x1 - s.x0) * ease + Math.sin(s.t * 26) * u * 0.7;
      s.y = s.y0 + (s.y1 - s.y0) * ease;
      streak(px, py, s.x, s.y, 2.2, "hsla(42,100%,78%,0.95)");
      if (Math.random() < 0.7) sparks.push({ x: s.x, y: s.y, vx: rand(-0.35, 0.35) * u, vy: rand(0.2, 1) * u, life: 0.6, fade: 1 / rand(30, 60), fall: 1, hue: 38, width: 0.7 });
      if (s.t < 1) return true;
      burst(s.x1, s.y1);
      return false;
    });

    flashes = flashes.filter((f) => {
      const glow = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.size);
      glow.addColorStop(0, `hsla(${f.hue},100%,88%,${0.3 * f.life})`);
      glow.addColorStop(0.25, `hsla(${f.hue},100%,65%,${0.09 * f.life})`);
      glow.addColorStop(1, `hsla(${f.hue},100%,50%,0)`);
      g.fillStyle = glow;
      g.fillRect(f.x - f.size, f.y - f.size, f.size * 2, f.size * 2);
      return (f.life -= 0.11) > 0;
    });

    const pops = [];
    const glowing = sparks.length < 700; // skip the soft halo when the sky is packed
    sparks = sparks.filter((s) => {
      const px = s.x, py = s.y;
      s.vx *= DRAG; s.vy = s.vy * DRAG + pull * s.fall;
      s.x += s.vx; s.y += s.vy;
      s.life -= s.fade;
      if (s.life <= 0) {
        if (s.crackle && Math.random() < 0.6) pops.push(s);
        return false;
      }
      // White hot at first, then its colour, then it flickers out.
      const light = s.pale ? 85 : 58 + 38 * Math.max(0, (s.life - 0.78) / 0.22);
      const alpha = Math.min(1, s.life * 1.7) * (s.life < 0.35 ? rand(0.25, 1) : 1);
      if (glowing && s.life > 0.3) streak(px, py, s.x, s.y, s.width * 3.6, `hsla(${s.hue},100%,55%,${alpha * 0.13})`);
      streak(px, py, s.x, s.y, s.width, `hsla(${s.hue},100%,${light}%,${alpha})`);
      return true;
    });
    for (const p of pops) for (let i = 0; i < 4; i++) {
      const a = rand(0, Math.PI * 2), v = rand(0.6, 2) * u;
      sparks.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5, fade: 1 / rand(14, 30), fall: 0.5, hue: 48, width: 0.9, pale: true });
    }
  }

  function loop(now) {
    // Fixed 60 steps a second, so a 120 Hz screen doesn't run them at double speed.
    // A frame can be stamped slightly before launch() ran, so never let this go below zero.
    let steps = Math.max(0, Math.min(3, Math.floor((now - last) / STEP)));
    if (steps) last = steps === 3 ? now : last + steps * STEP;
    for (; steps > 0; steps--) {
      step();
      quiet = shells.length || sparks.length || flashes.length ? 0 : quiet + 1;
    }
    if (quiet > 50) {
      g.clearRect(0, 0, canvas.width, canvas.height);
      frame = 0;
    } else frame = requestAnimationFrame(loop);
  }

  /** Send one up. x and y run 0 to 1 across the canvas. */
  function launch(x, y) {
    if (!canvas.width || shells.length > 9 || sparks.length > 1800) return;
    // On wide screens keep to the right, clear of the countdown.
    const wide = canvas.clientWidth > 800;
    const tx = (x ?? (wide ? rand(0.6, 0.88) : rand(0.2, 0.8))) * canvas.width;
    const ty = (y ?? rand(0.2, 0.45)) * canvas.height;
    if (still) { // one held burst, no movement
      g.clearRect(0, 0, canvas.width, canvas.height);
      burst(tx, ty);
      for (let i = 0; i < 30; i++) step();
      shells = []; sparks = []; flashes = [];
      clearTimeout(timer);
      timer = setTimeout(() => g.clearRect(0, 0, canvas.width, canvas.height), 2500);
      return;
    }
    const x0 = tx + rand(-0.06, 0.06) * canvas.width, y0 = canvas.height;
    shells.push({ x0, y0, x: x0, y: y0, x1: tx, y1: ty, t: 0, steps: rand(42, 58) });
    quiet = 0;
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(loop); }
  }

  resize();
  const watch = new ResizeObserver(resize);
  watch.observe(canvas);
  return { launch, stop() { watch.disconnect(); cancelAnimationFrame(frame); clearTimeout(timer); } };
}
