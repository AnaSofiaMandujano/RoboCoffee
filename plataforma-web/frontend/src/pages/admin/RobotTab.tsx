// Robot: real status (robot, Bluetooth/scale, battery, state, order, position), live weight graph with
// the cup state-machine transitions marked, why the robot came back on each trip, and engineering
// detail (raw states, decisions, robot FSM transitions) behind "Detalles técnicos".
import { useEffect, useRef, useState } from "react";
import { clockMs, getJson, hms } from "../../api/http";
import AdapterPanel from "../../components/AdapterPanel";
import FloorMap from "../../components/FloorMap";
import Icon from "../../components/Icon";
import ScalePanel from "../../components/ScalePanel";
import { cupLabel, returnLabel, robotLabel } from "../../i18n/labels";
import type { TabProps } from "../AdminPage";
import { PageHead, Stat } from "./common";

interface Transition { id: number; at: string; from_state: string | null; to_state: string | null; cause: string | null;
  robot_msg_id: number | null; order_id: number | null }

function Sparkline({ pts }: { pts: { t: number; v: number }[] }) {
  if (pts.length < 2) return null;
  const W = 160, H = 34;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
  const lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
  const s = hi - lo || 0.05;
  const d = pts.map((p) => `${((p.t - t0) / (t1 - t0 || 1)) * W},${H - 2 - ((p.v - lo) / s) * (H - 4)}`).join(" ");
  return <svg viewBox={`0 0 ${W} ${H}`} className="spark" aria-hidden="true"><polyline points={d} fill="none" stroke="#5a7353" strokeWidth="1.5" /></svg>;
}

export default function RobotTab({ feed, now, history }: TabProps) {
  const { robot, scale, scaleReadings, adapter, adapterEvents, orders, tables } = feed;
  const [transitions, setTransitions] = useState<Transition[]>([]);
  const [tech, setTech] = useState(false);
  const battery = useRef<{ t: number; v: number }[]>([]);
  if (robot?.battery_v != null) {
    const last = battery.current[battery.current.length - 1];
    if (!last || last.v !== robot.battery_v || now - last.t > 10_000)
      battery.current = [...battery.current.slice(-179), { t: Date.now(), v: robot.battery_v }];
  }

  useEffect(() => {
    if (!tech) return;
    let stop = false;
    const load = () => getJson<Transition[]>("/robot/transitions?minutes=240&limit=60").then((r) => !stop && setTransitions(r)).catch(() => undefined);
    load();
    const t = window.setInterval(load, 5000);
    return () => { stop = true; window.clearInterval(t); };
  }, [robot?.state, tech]);

  const trip = robot?.robot_order != null ? orders.find((o) => String(o.robot_msg_id) === String(robot.robot_order)) : undefined;
  const connected = robot?.link === "connected";
  const bt = scale?.link;
  const lastMsgS = robot?.last_message_at ? Math.max(0, (now - Date.parse(robot.last_message_at)) / 1000) : null;
  const p = robot?.pose;
  const returns = history.filter((o) => o.return_cause).slice(0, 8);
  const folio = (t: Transition) => orders.find((o) => o.id === t.order_id)?.folio;

  return (
    <section className="page wide">
      <PageHead title="Robot" sub="Datos en vivo del programa del robot OAK9 y del adaptador de café.">
        <button className={`btn ${tech ? "dark" : "soft"}`} onClick={() => setTech(!tech)} data-testid="tech-toggle">
          <Icon name="wrench" size={16} /> {tech ? "Ocultar detalles técnicos" : "Detalles técnicos"}
        </button>
      </PageHead>
      <div className="stats six">
        <Stat icon="robot" label="Conexión del robot" tone={connected ? "ok" : "bad"}
              value={!robot ? "…" : connected ? "Conectado" : robot.link === "unavailable" ? "Cliente no disponible" : "Desconectado"}
              hint={robot ? `último mensaje: ${lastMsgS == null ? "nunca" : `hace ${lastMsgS.toFixed(0)} s`}` : undefined} />
        <Stat icon="bluetooth" label="Bluetooth (báscula)" tone={bt === "live" ? "ok" : bt ? "bad" : undefined}
              value={!scale ? "…" : bt === "live" ? "Conectado" : bt === "no_data" ? "Sin datos" : "Nunca conectado"}
              hint={scale?.source ? `${scale.source} · ${scale.readings_received} lecturas` : "scale_bridge no está corriendo"} />
        <Stat icon="battery" label="Batería" value={robot?.battery_v != null ? `${robot.battery_v.toFixed(2)} V` : "—"} hint={<Sparkline pts={battery.current} />} />
        <Stat icon="gauge" label="Estado" value={connected ? robotLabel(robot?.state) : "—"} tone={robot?.state === "ERROR" ? "bad" : undefined}
              hint={robot?.error ?? (robot?.free ? "listo para despachar" : undefined)} />
        <Stat icon="coffee" label="Pedido actual" value={trip ? trip.folio : "—"} hint={trip ? `Mesa ${trip.table_number}` : undefined} />
        <Stat icon="pin" label="Posición (x, y, θ)" value={p ? `${p.x.toFixed(2)} m` : "—"} hint={p ? `y ${p.y.toFixed(2)} m · θ ${p.th.toFixed(0)}°` : undefined} />
      </div>

      <div className="grid-2-1">
        <ScalePanel scale={scale} live={scaleReadings} now={now} markers={adapterEvents} allTransitions
                    title={`Peso en vivo · ${cupLabel(adapter?.state)}`} />
        <div className="side-col">
          {tables && <div className="panel"><h3>Ruta</h3><FloorMap tables={tables} selected={trip?.table_number} robotX={p ? Math.abs(p.x) : null} /></div>}
          <div className="panel" data-testid="returns">
            <h3>¿Por qué regresó el robot?</h3>
            {returns.length === 0 ? <p className="muted small-text">Aún no hay viajes terminados.</p> : (
              <ul className="tx">
                {returns.map((o) => (
                  <li key={o.id}><div><strong>{o.folio} · Mesa {o.table_number}</strong><small>{hms(o.returned_at)}</small></div>
                    <span className={`pill ${o.return_cause === "auto_pickup" ? "ok" : o.return_cause === "timeout" ? "warn" : ""}`}>{returnLabel(o.return_cause)}</span></li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {tech && (
        <div className="grid2" data-testid="tech-details">
          <AdapterPanel adapter={adapter} events={adapterEvents} orders={orders} now={now} />
          <div className="panel">
            <h3>Máquina de estados del robot</h3>
            <p className="muted small-text">Transiciones reportadas por el robot (EVT TRANSICION), hora de recepción en esta PC.</p>
            {transitions.length === 0 ? <p className="muted">Sin transiciones en las últimas 4 horas.</p> : (
              <div className="table-scroll short">
                <table className="data nice" data-testid="robot-transitions">
                  <thead><tr><th>Hora</th><th>De → A</th><th>Causa</th><th>Pedido</th></tr></thead>
                  <tbody>
                    {transitions.map((t) => (
                      <tr key={t.id}>
                        <td className="nowrap">{clockMs(t.at)}</td>
                        <td><code>{t.from_state ?? "—"}</code> → <code>{t.to_state ?? "—"}</code></td>
                        <td className="muted">{t.cause && t.cause !== "-" ? t.cause : ""}</td>
                        <td>{folio(t) ?? (t.robot_msg_id ?? "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
