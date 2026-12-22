// A plain top-down network diagram. The four devices are the list items below it,
// so each link lands on the middle of a column.
const COLUMNS = [75, 225, 375, 525];

export function Topology({ active }) {
  return (
    <svg className="topology" viewBox="0 0 600 290" aria-hidden="true">
      <path d="M300 58V200" />
      <path className="stem" d="M300 200V290" />
      <g className="fan">
        {COLUMNS.map((x, i) => <path key={x} className={active === i ? "link on" : "link"} d={`M${270 + i * 20} 216L${x} 290`} />)}
        {COLUMNS.map((x, i) => (
          <circle key={x} className="packet" r="4.500" style={{ offsetPath: `path("M300 58V200L${270 + i * 20} 216L${x} 290")`, animationDelay: `${i * 2}s` }} />
        ))}
      </g>
      <g className="gear">
        <path d="M274 60a17 17 0 0 1-2-34 27 27 0 0 1 51-7 21 21 0 0 1 3 41z" />
        <circle cx="300" cy="122" r="25" />
        <rect x="240" y="184" width="120" height="34" />
      </g>
      <path d="M300 117v-14m-4 4 4-4 4 4M300 127v14m-4-4 4 4 4-4M281 122h13m-4-4 4 4-4 4M319 122h-13m4-4-4 4 4 4" />
      <path d="M262 196h34m-5-4 5 4-5 4M338 206h-34m5-4-5 4 5 4" />
      <g className="labels">
        <text x="360" y="45">Internet</text>
        <text x="338" y="119">Router</text><text className="ip" x="338" y="136">10.0.0.1</text>
        <text x="374" y="198">Switch</text><text className="ip" x="374" y="215">10.0.0.2</text>
      </g>
    </svg>
  );
}
