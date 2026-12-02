// Peso y calidad: reference weights (cup + drink + lid) with tolerance, the real load weights measured
// by the adapter, and calibration (6.1): set the reference from the measured average. Display/analysis
// only; Dispatch is NOT validated against recipes (postponed).
import { useEffect, useState } from "react";
import { getJson, sendJson } from "../../api/http";
import Icon from "../../components/Icon";
import { useToast } from "../../components/Toast";
import type { Order, RecipeRow } from "../../types";
import type { TabProps } from "../AdminPage";
import { PageHead, Stat } from "./common";

const ICON: Record<string, string> = { C1: "coffee", C2: "milk", C3: "ice" };
const within = (r: RecipeRow, g: number) => r.nominal_weight_g != null && Math.abs(g - r.nominal_weight_g) <= r.tolerance_g;

function WeightChart({ r, rows }: { r: RecipeRow; rows: Order[] }) {
  const W = 320, H = 120, P = 8;
  const vals = rows.map((o) => o.load_weight_g!);
  const nom = r.nominal_weight_g;
  const lo = Math.min(...vals, nom != null ? nom - r.tolerance_g * 2 : Infinity);
  const hi = Math.max(...vals, nom != null ? nom + r.tolerance_g * 2 : -Infinity);
  const span = hi - lo || 1;
  const y = (g: number) => P + (1 - (g - lo) / span) * (H - 2 * P);
  const x = (i: number) => P + (rows.length <= 1 ? (W - 2 * P) / 2 : (i / (rows.length - 1)) * (W - 2 * P));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mini-chart" role="img" aria-label={`Pesos de ${r.name}`}>
      {nom != null && (<>
        <rect x={P} width={W - 2 * P} y={y(nom + r.tolerance_g)} height={y(nom - r.tolerance_g) - y(nom + r.tolerance_g)} fill="#c7d6c3" opacity=".55" />
        <line x1={P} x2={W - P} y1={y(nom)} y2={y(nom)} stroke="#5a7353" strokeDasharray="4 3" />
      </>)}
      <polyline fill="none" stroke="#8c6239" strokeWidth="1.6" points={rows.map((o, i) => `${x(i)},${y(o.load_weight_g!)}`).join(" ")} />
      {rows.map((o, i) => (
        <circle key={o.id} cx={x(i)} cy={y(o.load_weight_g!)} r="3.2" fill={within(r, o.load_weight_g!) ? "#5a7353" : "#c0392b"}>
          <title>{o.folio}: {o.load_weight_g!.toFixed(1)} g</title>
        </circle>
      ))}
    </svg>
  );
}

/** Accepts "345,5" (Spanish keyboards) as well as "345.5". NaN if not a number. */
const num = (s: string) => (s.trim() === "" ? NaN : Number(s.trim().replace(",", ".")));

function Calibrate({ r, onSaved }: { r: RecipeRow; onSaved: (rows: RecipeRow[]) => void }) {
  const [open, setOpen] = useState(false);
  const [nom, setNom] = useState("");
  const [tol, setTol] = useState("");
  const toast = useToast();
  const m = r.measured;
  const L = r.limits;
  const n = num(nom), t = num(tol);
  const nomErr = Number.isNaN(n) ? "Escribe un número" : n < L.weight_min_g || n > L.weight_max_g
    ? `Entre ${L.weight_min_g} y ${L.weight_max_g} g` : null;
  const tolErr = Number.isNaN(t) ? "Escribe un número" : t < L.tol_min_g || t > L.tol_max_g
    ? `Entre ${L.tol_min_g} y ${L.tol_max_g} g` : null;
  const start = () => {
    setNom(String(m.mean ?? r.nominal_weight_g ?? ""));
    setTol(String(r.suggested_tolerance_g ?? r.tolerance_g));
    setOpen(true);
  };
  async function save() {
    try {
      const rows = await sendJson<RecipeRow[]>("PUT", `/recipes/${r.code}`,
        { nominal_weight_g: n, tolerance_g: t, samples: m.n || null });
      if (rows) onSaved(rows);
      setOpen(false);
      toast({ tone: "ok", title: `Receta ${r.code} calibrada`, text: `${n.toFixed(1)} ± ${t.toFixed(1)} g` });
    } catch (e) {
      toast({ tone: "bad", title: "No se guardó la calibración", text: (e instanceof Error ? e.message : String(e))
        .replace(/Input should be less than or equal to/g, "debe ser como máximo").replace(/Input should be greater than or equal to/g, "debe ser al menos") });
    }
  }
  async function restore() {
    const rows = await sendJson<RecipeRow[]>("DELETE", `/recipes/${r.code}`).catch(() => null);
    if (rows) onSaved(rows);
  }
  if (!open) return (
    <div className="row-actions">
      <button className="btn soft small" onClick={start} data-testid={`calibrate-${r.code}`}><Icon name="scale" size={14} /> Calibrar</button>
      {r.source === "calibrated" && <button className="btn ghost small" onClick={restore}>Restaurar valor de fábrica</button>}
    </div>
  );
  return (
    <div className="calibrate">
      <label>Peso de referencia (g)<input type="text" inputMode="decimal" value={nom} onChange={(e) => setNom(e.target.value)}
                                          data-testid={`nominal-${r.code}`} />
        {nomErr && <small className="field-err">{nomErr}</small>}</label>
      <label>Tolerancia ± (g)<input type="text" inputMode="decimal" value={tol} onChange={(e) => setTol(e.target.value)}
                                    data-testid={`tolerance-${r.code}`} />
        {tolErr && <small className="field-err">{tolErr}</small>}</label>
      <p className="muted small-text">
        {m.n >= 3 ? `Sugerido con ${m.n} vasos reales: promedio ${m.mean} g, tolerancia 3σ = ${r.suggested_tolerance_g} g.`
          : "Pesa al menos 3 vasos reales (viajes completos) para obtener una sugerencia."}
        {m.excluded > 0 && ` Se ignoraron ${m.excluded} lectura(s) a más de 40 g de la mediana (otros objetos o vasos).`}
      </p>
      <div className="row-actions">
        <button className="btn ghost small" onClick={() => setOpen(false)}>Cancelar</button>
        <button className="btn sage small" disabled={!!nomErr || !!tolErr} onClick={save} data-testid={`save-${r.code}`}>Guardar</button>
      </div>
    </div>
  );
}

