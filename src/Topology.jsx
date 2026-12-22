// Router, switch, four hosts. Each run ends level with its line in the list beside it.
const RUNS = [
  "M186 182H206V50H300",
  "M186 194H232V150H300",
  "M186 206H232V250H300",
  "M186 218H206V350H300",
];

export function Topology({ active }) {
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
        <g key={d} className={active === i ? "run on" : "run"}>
          <path d={d} />
          <circle className="packet" r="4" style={{ offsetPath: `path("${d}")`, animationDelay: `${i * 1.3}s` }} />
          <rect x="290" y={45 + i * 100} width="10" height="10" />
        </g>
      ))}
    </svg>
  );
}
