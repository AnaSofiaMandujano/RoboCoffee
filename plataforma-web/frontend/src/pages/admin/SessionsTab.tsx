// Robot sessions (Phase 6): the dashboard's Robot sheet, stored in robot_sessions. Shift start and failure
// downtime can be suggested from the robot's own transitions; recharges are entered by the operator.
import { useEffect, useState } from "react";
import { getJson, hms, postJson, sendJson } from "../../api/http";
import type { RobotSession } from "../../types";
import Icon from "../../components/Icon";
import { PageHead, Stat } from "./common";

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const fromLocal = (day: string, hm: string) => (hm ? new Date(`${day}T${hm}:00`).toISOString() : null);

const EMPTY = { day: today(), start: "", end: "", recharges: "0", recharge_min: "0", downtime_min: "0", notes: "" };

export default function SessionsTab() {
  const [rows, setRows] = useState<RobotSession[]>([]);
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => getJson<RobotSession[]>("/sessions").then(setRows).catch((e) => setError(String(e)));
  useEffect(() => { load(); }, []);

  async function suggest() {
    if (!form) return;
    try {
      const s = await getJson<{ shift_start: string | null; downtime_min: number; transitions: number }>(`/sessions/suggest?day=${form.day}`);
      setForm({ ...form, start: toLocalInput(s.shift_start) || form.start, downtime_min: String(s.downtime_min) });
      setHint(s.transitions ? `Con ${s.transitions} transiciones del robot de ese día.` : "No hay transiciones del robot registradas ese día.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function save() {
    if (!form) return;
    setError(null);
    try {
      await postJson("/sessions", {
        day: form.day, shift_start: fromLocal(form.day, form.start), shift_end: fromLocal(form.day, form.end),
        recharges: Number(form.recharges) || 0, recharge_min: Number(form.recharge_min) || 0,
        downtime_min: Number(form.downtime_min) || 0, notes: form.notes.trim() || null,
      });
      setForm(null);
      setHint(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function remove(s: RobotSession) {
    if (!window.confirm(`¿Borrar la sesión del ${s.day}?`)) return;
    await sendJson("DELETE", `/sessions/${s.id}`).catch((e) => setError(String(e)));
    load();
  }

  const down = rows.reduce((a, s) => a + s.downtime_min, 0);
  const f = form;
  return (
    <section className="page wide">
      <PageHead title="Sesiones del robot" sub="Turnos de prueba, recargas de batería y tiempo de paro por falla (hoja Robot).">
        <button className="btn sage" onClick={() => { setForm({ ...EMPTY, day: today() }); setHint(null); }}><Icon name="plus" size={16} /> Registrar sesión</button>
        <a className="btn dark" href="/api/export/robot.csv"><Icon name="download" size={16} /> Exportar Robot.csv</a>
      </PageHead>
      <div className="stats">
        <Stat icon="calendar" label="Sesiones" value={rows.length} />
        <Stat icon="battery" label="Recargas" value={rows.reduce((a, s) => a + s.recharges, 0)} />
        <Stat icon="alert" label="Paro por falla" value={`${down.toFixed(1)} min`} tone={down > 0 ? "warn" : undefined} />
      </div>
      {error && <p className="error">{error}</p>}
      <div className="panel flush">
        <div className="table-scroll">
          <table className="data nice" data-testid="sessions">
            <thead><tr><th>Fecha</th><th>Inicio</th><th>Fin</th><th className="num">Recargas</th>
              <th className="num">Min recarga</th><th className="num">Min paro</th><th>Observaciones</th><th /></tr></thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td><strong>{s.day}</strong></td><td>{hms(s.shift_start)}</td><td>{hms(s.shift_end)}</td>
                  <td className="num">{s.recharges}</td><td className="num">{s.recharge_min.toFixed(0)}</td>
                  <td className="num warn-text">{s.downtime_min.toFixed(1)}</td><td className="muted"><em>{s.notes ?? ""}</em></td>
                  <td><button className="btn ghost small" onClick={() => remove(s)} aria-label="Borrar"><Icon name="x" size={14} /></button></td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={8} className="muted center">Aún no hay sesiones registradas.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {f && (
        <div className="modal-back" onClick={() => setForm(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Registrar sesión">
            <button className="modal-x" onClick={() => setForm(null)} aria-label="Cerrar"><Icon name="x" size={16} /></button>
            <h3>Registrar sesión del robot</h3>
            <div className="form-grid">
              <label>Fecha<input type="date" value={f.day} onChange={(e) => setForm({ ...f, day: e.target.value })} /></label>
              <label>Inicio de turno<input type="time" value={f.start} onChange={(e) => setForm({ ...f, start: e.target.value })} /></label>
              <label>Fin de turno<input type="time" value={f.end} onChange={(e) => setForm({ ...f, end: e.target.value })} /></label>
              <label>Recargas<input type="number" min={0} value={f.recharges} onChange={(e) => setForm({ ...f, recharges: e.target.value })} /></label>
              <label>Min recarga<input type="number" min={0} value={f.recharge_min} onChange={(e) => setForm({ ...f, recharge_min: e.target.value })} /></label>
              <label>Min paro<input type="number" min={0} step="0.1" value={f.downtime_min} onChange={(e) => setForm({ ...f, downtime_min: e.target.value })} /></label>
              <label className="span">Observaciones<input type="text" maxLength={300} value={f.notes} onChange={(e) => setForm({ ...f, notes: e.target.value })} /></label>
            </div>
            <button className="btn soft small" onClick={suggest}>Sugerir inicio y paro con datos del robot</button>
            {hint && <p className="muted small-text">{hint}</p>}
            <div className="row-between" style={{ marginTop: 16 }}>
              <button className="btn soft" onClick={() => setForm(null)}>Cancelar</button>
              <button className="btn sage" onClick={save}>Guardar sesión</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
