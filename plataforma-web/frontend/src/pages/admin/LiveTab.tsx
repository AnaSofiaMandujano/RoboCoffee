// Operación en vivo: the whole running system on one page. KPIs (today), current trip, robot, cup,
// next order with Dispatch, and demo tools. All real data from the live feed.
import { useState } from "react";
import { duration, hms, money, postJson } from "../../api/http";
import FloorMap from "../../components/FloorMap";
import Icon from "../../components/Icon";
import { useToast } from "../../components/Toast";
import { cupLabel, robotLabel } from "../../i18n/labels";
import { STAGES, stageOf, type StageInfo } from "../../orderStage";
import type { Order } from "../../types";
import type { TabProps } from "../AdminPage";
import { isFailed, isIncident, isInProgress, isToday, productName, Stat, StatusPill } from "./common";
import { currentTrip, dispatchBlocker, nextOrder, useOrderActions } from "./useDispatch";

const TRIP_STAGES = STAGES.filter((s) => s.key !== "preparing");
const ADMIN_TITLE: Record<string, string> = {   // operator wording (the customer wording is in STAGES)
  ready: "Listo", transit: "En camino", at_table: "En la mesa", waiting: "Esperando retiro",
  collected: "Entregado", returning: "Regresando", completed: "En base",
};

/** Operator view of the trip. Normal trips follow the live stage; a failed / not-collected trip shows the
 *  milestones that really happened (timestamps), then the step where it broke, then "En base" once back. */
function tripSteps(o: Order, st: StageInfo): { key: string; label: string; cls: string }[] {
  if (st.outcome === "ok" || st.outcome === "not_collected") {
    return TRIP_STAGES.map((s) => {
      const i = STAGES.findIndex((x) => x.key === s.key);
      return { key: s.key, label: ADMIN_TITLE[s.key] ?? s.title, cls: i < st.index ? "done" : i === st.index ? "current" : "" };
    });
  }
  const reached: Record<string, boolean> = {
    ready: true, transit: !!o.dispatched_at, at_table: !!o.arrived_at, waiting: !!o.pickup_pending_at,
  };
  const keys = ["ready", "transit", "at_table", "waiting"].filter((k) => reached[k]);
  return [
    ...keys.map((k) => ({ key: k, label: ADMIN_TITLE[k], cls: "done" })),
    { key: "broke", label: st.outcome === "expired" ? "No recogido" : "Entrega fallida", cls: "failed" },
    { key: "back", label: "En base", cls: o.returned_at ? "done" : "" },
  ];
}

