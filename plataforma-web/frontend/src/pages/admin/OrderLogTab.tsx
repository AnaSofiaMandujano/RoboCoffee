// Bitácora: the real orders table with the Pedidos.csv columns. Default period: today.
import { useState } from "react";
import { hms } from "../../api/http";
import Icon from "../../components/Icon";
import { returnLabel, sourceLabel } from "../../i18n/labels";
import type { Order } from "../../types";
import type { TabProps } from "../AdminPage";
import { IncidentPill, inRange, PageHead, RangePicker, type Range, Stat, StatusPill } from "./common";

const g = (v: number | null) => (v != null ? `${v.toFixed(1)} g` : "—");

export default function OrderLogTab({ history, now }: TabProps) {
  const [q, setQ] = useState("");
  const [inc, setInc] = useState("ALL");
  const [range, setRange] = useState<Range>("today");
  const inPeriod = history.filter((o) => inRange(o.created_at, range, now));
  const rows = inPeriod.filter((o) =>
    (inc === "ALL" || (inc === "NONE" ? o.incident === "Ninguna" : inc === "OPEN" ? !o.incident : o.incident === inc)) &&
    (!q || `${o.folio} ${o.product_code} T${o.table_number} ${o.customer_name ?? ""}`.toLowerCase().includes(q.toLowerCase())));
  const closed = inPeriod.filter((o) => o.incident);
  const clean = closed.filter((o) => o.incident === "Ninguna").length;
  const cycle = (o: Order) => (o.returned_at && o.ready_at ? (Date.parse(o.returned_at) - Date.parse(o.ready_at)) / 1000 : null);
  const cycles = inPeriod.map(cycle).filter((x): x is number => x != null);
  const auto = closed.filter((o) => o.return_cause === "auto_pickup").length;

  return (
    <section className="page wide">
      <PageHead title="Bitácora de pedidos" sub="Cada pedido con sus horas reales y los pesos del adaptador (hoja Pedidos).">
        <RangePicker value={range} onChange={setRange} />
        <a className="btn dark" href="/api/export/pedidos.csv" data-testid="export-csv"><Icon name="download" size={16} /> Exportar Pedidos.csv</a>
      </PageHead>
      <div className="stats">
        <Stat icon="list" label="Pedidos" value={inPeriod.length} hint={`${closed.length} viajes terminados`} />
        <Stat icon="check" label="Viajes sin incidencia" value={closed.length ? `${Math.round((100 * clean) / closed.length)} %` : "—"}
              tone={closed.length ? (clean / closed.length >= 0.9 ? "ok" : "warn") : undefined} hint={`${clean} de ${closed.length}`} />
        <Stat icon="clock" label="Viaje promedio" value={cycles.length ? `${(cycles.reduce((a, b) => a + b, 0) / cycles.length).toFixed(0)} s` : "—"} hint="despacho → base" />
        <Stat icon="refresh" label="Regresos automáticos" value={closed.length ? `${auto} / ${closed.length}` : "—"} />
      </div>
      <div className="filters">
        <input type="text" placeholder="Buscar folio, café, mesa, nombre…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={inc} onChange={(e) => setInc(e.target.value)} aria-label="Incidencia">
          <option value="ALL">Todas las incidencias</option><option value="NONE">Ninguna</option>
          <option value="Navegación">Navegación</option><option value="Vaso">Vaso</option><option value="OPEN">Viaje abierto</option>
        </select>
        <span className="muted small-text">{rows.length} fila(s) · hora local de esta PC</span>
      </div>
      <div className="panel flush">
        <div className="table-scroll">
          <table className="data nice log" data-testid="order-log">
            <thead>
              <tr><th>Folio</th><th>Pedido</th><th>Café</th><th>Mesa</th><th>Estado</th><th>Carga</th><th>Despacho</th><th>Llegada</th>
                <th>Entrega</th><th>Fuente</th><th>En base</th><th>Regreso por</th><th>Incidencia</th><th className="num">Peso carga</th><th className="num">Peso entrega</th></tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td className="nowrap"><strong>{o.folio}</strong></td>
                  <td>{hms(o.created_at)}<small className="block muted">{new Date(o.created_at).toLocaleDateString("es-MX")}</small></td>
                  <td><span className="code">{o.product_code}</span></td>
                  <td>T{o.table_number}</td>
                  <td><StatusPill s={o.status} /></td>
                  <td>{hms(o.loaded_at)}</td>
                  <td>{hms(o.ready_at)}</td>
                  <td>{hms(o.arrived_at)}</td>
                  <td>{hms(o.delivered_at)}</td>
                  <td>{sourceLabel(o.delivered_source)}</td>
                  <td>{hms(o.returned_at)}</td>
                  <td>{returnLabel(o.return_cause)}</td>
                  <td><IncidentPill o={o} />{o.incident_cause && <small className="block muted">{o.incident_cause}</small>}</td>
                  <td className="num">{g(o.load_weight_g)}</td>
                  <td className="num">{g(o.delivery_weight_g)}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={15} className="muted center">No hay pedidos en este periodo.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
