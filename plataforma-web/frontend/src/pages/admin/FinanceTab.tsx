// Finanzas: revenue = real orders × menu prices (payment is a demo). Default period: today.
import { useState } from "react";
import { money } from "../../api/http";
import type { Order } from "../../types";
import type { TabProps } from "../AdminPage";
import { inRange, PageHead, productName, RangePicker, type Range, Stat } from "./common";

export default function FinanceTab({ catalog, history, now }: TabProps) {
  const [range, setRange] = useState<Range>("today");
  const cur = catalog?.currency ?? "MXN";
  const price = (o: Order) => catalog?.products.find((p) => p.code === o.product_code)?.price ?? 0;
  const sold = history.filter((o) => o.status !== "CANCELADA" && o.status !== "RECHAZADA" && inRange(o.created_at, range, now));
  const total = (os: Order[]) => os.reduce((a, o) => a + price(o), 0);
  const days = new Set(sold.map((o) => new Date(o.created_at).toDateString())).size;

  // by hour (today) or by day (7 days / all)
  const byHour = range === "today";
  const buckets = new Map<string, { label: string; v: number; n: number; k: number }>();
  if (byHour) {
    const hs = sold.map((o) => new Date(o.created_at).getHours());
    const from = hs.length ? Math.max(0, Math.min(...hs) - 1) : 8, to = hs.length ? Math.min(23, Math.max(...hs) + 1) : 14;
    for (let h = from; h <= to; h++) buckets.set(String(h), { label: `${h}h`, v: 0, n: 0, k: h });
    sold.forEach((o) => { const b = buckets.get(String(new Date(o.created_at).getHours())); if (b) { b.v += price(o); b.n++; } });
  } else {
    sold.forEach((o) => {
      const d = new Date(o.created_at), key = d.toDateString();
      const b = buckets.get(key) ?? { label: d.toLocaleDateString("es-MX", { day: "numeric", month: "short" }), v: 0, n: 0, k: +d };
      b.v += price(o); b.n++; buckets.set(key, b);
    });
  }
  const bars = [...buckets.values()].sort((a, b) => a.k - b.k).slice(-14);
  const max = Math.max(1, ...bars.map((b) => b.v));
  const byProduct = (catalog?.products ?? []).map((p) => {
    const os = sold.filter((o) => o.product_code === p.code);
    return { p, n: os.length, v: total(os) };
  });
  const period = { today: "hoy", "7d": "en 7 días", all: "en total" }[range];

  return (
    <section className="page">
      <PageHead title="Finanzas" sub="Ventas de la tabla real de pedidos, con los precios del menú. El pago es de demostración.">
        <RangePicker value={range} onChange={setRange} />
      </PageHead>
      <div className="stats">
        <Stat icon="wallet" label={`Ingresos ${period}`} value={money(total(sold), cur)} hint={`${sold.length} cafés`} />
        <Stat icon="calendar" label="Promedio diario" value={days ? money(total(sold) / days, cur) : "—"} hint={`${days} día(s) con ventas`} />
        <Stat icon="coffee" label="Ticket promedio" value={sold.length ? money(total(sold) / sold.length, cur) : "—"} />
      </div>
      <div className="grid-2-1">
        <div className="panel">
          <h3>{byHour ? "Ingresos por hora" : "Ingresos por día"}</h3>
          {sold.length === 0 ? <p className="muted">Sin ventas en este periodo.</p> : (
            <div className="bars" role="img" aria-label="Ingresos">
              {bars.map((b) => (
                <div key={b.k} className="bar-col" title={`${b.label} · ${b.n} café(s) · ${money(b.v, cur)}`}>
                  <span className="bar-val">{b.v ? Math.round(b.v) : ""}</span>
                  <div className="bar" style={{ height: `${(b.v / max) * 100}%` }} />
                  <span className="bar-lbl">{b.label}</span>
                </div>
              ))}
            </div>
          )}
          <div className="split-list">
            {byProduct.map(({ p, n, v }) => <div key={p.code}><span>{p.code} · {p.name}</span><strong>{n} · {money(v, cur)}</strong></div>)}
          </div>
        </div>
        <div className="panel">
          <h3>Transacciones recientes</h3>
          <ul className="tx">
            {sold.slice(0, 8).map((o) => (
              <li key={o.id}>
                <div><strong>Mesa {o.table_number} · {o.folio}</strong><small>{productName(catalog, o.product_code)}{o.customer_name ? ` · ${o.customer_name}` : ""}</small></div>
                <span className="sage-text">+{money(price(o), cur)}</span>
              </li>
            ))}
            {sold.length === 0 && <li className="muted">Sin pedidos en este periodo.</li>}
          </ul>
        </div>
      </div>
    </section>
  );
}