export default function LiveTab({ feed, catalog, now, history, go }: TabProps) {
  const { robot, adapter, scale, scaleReadings, tables } = feed;
  const actions = useOrderActions();
  const toast = useToast();
  const [resetting, setResetting] = useState(false);

  const today = history.filter((o) => isToday(o.created_at, now) && o.status !== "CANCELADA" && o.status !== "RECHAZADA");
  const price = (code: string) => catalog?.products.find((p) => p.code === code)?.price ?? 0;
  const inProgress = history.filter(isInProgress);
  const waiting = history.filter((o) => !o.dispatched_at && (catalog?.dispatch_from ?? ["PENDIENTE"]).includes(o.status));
  const deliveredToday = today.filter((o) => o.delivered_at);
  const incidentsToday = today.filter(isIncident);
  const revenue = today.reduce((a, o) => a + price(o.product_code), 0);

  const trip = currentTrip(history, robot);
  const next = nextOrder(history, catalog);
  const blocker = next ? dispatchBlocker(next, catalog, robot, adapter) : null;
  const st = trip ? stageOf(trip, robot, adapter?.state ?? null) : null;
  const connected = robot?.link === "connected";
  const liveLast = scaleReadings.length ? scaleReadings[scaleReadings.length - 1] : scale?.last_reading ?? null;
  const grams = scale?.link === "live" ? liveLast?.grams ?? null : null;
  const robotX = robot?.pose ? Math.abs(robot.pose.x) : null;
  const cupOk = adapter?.state === "CUP_VERIFIED";
  const autoOn = adapter?.auto_return === true;

  async function resetDemo() {
    const typed = window.prompt("Reiniciar la demostración borra TODOS los pedidos (los folios vuelven a P-0001) y " +
      "restablece las mesas.\nSe conservan: eventos del robot, lecturas de la báscula, sesiones y recetas.\n\n" +
      "Escribe REINICIAR para confirmar:");
    if (typed?.trim().toUpperCase() !== "REINICIAR") return;
    setResetting(true);
    try {
      await postJson("/demo/reset", { confirm: "RESET" });   // the page reloads on the demo.reset broadcast
    } catch (e) {
      toast({ tone: "bad", title: "No se reinició", text: e instanceof Error ? e.message : String(e) });
      setResetting(false);
    }
  }

  return (
    <section className="page wide">
      <header className="page-head split">
        <div><h2>Operación en vivo</h2><p>El pedido en curso, el robot, el vaso y el siguiente pedido. Datos en vivo.</p></div>
        <div className="head-actions"><span className="muted small-text">{new Date(now).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" })}</span></div>
      </header>

      <div className="stats five" data-testid="kpis">
        <Stat icon="coffee" label="Pedidos hoy" value={today.length} testid="kpi-today" />
        <Stat icon="route" label="En curso" value={inProgress.length} hint={`${waiting.length} en espera de despacho`} testid="kpi-progress" />
        <Stat icon="check" label="Entregados hoy" value={deliveredToday.length} tone={deliveredToday.length ? "ok" : undefined} testid="kpi-delivered" />
        <Stat icon="alert" label="Incidencias hoy" value={incidentsToday.length} tone={incidentsToday.length ? "warn" : undefined}
              hint={incidentsToday.length ? incidentsToday.map((o) => o.folio).slice(0, 3).join(", ") : "sin incidencias"} testid="kpi-incidents" />
        <Stat icon="wallet" label="Ingresos hoy" value={money(revenue, catalog?.currency)} testid="kpi-revenue" />
      </div>

      <div className="overview-grid">
        <div className="panel trip-card" data-testid="current-trip">
          <div className="card-head">
            <h3><Icon name="route" size={20} /> Viaje actual</h3>
            {trip && <StatusPill s={trip.status} />}
          </div>
          {trip && st ? (
            <>
              <div className="trip-title">
                <div><span className="big-folio">{trip.folio}</span>
                  <span className="muted">{productName(catalog, trip.product_code)}{trip.customer_name ? ` · ${trip.customer_name}` : ""}</span></div>
                <div className="trip-dest"><Icon name="pin" size={18} /> Mesa {trip.table_number} <small>{trip.distance_m} m</small></div>
              </div>
              <ol className="mini-steps" data-testid="trip-steps">
                {tripSteps(trip, st).map((x) => <li key={x.key} className={x.cls}>{x.label}</li>)}
              </ol>
              {tables && <FloorMap tables={tables} selected={trip.table_number} robotX={robotX} />}
              <dl className="trip-facts">
                <div><dt>Despachado</dt><dd>{hms(trip.ready_at ?? trip.dispatched_at)}</dd></div>
                <div><dt>Llegó</dt><dd>{hms(trip.arrived_at)}</dd></div>
                <div><dt>Entregado</dt><dd>{hms(trip.delivered_at)}</dd></div>
                <div><dt>Duración del viaje</dt><dd>{duration((now - Date.parse(trip.ready_at ?? trip.dispatched_at!)) / 1000)}</dd></div>
              </dl>
              {isFailed(trip) && trip.status === "NO_ENTREGADO" && (
                <div className="inline-action bad" data-testid="trip-failed">
                  <span><strong>Entrega fallida.</strong> {robot?.state === "ERROR"
                    ? "Robot en ERROR: llévalo a la base y reinicia main_real.py. "
                    : ""}Entrega el café en el mostrador; el cliente ya ve el aviso.</span>
                </div>
              )}
              {trip.status === "NO_RECOGIDO" && (
                <div className="inline-action" data-testid="trip-expired">
                  <span><strong>Nadie tomó el vaso.</strong> El robot regresa con el café; entrégalo en el mostrador.</span>
                </div>
              )}
              {robot?.state === "EN_MESA" && !isFailed(trip) && (
                <div className="inline-action">
                  <span>{st.gotIt ? "El cliente levantó el vaso: confirmando…" : "Esperando que el cliente tome el vaso."}</span>
                  <button className="btn soft small" data-testid="btn-retirado" onClick={() => actions.retirado(trip)}>
                    <Icon name="hand" size={15} /> Retiro manual
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="empty-state">
              <Icon name="robot" size={40} />
              <strong>Sin viaje en curso</strong>
              <span className="muted">{connected ? `Robot: ${robotLabel(robot?.state)}` : "El robot no está conectado"}</span>
              {tables && <FloorMap tables={tables} robotX={robotX} />}
            </div>
          )}
        </div>

        <div className="side-col">
          <div className="panel status-card" data-testid="robot-card">
            <div className="card-head"><h3><Icon name="robot" size={20} /> Robot</h3>
              <span className={`pill ${connected ? "ok" : "bad"}`}>{connected ? "Conectado" : "Desconectado"}</span></div>
            <div className="big-state" title={robot?.state ?? ""}>{connected ? robotLabel(robot?.state) : "—"}</div>
            <dl className="facts">
              <div><dt><Icon name="battery" size={15} /> Batería</dt><dd>{robot?.battery_v != null ? `${robot.battery_v.toFixed(2)} V` : "—"}</dd></div>
              <div><dt><Icon name="pin" size={15} /> Posición</dt><dd>{robot?.pose ? `${robot.pose.x.toFixed(2)} m` : "—"}</dd></div>
              <div><dt><Icon name="back" size={15} /> Regreso</dt>
                <dd title={autoOn ? "" : "El robot regresa por su tiempo de espera (t_entrega) o con el botón manual"}>
                  {autoOn ? "Automático al retirar" : "Por tiempo / manual"}</dd></div>
            </dl>
            {robot?.error && <p className="note bad">{robot.error}</p>}
            <button className="btn ghost small" onClick={() => go("robot")}>Ver detalle <Icon name="chevron" size={14} /></button>
          </div>

          <div className={`panel status-card ${cupOk ? "good" : ""}`} data-testid="cup-card">
            <div className="card-head"><h3><Icon name="cup" size={20} /> Vaso</h3>
              <span className={`pill ${scale?.link === "live" ? "ok" : "bad"}`}><Icon name="bluetooth" size={12} /> {scale?.link === "live" ? "Báscula en vivo" : "Sin báscula"}</span></div>
            <div className="big-state">{cupLabel(adapter?.state)}</div>
            <dl className="facts">
              <div><dt><Icon name="scale" size={15} /> Peso</dt><dd>{grams != null ? `${grams.toFixed(1)} g` : "—"}</dd></div>
              <div><dt><Icon name="check" size={15} /> Detección de retiro</dt><dd>{adapter && adapter.mode !== "off" ? "Activa" : "Apagada"}</dd></div>
              <div><dt><Icon name="refresh" size={15} /> Regreso automático</dt>
                <dd className={autoOn ? "sage-text" : ""} data-testid="auto-return">{autoOn ? "Activado" : "Desactivado"}</dd></div>
            </dl>
          </div>
        </div>
      </div>

      <div className="panel next-card" data-testid="next-order">
        <div className="card-head">
          <h3><Icon name="coffee" size={20} /> Siguiente pedido</h3>
          <span className="muted small-text">{waiting.length} en espera</span>
        </div>
        {next ? (
          <div className="next-row">
            <div className="next-info">
              <span className="big-folio">{next.folio}</span>
              <span>{productName(catalog, next.product_code)} · Mesa {next.table_number}{next.customer_name ? ` · ${next.customer_name}` : ""}</span>
              <small className="muted">Pedido a las {hms(next.created_at)} · espera {duration((now - Date.parse(next.created_at)) / 1000)}</small>
            </div>
            <div className="next-actions">
              {blocker && <span className="blocker" data-testid="dispatch-blocker"><Icon name="info" size={15} /> {blocker}</span>}
              <button className="btn soft" disabled={actions.busy !== null} onClick={() => actions.cancel(next)}>Cancelar</button>
              <button className="btn dark big" disabled={!!blocker || actions.busy !== null} data-testid="btn-dispatch"
                      onClick={() => actions.dispatch(next)}>
                <Icon name="route" size={18} /> {actions.busy === next.id ? "Enviando…" : "Despachar"}
              </button>
            </div>
          </div>
        ) : <p className="muted">No hay pedidos en espera.</p>}
      </div>

      <details className="panel demo-tools">
        <summary><Icon name="wrench" size={16} /> Herramientas de demostración</summary>
        <p className="muted small-text">
          Reinicia la demo antes de presentar: borra los pedidos de prueba, los folios vuelven a P-0001 y las mesas
          vuelven a T1–T3 libres, T4 ocupada. Requiere el robot en la base.
        </p>
        <button className="btn soft" disabled={resetting} onClick={resetDemo} data-testid="demo-reset">
          <Icon name="refresh" size={16} /> {resetting ? "Reiniciando…" : "Reiniciar demostración"}
        </button>
      </details>
    </section>
  );
}
