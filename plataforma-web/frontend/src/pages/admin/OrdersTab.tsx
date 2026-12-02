// Pedidos: the live list with Dispatch (operator-controlled, only with a verified cup) and Cancel.
import { useState } from "react";
import { duration, hms } from "../../api/http";
import Icon from "../../components/Icon";
import { cupLabel, robotLabel, sourceLabel } from "../../i18n/labels";
import type { Order } from "../../types";
import type { TabProps } from "../AdminPage";
import { isActive, PageHead, productName, StatusPill } from "./common";
import { dispatchBlocker, useOrderActions } from "./useDispatch";

function TripTimeline({ o }: { o: Order }) {
  const parts = [
    o.loaded_at && `Cargado ${hms(o.loaded_at)}`,
    o.ready_at && `Despacho ${hms(o.ready_at)}`,
    o.arrived_at && `Llegó ${hms(o.arrived_at)}`,
    o.delivered_at && `Entregado ${hms(o.delivered_at)} (${sourceLabel(o.delivered_source)})`,
    o.returned_at && `En base ${hms(o.returned_at)}`,
  ].filter(Boolean);
  const w = o.load_weight_g != null || o.delivery_weight_g != null
    ? `${o.load_weight_g?.toFixed(1) ?? "—"} → ${o.delivery_weight_g?.toFixed(1) ?? "—"} g` : null;
  return (
    <div className="trip" data-testid="trip-timeline">
      {parts.length > 0 && <div>{parts.join(" · ")}</div>}
      {w && <div>{w}</div>}
    </div>
  );
}

export default function OrdersTab({ feed, catalog, now }: TabProps) {
  const { orders, newIds, robot, adapter, scale, scaleReadings } = feed;
  const [filter, setFilter] = useState<string>("ACTIVE");
  const actions = useOrderActions();

  const liveLast = scaleReadings.length ? scaleReadings[scaleReadings.length - 1] : scale?.last_reading ?? null;
  const grams = scale?.link === "live" ? liveLast?.grams ?? null : null;
  const shown = filter === "ALL" ? orders : filter === "ACTIVE" ? orders.filter(isActive) : orders.filter((o) => o.status === filter);
  const robotOk = robot?.link === "connected" && robot.free;
  const cupOk = adapter?.state === "CUP_VERIFIED";

  return (
    <section className="page wide">
      <PageHead title="Pedidos" sub="Los pedidos nuevos aparecen solos. Despachar envía el pedido al robot cuando hay un vaso verificado.">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtro">
          <option value="ACTIVE">Activos</option>
          <option value="ALL">Todos</option>
          <option value="PENDIENTE">Pendientes</option>
          <option value="ENTREGADA">Entregados</option>
          <option value="NO_RECOGIDO">No recogidos</option>
          <option value="CANCELADA">Cancelados</option>
        </select>
      </PageHead>

      <div className="ready-strip" data-testid="ready-strip">
        <div className={`ready-item ${robotOk ? "ok" : "bad"}`}><small><Icon name="robot" size={13} /> Robot</small>
          <strong>{robot?.link === "connected" ? robotLabel(robot.state) : "Desconectado"}</strong></div>
        <div className={`ready-item ${cupOk ? "ok" : "bad"}`} data-testid="cup-ready"><small><Icon name="cup" size={13} /> Vaso</small>
          <strong>{cupLabel(adapter?.state)}</strong></div>
        <div className="ready-item"><small><Icon name="scale" size={13} /> Peso</small><strong>{grams != null ? `${grams.toFixed(1)} g` : "—"}</strong></div>
        <div className={`ready-item ${robotOk && cupOk ? "ok" : ""}`}><small><Icon name="route" size={13} /> Despacho</small>
          <strong>{robotOk && cupOk ? "Listo" : "Bloqueado"}</strong></div>
        {robot?.link === "connected" && robot.state === "EN_MESA" && (
          <div className="ready-item action">
            <button className="btn sage" data-testid="btn-retirado" onClick={() => actions.retirado()}><Icon name="hand" size={16} /> Retiro manual</button>
            <small>El robot regresa a la base de inmediato.</small>
          </div>
        )}
      </div>

      <div className="panel flush">
        {shown.length === 0 ? (
          <p className="muted center pad">{feed.status === "live" ? "No hay pedidos aquí." : "Esperando al servidor…"}</p>
        ) : (
          <div className="table-scroll">
            <table className="data nice">
              <thead>
                <tr><th>Folio</th><th>Café</th><th>Mesa</th><th>Nombre</th><th>Estado</th><th>Pedido</th><th>Espera</th><th>Acción</th></tr>
              </thead>
              <tbody>
                {shown.map((o) => {
                  const blocker = dispatchBlocker(o, catalog, robot, adapter);
                  const cancellable = !o.dispatched_at && (catalog?.dispatch_from ?? ["PENDIENTE"]).includes(o.status);
                  return (
                    <tr key={o.id} className={newIds.has(o.id) ? "new-row" : undefined}>
                      <td className="nowrap"><strong>{o.folio}</strong></td>
                      <td>{productName(catalog, o.product_code)}</td>
                      <td>T{o.table_number}</td>
                      <td>{o.customer_name ?? "—"}{o.notes && <div className="trip">{o.notes}</div>}</td>
                      <td><StatusPill s={o.status} /></td>
                      <td title={o.created_at}>{hms(o.created_at)}</td>
                      <td>{o.dispatched_at || !cancellable ? "—" : duration((now - Date.parse(o.created_at)) / 1000)}</td>
                      <td style={{ minWidth: 230 }}>
                        {o.dispatched_at ? (
                          <><span className="note ok">Despachado {hms(o.dispatched_at)}</span><TripTimeline o={o} /></>
                        ) : cancellable ? (
                          <div className="row-actions">
                            <button className="btn dark small" disabled={!!blocker || actions.busy !== null} data-testid="btn-dispatch"
                                    title={blocker ?? "Enviar ORDEN al robot"} onClick={() => actions.dispatch(o)}>
                              {actions.busy === o.id ? "Enviando…" : "Despachar"}
                            </button>
                            <button className="btn ghost small" disabled={actions.busy !== null} onClick={() => actions.cancel(o)}
                                    data-testid="btn-cancel">Cancelar</button>
                          </div>
                        ) : <span className="muted">—</span>}
                        {!o.dispatched_at && cancellable && blocker && <div className="note" data-testid="dispatch-blocker">{blocker}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
