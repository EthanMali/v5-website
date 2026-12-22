// The route a packet takes: internet, router, switch, then one of four devices.
// Each run ends level with its line in the list beside it.
const PORTS = [170, 190, 210, 230];
const ROWS = [50, 150, 250, 350];
const BENDS = [204, 228, 228, 204];
const R = 9;
const run = (i) => {
  const from = PORTS[i], to = ROWS[i], x = BENDS[i], s = to > from ? 1 : -1;
  return `H${x - R}Q${x} ${from} ${x} ${from + s * R}V${to - s * R}Q${x} ${to} ${x + R} ${to}H256`;
};
const DEVICES = [
  // laptop, for learning
  <><rect x="260" y="33" width="32" height="24" /><path d="M254 63h44M268 41l-4 4 4 4M284 41l4 4-4 4M278 39l-4 12" /></>,
  // monitor with a trace on it, for diagnosing
  <><rect x="256" y="131" width="42" height="30" /><path d="M277 161v8M267 169h20M261 147h7l4-8 6 15 4-7h10" /></>,
  // rack, for owning it
  <><rect x="258" y="226" width="38" height="48" /><path d="M258 242h38M258 258h38M276 234h14M276 250h14M276 266h14" /><circle cx="266" cy="234" r="1.500" /><circle cx="266" cy="250" r="1.500" /><circle cx="266" cy="266" r="1.500" /></>,
  // two phones, for people
  <><rect x="256" y="332" width="18" height="34" /><rect x="280" y="332" width="18" height="34" /><path d="M262 361h6M286 361h6" /></>,
];

export function Topology({ active }) {
  return (
    <svg className="topology" viewBox="0 0 300 400" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <path d="M60 86V176M84 200H120M148 260V321Q148 330 139 330H78" />
      {ROWS.map((_, i) => <path key={i} className={active === i ? "run on" : "run"} d={`M176 ${PORTS[i]}${run(i)}`} />)}
      {ROWS.map((_, i) => (
        <circle key={i} className="packet" r="4" style={{ offsetPath: `path("M60 84V200H148V${PORTS[i]}${run(i)}")`, animationDelay: `${i * 2}s` }} />
      ))}

      <g className="gear">
        <path d="M40 86a16 16 0 0 1-2-32 23 23 0 0 1 43-6 19 19 0 0 1 2 38z" />
        <circle cx="60" cy="200" r="24" />
        <path d="M60 195v-13m-4 4 4-4 4 4M60 205v13m-4-4 4 4 4-4M42 200h12m-4-4 4 4-4 4M78 200H66m4-4-4 4 4 4" />
        <rect x="120" y="140" width="56" height="120" />
        <path d="M130 156h20m-5-4 5 4-5 4M150 170h-20m5-4-5 4 5 4" />
        {[150, ...PORTS, 250].map((y) => <rect key={y} className={PORTS.includes(y) ? "port up" : "port"} x="164" y={y - 5} width="12" height="10" />)}
        <path d="M44 337h32v-9H44zM60 328v-8M50 313a14 14 0 0 1 20 0M43 305a24 24 0 0 1 34 0" />
      </g>
      <g className="labels">
        <text x="60" y="24">internet</text><text x="60" y="243">router</text><text x="148" y="131">switch</text><text x="60" y="355">wi-fi</text>
      </g>
      {DEVICES.map((art, i) => <g key={i} className={active === i ? "gear device on" : "gear device"} style={{ animationDelay: `${i * 2}s` }}>{art}</g>)}
    </svg>
  );
}
