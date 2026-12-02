// Cup detection (AdapterFSM) technical view. Auto-return ON only when ADAPTER_MODE=active (6.1).
import { clockMs } from "../api/http";
import type { AdapterEventRow, AdapterStatus, Order } from "../types";

const STEPS: { states: string[]; label: string }[] = [
  { states: ["EMPTY"], label: "Sin vaso" },
  { states: ["CUP_DETECTED", "CUP_VERIFIED"], label: "Vaso en bandeja" },
  { states: ["IN_TRANSIT"], label: "En camino" },
  { states: ["AT_TABLE"], label: "En la mesa" },
  { states: ["PICKUP_PENDING"], label: "Esperando retiro" },
  { states: ["PICKUP_CONFIRMING"], label: "Vaso retirado" },
  { states: ["PICKUP_CONFIRMED"], label: "Retiro confirmado" },
];
const PROBLEMS: Record<string, string> = {
  NO_DATA: "Sin datos de la báscula: decisiones en pausa",
  SENSOR_FAULT: "Peso imposible: decisiones en pausa",
  CUP_LOST: "Sin vaso en este viaje: no hay retiro automático",
};

function describe(e: AdapterEventRow): string {
  if (e.action === "LOAD_WEIGHT") return `Load weight ${e.value?.toFixed(1)} g`;
  if (e.action === "DELIVERY_WEIGHT") return `Delivery weight ${e.value?.toFixed(1)} g`;
  if (e.action === "PICKUP_CONFIRMED") return "PICKUP CONFIRMED";
  if (e.action === "AUTO_RETURN_SENT") return "AUTO-RETURN: RETIRADO sent";
  if (e.action === "AUTO_RETURN_CANCELLED") return "AUTO-RETURN cancelled";
  if (e.action === "AUTO_RETURN_FAILED") return "AUTO-RETURN failed";
  if (e.action) return `${e.action}`;
  return `${e.from_state ?? "—"} → ${e.to_state}`;
}

