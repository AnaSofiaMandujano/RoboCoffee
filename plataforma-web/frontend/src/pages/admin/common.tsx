// Shared admin pieces.
import type { ReactNode } from "react";
import Icon from "../../components/Icon";
import { incidentLabel, statusLabel, statusTone } from "../../i18n/labels";
import type { Catalog, Order } from "../../types";

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <header className="page-head split">
      <div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
      {children && <div className="head-actions">{children}</div>}
    </header>
  );
}

export function Stat({ label, value, hint, tone, icon, testid }: {
  label: string; value: ReactNode; hint?: ReactNode; tone?: "ok" | "bad" | "warn"; icon?: string; testid?: string;
}) {
  return (
    <div className="stat" data-testid={testid}>
      <span className="stat-label">{icon && <Icon name={icon} size={15} />} {label}</span>
      <strong className={`stat-value ${tone ?? ""} ${typeof value === "string" && value.length > 14 ? "long" : ""}`}>{value}</strong>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export const productName = (catalog: Catalog | null, code: string) =>
  catalog?.products.find((p) => p.code === code)?.name ?? code;

/** Local-day test (this PC's clock/time zone, same as the CSV). */
export function isToday(iso: string, now: number): boolean {
  const d = new Date(iso), n = new Date(now);
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}

export type Range = "today" | "7d" | "all";
export function inRange(iso: string, range: Range, now: number): boolean {
  if (range === "all") return true;
  if (range === "today") return isToday(iso, now);
  return now - Date.parse(iso) <= 7 * 86400_000;
}
export function RangePicker({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div className="seg" role="group" aria-label="Periodo" data-testid="range">
      {([["today", "Hoy"], ["7d", "7 días"], ["all", "Todo"]] as const).map(([k, l]) => (
        <button key={k} className={value === k ? "on" : ""} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

export function StatusPill({ s }: { s: string }) {
  return <span className={`pill ${statusTone(s)}`} title={s}>{statusLabel(s)}</span>;
}

export function IncidentPill({ o }: { o: Order }) {
  if (!o.incident) return <span className="pill">—</span>;
  const tone = o.incident === "Ninguna" ? "ok" : o.incident === "Navegación" ? "warn" : "bad";
  return <span className={`pill ${tone}`} title={o.incident_cause ?? ""}>{incidentLabel(o.incident)}</span>;
}

/** Order ended without a delivery (robot ERROR / cancelled on the robot / pickup window expired). */
export const isFailed = (o: Order) => !o.delivered_at && (o.status === "NO_ENTREGADO" || o.status === "NO_RECOGIDO");
/** Problem for the KPIs: a recorded incident, or a failed order whose trip hasn't closed yet. */
export const isIncident = (o: Order) => (!!o.incident && o.incident !== "Ninguna") || isFailed(o);
/** The robot is still out on this order's trip (also for failed orders until the robot is back). */
export const isActive = (o: Order) => !o.returned_at && o.status !== "CANCELADA" && o.status !== "RECHAZADA";
/** Order still on its way to the customer (what "en curso" means): dispatched, not delivered, not failed. */
export const isInProgress = (o: Order) => !!o.dispatched_at && !o.delivered_at && !isFailed(o) && isActive(o);
