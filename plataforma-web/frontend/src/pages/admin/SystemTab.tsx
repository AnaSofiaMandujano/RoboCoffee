// Sistema: technical health of the platform (was the /status page). Secondary: inside admin only.
import { useEffect, useState } from "react";
import { getJson } from "../../api/http";
import Icon from "../../components/Icon";
import { cupLabel, robotLabel } from "../../i18n/labels";
import type { Health } from "../../types";
import { PageHead } from "./common";

function Row({ icon, label, value, ok, detail }: { icon: string; label: string; value: string; ok?: boolean; detail?: string }) {
  return (
    <div className="sys-row">
      <span className="sys-label"><Icon name={icon} size={16} /> {label}</span>
      <span className={`pill ${ok === undefined ? "" : ok ? "ok" : "bad"}`}>{value}</span>
      {detail && <small className="muted">{detail}</small>}
    </div>
  );
}

export function scaleText(s: Health["scale"] | undefined): { value: string; ok: boolean | undefined; detail?: string } {
  if (!s) return { value: "—", ok: undefined };
  if (s.link === "live") return { value: "Conectada · en vivo", ok: true, detail: `${s.source ?? ""} · ${s.readings_received} lecturas` };
  if (s.link === "no_data") return { value: "Sin lecturas recientes", ok: false,
    detail: `última hace ${s.age_s?.toFixed(0) ?? "?"} s (${s.source ?? "—"}): revisa el HC-05 y scale_bridge` };
  return { value: "Desconectada", ok: false, detail: "sin lecturas desde que arrancó el backend: ¿corre scale_bridge?" };
}

export default function SystemTab() {
  const [h, setH] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => getJson<Health>("/health").then((x) => alive && (setH(x), setError(null)))
      .catch((e) => alive && setError((e as Error).message));
    load();
    const t = window.setInterval(load, 5000);
    return () => { alive = false; window.clearInterval(t); };
  }, []);
  const db = h?.database;
  const sc = scaleText(h?.scale);
  return (
    <section className="page narrow">
      <PageHead title="Sistema" sub="Estado técnico de la plataforma. Se actualiza cada 5 s." />
      {error && <p className="error">No hay conexión con el backend: {error}</p>}
      {h && db && (
        <div className="panel sys" data-testid="system">
          <Row icon="power" label="Backend" value={h.status === "ok" ? "Funcionando" : "Con fallas"} ok={h.status === "ok"} detail={`versión ${h.version}`} />
          <Row icon="list" label="Base de datos" value={db.status === "ok" ? "Conectada" : "Error"} ok={db.status === "ok"}
               detail={db.status === "ok" ? `esquema ${db.schema_revision ?? "sin migraciones"}` : db.detail} />
          <Row icon="robot" label="Robot" value={h.robot.link === "connected" ? `Conectado · ${robotLabel(h.robot.state)}` : h.robot.link === "disabled" ? "Deshabilitado" : "Desconectado"}
               ok={h.robot.link === "connected"} detail={`${h.robot.host}:${h.robot.port}`} />
          <Row icon="bluetooth" label="Báscula (Bluetooth)" value={sc.value} ok={sc.ok} detail={sc.detail} />
          <Row icon="cup" label="Detección de retiro" value={h.adapter.mode === "off" ? "Apagada" : `Activa · ${cupLabel(h.adapter.state)}`}
               ok={h.adapter.mode !== "off"} detail={`regreso automático: ${h.adapter.auto_return ? "activado" : "desactivado"} (ADAPTER_MODE=${h.adapter.mode})`} />
          <Row icon="phone" label="Pantallas de administración conectadas" value={String(h.realtime.admin_clients)} />
          <Row icon="clock" label="Hora del servidor" value={new Date(h.time_utc).toLocaleTimeString("es-MX", { hour12: false })}
               detail={`UTC ${h.time_utc.slice(11, 19)}`} />
        </div>
      )}
    </section>
  );
}
