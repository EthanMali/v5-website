// Router, switch, four hosts. Each run ends level with its line in the list beside it.
const RUNS = [
  "M186 182H206V50H300",
  "M186 194H232V150H300",
  "M186 206H232V250H300",
  "M186 218H206V350H300",
];

export function Topology({ active, down, onToggle, onHover }) {
  return (
    <svg className="topology" viewBox="0 0 300 400" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <g className="ink">
        <path d="M0 200H28M84 200H128" />
        <circle cx="56" cy="200" r="28" />
        <path d="M56 194V180m-5 5 5-5 5 5M56 206v14m-5-5 5 5 5-5M36 200h13m-5-5 5 5-5 5M76 200H63m5-5-5 5 5 5" />
        <rect x="128" y="170" width="58" height="60" />
        <path d="M140 188h34m-6-5 6 5-6 5M174 212h-34m6-5-6 5 6 5" />
      </g>
      {RUNS.map((d, i) => (
        <g key={d} className={`run${active === i ? " on" : ""}${down.includes(i) ? " down" : ""}`} onClick={() => onToggle(i)} onPointerEnter={() => onHover(i)} onPointerLeave={() => onHover(-1)}>
          <path className="grab" d={d} />
          <path className="wire" d={d} pathLength="100" />
          <circle className="packet" r="4" style={{ offsetPath: `path("${d}")`, animationDelay: `${i * 1.3}s` }} />
          <rect x="290" y={45 + i * 100} width="10" height="10" />
        </g>
      ))}
    </svg>
  );
}

// The same network, narrowed for phones: router on top of the switch.
const NARROW = ["M40 182H56V50H104", "M40 194H74V150H104", "M40 206H74V250H104", "M40 218H56V350H104"];

export function TopologyNarrow({ active, down, onToggle, onHover }) {
  return (
    <svg className="topology narrow" viewBox="0 0 104 400" aria-hidden="true">
      <circle cx="21" cy="118" r="19" />
      <path d="M21 137V170M21 114v-10m-3 3 3-3 3 3M21 122v10m-3-3 3 3 3-3M7 118h9m-3-3 3 3-3 3M35 118h-9m3-3-3 3 3 3" />
      <rect x="2" y="170" width="38" height="60" />
      <path d="M9 189h24m-5-5 5 5-5 5M33 211H9m5-5-5 5 5 5" />
      {NARROW.map((d, i) => (
        <g key={d} className={`run${active === i ? " on" : ""}${down.includes(i) ? " down" : ""}`} onClick={() => onToggle(i)} onPointerEnter={() => onHover(i)} onPointerLeave={() => onHover(-1)}>
          <path className="grab" d={d} />
          <path className="wire" d={d} pathLength="100" />
          <circle className="packet" r="4" style={{ offsetPath: `path("${d}")`, animationDelay: `${i * 1.3}s` }} />
          <rect x="94" y={45 + i * 100} width="10" height="10" />
        </g>
      ))}
    </svg>
  );
}
