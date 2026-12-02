// Mesas: occupancy toggle, stored in the backend and pushed at once to every customer page.
import { useState } from "react";
import { sendJson } from "../../api/http";
import FloorMap from "../../components/FloorMap";
import Icon from "../../components/Icon";
import { useToast } from "../../components/Toast";
import type { CafeTable } from "../../types";
import type { TabProps } from "../AdminPage";
import { isActive, PageHead, Stat } from "./common";

const TABLE_ES: Record<string, string> = {
  "Window Corner": "Junto a la ventana", "Cozy Booth": "Gabinete", "Garden View": "Vista al jardín", "Center Lounge": "Salón central",
};

export default function TablesTab({ feed }: TabProps) {
  const { tables, setTables, orders } = feed;
  const [busy, setBusy] = useState<number | null>(null);
  const toast = useToast();

  async function toggle(t: CafeTable) {
    setBusy(t.number);
    try {
      const r = await sendJson<CafeTable[]>("PUT", `/tables/${t.number}`, { occupied: !t.occupied });
      if (r) setTables(r);
      toast({ tone: "info", title: `Mesa T${t.number} ${t.occupied ? "libre" : "ocupada"}`, text: "Los clientes ya lo ven." });
    } catch (e) {
      toast({ tone: "bad", title: "No se pudo cambiar la mesa", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  const list = tables ?? [];
  const activeAt = (n: number) => orders.filter((o) => o.table_number === n && isActive(o)).length;
  return (
    <section className="page">
      <PageHead title="Mesas" sub="Ocupación en vivo. Los cambios aparecen de inmediato en la vista del cliente." />
      <div className="grid-2-1">
        <div className="panel"><h3>Plano del café</h3><FloorMap tables={list} /></div>
        <div className="stats one">
          <Stat icon="table" label="Mesas libres" value={`${list.filter((t) => !t.occupied).length} / ${list.length}`} />
          <Stat icon="route" label="Rutas del robot" value={list.filter((t) => t.deliverable).map((t) => `T${t.number}`).join(" · ") || "—"}
                hint="Rutas lineales fijas: T1 = 1 m, T2 = 2 m, T3 = 3 m" />
        </div>
      </div>
      <div className="grid4" style={{ marginTop: 20 }}>
        {list.map((t) => (
          <div key={t.number} className="panel table-admin" data-testid={`admin-table-${t.number}`}>
            <div className="row-between"><h3>Mesa T{t.number}</h3>
              <span className={`pill ${t.occupied ? "warn" : "ok"}`}>{t.occupied ? "Ocupada" : "Libre"}</span></div>
            <p className="muted">{TABLE_ES[t.name] ?? t.name} · {t.seats} lugares</p>
            <p className="small-text">
              {t.deliverable ? `Ruta del robot: ${t.distance_m} m` : "Sin ruta del robot"}
              {activeAt(t.number) > 0 && <> · <strong>{activeAt(t.number)} pedido(s) activo(s)</strong></>}
            </p>
            <button className="btn soft wide" disabled={busy !== null} onClick={() => toggle(t)} data-testid={`toggle-${t.number}`}>
              <Icon name="refresh" size={15} /> {busy === t.number ? "Guardando…" : t.occupied ? "Marcar libre" : "Marcar ocupada"}
            </button>
          </div>
        ))}
      </div>
      {!tables && <p className="muted">Cargando mesas…</p>}
    </section>
  );
}
