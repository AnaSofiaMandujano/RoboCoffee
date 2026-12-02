// Centro de control (admin home), in the style of the original mockup: one card per module with a live
// badge. Clicking a card opens the module; the top navigation stays available everywhere.
import { money } from "../../api/http";
import Icon from "../../components/Icon";
import { cupLabel, robotLabel } from "../../i18n/labels";
import type { TabKey, TabProps } from "../AdminPage";
import { isFailed, isInProgress, isToday } from "./common";

interface Card { tab: TabKey; icon: string; title: string; text: string; badge: string; tone?: "ok" | "warn" | "bad"; wide?: boolean }

export default function HomeTab({ feed, catalog, now, history, go }: TabProps) {
  const { robot, adapter, scale, tables } = feed;
  const today = history.filter((o) => isToday(o.created_at, now) && o.status !== "CANCELADA" && o.status !== "RECHAZADA");
  const pending = history.filter((o) => !o.dispatched_at && (catalog?.dispatch_from ?? ["PENDIENTE"]).includes(o.status));
  const inProgress = history.filter(isInProgress);
  const revenue = today.reduce((a, o) => a + (catalog?.products.find((p) => p.code === o.product_code)?.price ?? 0), 0);
  const weighed = history.filter((o) => o.load_weight_g != null);
  const inTol = weighed.filter((o) => {
    const p = catalog?.products.find((x) => x.code === o.product_code);
    return p?.nominal_weight_g != null && Math.abs(o.load_weight_g! - p.nominal_weight_g) <= p.tolerance_g;
  }).length;
  const connected = robot?.link === "connected";
  const free = tables ? tables.filter((t) => !t.occupied).length : null;

  // things the operator must act on now (same rules as the rest of the admin)
  const alerts: { text: string; tab: TabKey }[] = [];
  if (robot && !connected) alerts.push({ text: "El robot está desconectado: revisa main_real.py.", tab: "robot" });
  if (robot?.state === "ERROR") alerts.push({ text: "Robot en ERROR: llévalo a la base y reinicia main_real.py.", tab: "live" });
  if (scale && scale.link !== "live") alerts.push({ text: "La báscula no envía lecturas: revisa el HC-05 y scale_bridge.", tab: "system" });
  history.filter((o) => isFailed(o) && now - Date.parse(o.updated_at) < 15 * 60_000).slice(0, 3).forEach((o) =>
    alerts.push({ text: `${o.folio} (Mesa ${o.table_number}) ${o.status === "NO_RECOGIDO" ? "no fue recogido" : "no se entregó"}: entrégalo en el mostrador.`, tab: "log" }));

  const cards: Card[] = [
    { tab: "live", icon: "route", title: "Operación en vivo", wide: true,
      text: "Pedido en curso, robot, vaso y siguiente pedido para despachar.",
      badge: !connected ? "Robot desconectado" : inProgress.length ? `${inProgress.length} en curso · ${robotLabel(robot?.state)}` : robotLabel(robot?.state),
      tone: !connected || robot?.state === "ERROR" ? "bad" : "ok" },
    { tab: "orders", icon: "coffee", title: "Pedidos", text: "Lista en vivo: despachar o cancelar pedidos.",
      badge: pending.length ? `${pending.length} pendiente${pending.length > 1 ? "s" : ""}` : "Sin pendientes", tone: pending.length ? "warn" : undefined },
    { tab: "tables", icon: "table", title: "Mesas", text: "Ocupación en vivo y cambio manual de estado.",
      badge: free != null && tables ? `${free}/${tables.length} libres` : "…" },
    { tab: "quality", icon: "scale", title: "Peso y calidad", text: "Recetas, tolerancias y pesos reales medidos por el adaptador.",
      badge: weighed.length ? `${Math.round((100 * inTol) / weighed.length)} % en tolerancia` : cupLabel(adapter?.state) },
    { tab: "robot", icon: "robot", title: "Estado del robot", text: "Batería, posición, Bluetooth, peso en vivo y transiciones.",
      badge: connected ? `${robot?.battery_v != null ? `${robot.battery_v.toFixed(2)} V · ` : ""}${robotLabel(robot?.state)}` : "Desconectado",
      tone: connected ? (robot?.state === "ERROR" ? "bad" : "ok") : "bad" },
    { tab: "finance", icon: "wallet", title: "Finanzas", text: "Ventas, ingresos por hora y transacciones recientes.",
      badge: `${money(revenue, catalog?.currency)} hoy` },
    { tab: "log", icon: "list", title: "Bitácora de pedidos", text: "Horas reales y pesos de cada pedido (hoja Pedidos, CSV).",
      badge: `${today.length} hoy · CSV` },
    { tab: "sessions", icon: "calendar", title: "Sesiones del robot", text: "Turnos, recargas y tiempo de paro (hoja Robot, CSV).",
      badge: "Hoja Robot" },
  ];

  return (
    <section className="page">
      <header className="page-head">
        <h2>Centro de control</h2>
        <p>Operación del café, telemetría del robot mesero y análisis. Elige un módulo.</p>
      </header>

      {alerts.length > 0 && (
        <div className="alerts" data-testid="alerts">
          {alerts.map((a, i) => (
            <button key={i} className="alert-row" onClick={() => go(a.tab)}>
              <Icon name="alert" size={16} /> <span>{a.text}</span> <Icon name="chevron" size={14} />
            </button>
          ))}
        </div>
      )}

      <div className="hub" data-testid="hub">
        {cards.map((c) => (
          <button key={c.tab} className={`hub-card ${c.wide ? "wide" : ""}`} onClick={() => go(c.tab)} data-testid={`card-${c.tab}`}>
            <div className="hub-top">
              <span className="hub-icon"><Icon name={c.icon} size={22} /></span>
              <span className={`pill ${c.tone ?? ""}`}>{c.badge}</span>
            </div>
            <h3>{c.title}</h3>
            <p>{c.text}</p>
            {c.wide && <span className="hub-go">Abrir <Icon name="chevron" size={14} /></span>}
          </button>
        ))}
      </div>
      <button className="btn ghost small" onClick={() => go("system")} data-testid="link-system">
        <Icon name="info" size={14} /> Diagnóstico del sistema
      </button>
    </section>
  );
}