export default function AdapterPanel({ adapter, events, orders, now }: {
  adapter: AdapterStatus | null; events: AdapterEventRow[]; orders: Order[]; now: number;
}) {
  if (!adapter) {
    return <div className="card adapter-panel"><strong>Máquina de estados del vaso</strong> <span className="sub">esperando estado…</span></div>;
  }
  const folio = (msgId: number | null, orderId: number | null = null) =>
    orders.find((o) => (orderId != null && o.id === orderId) || (msgId != null && o.robot_msg_id === msgId))?.folio;

  const state = adapter.state;
  const stepIndex = STEPS.findIndex((s) => s.states.includes(state));
  const problem = PROBLEMS[state];

  // current trip, from the recorded events (newest first)
  const tripEvents = adapter.trip_order != null ? events.filter((e) => e.robot_msg_id === adapter.trip_order) : [];
  const load = events.find((e) => e.action === "LOAD_WEIGHT");
  const delivery = tripEvents.find((e) => e.action === "DELIVERY_WEIGHT");
  const removalSince = state === "PICKUP_CONFIRMING" ? events.find((e) => e.to_state === "PICKUP_CONFIRMING" && !e.action) : undefined;
  const waiting = state === "PICKUP_PENDING" && adapter.pickup_pending_since != null;
  const waitedS = waiting ? Math.max(0, now / 1000 - adapter.pickup_pending_since!) : 0;
  const lastConfirmed = events.find((e) => e.action === "PICKUP_CONFIRMED");
  const lastProblem = events.find((e) => e.action === "PICKUP_BLOCKED" || e.action === "INCIDENT");
  const c = adapter.counters;

  return (
    <div className="card adapter-panel" data-testid="adapter-panel">
      <div className="adapter-head">
        <strong>Máquina de estados del vaso</strong>
        {adapter.mode === "off" ? (
          <span className="mode-badge off" data-testid="adapter-mode">Detección de retiro: APAGADA</span>
        ) : (
          <>
            <span className="mode-badge on" data-testid="adapter-mode">Detección de retiro: activa</span>
            {adapter.auto_return ? (
              <span className="mode-badge auto" data-testid="auto-return-badge">
                Regreso automático: ACTIVADO · RETIRADO {adapter.return_grace_s} s después de confirmar el retiro</span>
            ) : (
              <span className="mode-badge manual" data-testid="auto-return-badge">
                Regreso automático: DESACTIVADO · el robot regresa por su tiempo de espera (t_entrega) o con el botón manual</span>
            )}
          </>
        )}
      </div>

      <ol className="steps" data-testid="adapter-steps">
        {STEPS.map((s, i) => (
          <li key={s.label} className={i === stepIndex ? "current" : i < stepIndex ? "done" : ""}>{s.label}</li>
        ))}
      </ol>
      <div className="adapter-state">
        Estado <strong data-testid="adapter-state">{state}</strong>
        {problem && <span className="note bad"> · {problem}</span>}
        {removalSince && (
          <span> · vaso fuera desde hace {((now - Date.parse(removalSince.at)) / 1000).toFixed(1)} s
            (se confirma tras {adapter.config.min_frames} lecturas bajo {adapter.config.m_off} g, ≥ {adapter.config.t_confirm} s)</span>
        )}
        {waiting && (
          <span data-testid="pickup-wait">
            {" "}· esperando {waitedS.toFixed(0)} s (el --entrega del robot decide cuánto espera)
          </span>
        )}
      </div>

      <div className="robot-grid" style={{ marginTop: 12 }}>
        <div><small>Viaje</small><strong>{adapter.trip_order != null ? folio(adapter.trip_order) ?? adapter.trip_order : "—"}</strong>
          <small>robot {adapter.robot_state ?? "desconocido"}</small></div>
        <div><small>Peso de carga (base)</small><strong>{load ? `${load.value?.toFixed(1)} g` : "—"}</strong>
          <small>{load ? clockMs(load.at) : ""}</small></div>
        <div><small>Peso de entrega (mesa)</small><strong>{delivery ? `${delivery.value?.toFixed(1)} g` : "—"}</strong>
          <small>{delivery ? clockMs(delivery.at) : ""}</small></div>
        <div><small>Vaso visto en la mesa</small><strong>{adapter.armed ? "sí" : "no"}</strong></div>
        <div><small>Contadores</small>
          <span>{c.pickups_confirmed ?? 0} confirmados · {c.pickups_blocked ?? 0} bloqueados · {c.incidents ?? 0} incidencias</span>
          <small>lecturas usadas {c.readings_fed ?? 0}{c.readings_not_fed ? ` · descartadas ${c.readings_not_fed}` : ""}</small></div>
      </div>

      {lastConfirmed && (
        <div className="shadow-decision" data-testid="shadow-decision">
          <strong>Retiro confirmado a las {clockMs(lastConfirmed.at)}</strong>
          {" "}({folio(lastConfirmed.robot_msg_id, lastConfirmed.order_id) ?? `viaje ${lastConfirmed.robot_msg_id}`}).
          {" "}{(() => {
            const r = events.find((e) => e.action?.startsWith("AUTO_RETURN") && e.robot_msg_id === lastConfirmed.robot_msg_id);
            if (r?.action === "AUTO_RETURN_SENT") return <>RETIRADO enviado automáticamente a las {clockMs(r.at)}.</>;
            if (r) return <>Regreso automático no enviado: {r.cause}. El robot regresa por t_entrega o con el botón.</>;
            return adapter.auto_return ? <>Enviando RETIRADO…</> : <>Regreso automático desactivado: <code>RETIRADO</code> no se envía.</>;
          })()}
        </div>
      )}
      {lastProblem && (!lastConfirmed || lastProblem.id > lastConfirmed.id) && (
        <div className="note bad" style={{ marginTop: 8 }}>
          {clockMs(lastProblem.at)} · {lastProblem.action} · {lastProblem.cause}
        </div>
      )}

      <details style={{ marginTop: 12 }} open>
        <summary className="sub">Decisiones recientes (códigos internos)</summary>
        <table className="data" data-testid="adapter-events">
          <tbody>
            {events.slice(0, 12).map((e) => (
              <tr key={e.id} className={e.action === "PICKUP_CONFIRMED" ? "confirmed-row" : undefined}>
                <td style={{ whiteSpace: "nowrap" }}>{clockMs(e.at)}</td>
                <td>{describe(e)}</td>
                <td className="sub">{e.cause}</td>
                <td>{e.grams != null ? `${e.grams.toFixed(1)} g` : ""}</td>
                <td>{folio(e.robot_msg_id, e.order_id) ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