export default function QualityTab({ history }: TabProps) {
  const [recipes, setRecipes] = useState<RecipeRow[] | null>(null);
  useEffect(() => { getJson<RecipeRow[]>("/recipes").then(setRecipes).catch(() => setRecipes([])); }, [history.length]);
  const weighed = history.filter((o) => o.load_weight_g != null);
  const all = recipes ?? [];
  const inTol = weighed.filter((o) => { const r = all.find((x) => x.code === o.product_code); return r && within(r, o.load_weight_g!); }).length;
  const drift = weighed.filter((o) => o.delivery_weight_g != null).map((o) => Math.abs(o.load_weight_g! - o.delivery_weight_g!));
  const avgDrift = drift.length ? drift.reduce((a, b) => a + b, 0) / drift.length : null;

  return (
    <section className="page">
      <PageHead title="Peso y calidad" sub="Recetas (vaso + bebida + tapa), tolerancia aceptada y pesos reales medidos por el adaptador.">
        <a className="btn sage" href="/api/export/pedidos.csv"><Icon name="download" size={16} /> Pedidos.csv</a>
      </PageHead>
      <div className="stats">
        <Stat icon="scale" label="Vasos pesados" value={weighed.length} hint="peso estable en la base (HoraInicioCarga)" />
        <Stat icon="check" label="Dentro de tolerancia" value={weighed.length ? `${Math.round((100 * inTol) / weighed.length)} %` : "—"}
              tone={weighed.length && inTol / weighed.length >= 0.9 ? "ok" : weighed.length ? "warn" : undefined} hint={`${inTol} de ${weighed.length}`} />
        <Stat icon="route" label="Cambio base → mesa" value={avgDrift != null ? `${avgDrift.toFixed(1)} g` : "—"} hint="|carga − entrega|: derrames o deriva" />
      </div>
      <div className="grid3">
        {all.map((r) => {
          // same rule as the backend statistics: ignore readings > 40 g from the median (test objects, wrong cup)
          const all20 = weighed.filter((o) => o.product_code === r.code).slice(0, 20).reverse();
          const med = [...all20.map((o) => o.load_weight_g!)].sort((a, b) => a - b)[Math.floor(all20.length / 2)];
          const rows = all20.filter((o) => Math.abs(o.load_weight_g! - med) <= 40);
          const ok = rows.filter((o) => within(r, o.load_weight_g!)).length;
          return (
            <article key={r.code} className="panel recipe" data-testid={`recipe-${r.code}`}>
              <span className="corner">{r.code} · {r.name}</span>
              <div className="recipe-icon"><Icon name={ICON[r.code] ?? "coffee"} size={24} /></div>
              <h3>{r.name}</h3>
              <span className={`pill ${r.source === "calibrated" ? "ok" : "warn"}`}>
                {r.source === "calibrated" ? `Calibrado${r.samples ? ` con ${r.samples} vasos` : ""}` : "Valor de referencia (sin calibrar)"}</span>
              <dl className="spec">
                <div><dt>Peso de referencia</dt><dd>{r.nominal_weight_g != null ? `${r.nominal_weight_g.toFixed(1)} g` : "—"}</dd></div>
                <div><dt>Tolerancia</dt><dd className="sage-text">± {r.tolerance_g.toFixed(1)} g</dd></div>
                {r.nominal_weight_g != null && <div><dt>Rango válido</dt>
                  <dd>{(r.nominal_weight_g - r.tolerance_g).toFixed(1)} – {(r.nominal_weight_g + r.tolerance_g).toFixed(1)} g</dd></div>}
                <div className="sep"><dt>Promedio medido</dt><dd>{r.measured.mean != null ? `${r.measured.mean} g (n=${r.measured.n})` : "sin datos"}</dd></div>
                {r.measured.excluded > 0 && <div><dt>Lecturas ignoradas</dt><dd className="muted">{r.measured.excluded}</dd></div>}
                {rows.length > 0 && <div><dt>En tolerancia</dt><dd>{ok} / {rows.length}</dd></div>}
              </dl>
              {rows.length > 0 ? <WeightChart r={r} rows={rows} /> : <p className="muted small-text">Aún no hay vasos pesados de {r.code}.</p>}
              <Calibrate r={r} onSaved={setRecipes} />
            </article>
          );
        })}
      </div>
      <p className="muted small-text">Gráfica: últimos 20 vasos por café; banda = rango válido; rojo = fuera de tolerancia.
        La calibración solo afecta este análisis: el despacho no se valida contra la receta.</p>
    </section>
  );
}
