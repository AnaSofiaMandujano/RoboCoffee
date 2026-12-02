// Café floor map: the robot's real fixed linear route Base → T1 (1 m) → T2 (2 m) → T3 (3 m).
// Optional live robot marker from the robot's pose x [m] (real data, customer and admin pages).
import type { CafeTable } from "../types";

const W = 360, H = 130, X0 = 46, X1 = 330, Y = 62, MAX_M = 3;
const px = (m: number) => X0 + (Math.max(0, Math.min(MAX_M, m)) / MAX_M) * (X1 - X0);

export default function FloorMap({ tables, selected, robotX, onSelect }: {
  tables: CafeTable[]; selected?: number | null; robotX?: number | null; onSelect?: (n: number) => void;
}) {
  const route = tables.filter((t) => t.deliverable && t.distance_m != null);
  const off = tables.filter((t) => !t.deliverable);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="floor-map" role="img" aria-label="Plano del café">
      <rect x="1" y="1" width={W - 2} height={H - 2} rx="16" fill="#fbf9f5" stroke="#e4d6c3" />
      <line x1={X0} x2={px(MAX_M)} y1={Y} y2={Y} stroke="#d9c3a1" strokeWidth="4" strokeDasharray="1 9" strokeLinecap="round" />
      <g>
        <rect x={X0 - 24} y={Y - 16} width="32" height="32" rx="8" fill="#4a3319" />
        <text x={X0 - 8} y={Y + 32} textAnchor="middle" fontSize="11" fill="#6b4a2a" fontWeight="600">Base</text>
      </g>
      {route.map((t) => {
        const x = px(t.distance_m!), on = selected === t.number, free = t.available;
        return (
          <g key={t.number} className={onSelect && free ? "fm-click" : undefined}
             onClick={() => onSelect && free && onSelect(t.number)}>
            <circle cx={x} cy={Y} r={on ? 19 : 16} fill={on ? "#465a41" : free ? "#e2ebe0" : "#e4d6c3"}
                    stroke={on ? "#c7d6c3" : free ? "#a3b899" : "#d9c3a1"} strokeWidth={on ? 5 : 2} />
            <text x={x} y={Y + 4.5} textAnchor="middle" fontSize="12.5" fontWeight="700" fill={on ? "#fff" : free ? "#354331" : "#8c6239"}>
              T{t.number}
            </text>
            <text x={x} y={Y + 34} textAnchor="middle" fontSize="10" fill="#8c6239">{t.distance_m} m</text>
          </g>
        );
      })}
      {off.map((t, i) => (
        <g key={t.number}>
          <circle cx={px(1.5) + i * 50} cy={Y + 52} r="11" fill="#f2ece1" stroke="#d9c3a1" />
          <text x={px(1.5) + i * 50} y={Y + 56} textAnchor="middle" fontSize="9.5" fill="#8c6239">T{t.number}</text>
          <text x={px(1.5) + i * 50 + 16} y={Y + 56} fontSize="9.5" fill="#b8976c">sin ruta</text>
        </g>
      ))}
      {robotX != null && (
        <g className="fm-robot" style={{ transform: `translateX(${px(Math.abs(robotX)) - X0}px)` }}>
          <rect x={X0 - 11} y={Y - 41} width="22" height="17" rx="5" fill="#5a7353" />
          <circle cx={X0 - 5} cy={Y - 32.5} r="2" fill="#fff" /><circle cx={X0 + 5} cy={Y - 32.5} r="2" fill="#fff" />
          <path d={`M${X0} ${Y - 24}v6`} stroke="#5a7353" strokeWidth="2" />
        </g>
      )}
    </svg>
  );
}
