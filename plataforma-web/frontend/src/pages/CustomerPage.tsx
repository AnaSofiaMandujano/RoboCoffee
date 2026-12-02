// Customer flow (Spanish, mobile-first): Menú (un café) → Mesa → Pago (demo) → Seguimiento en vivo → Gracias.
// Real data only: products from /api/catalog, tables from the customer feed, progress from the order's own
// timestamps + robot/adapter states. Payment is a demo screen: it never affects dispatch, robot or adapter.
import { useEffect, useMemo, useRef, useState } from "react";
import { duration, getJson, hms, money, postJson } from "../api/http";
import { usePublicFeed, type PublicFeed } from "../api/publicFeed";
import FloorMap from "../components/FloorMap";
import Icon from "../components/Icon";
import { STAGES, stageOf } from "../orderStage";
import type { CafeTable, Catalog, Order, Product, PublicOrder } from "../types";

type Step = "menu" | "table" | "payment" | "progress";
const STEPS: { key: Step; label: string }[] = [
  { key: "menu", label: "Menú" }, { key: "table", label: "Mesa" }, { key: "payment", label: "Pago" }, { key: "progress", label: "Seguimiento" },
];
const STORE_KEY = "robocoffee.currentOrder";
const KIOSK_RESET_S = 60;            // back to the menu this long after the trip is completed
const SHOW_TIMER_AFTER_S = 20;       // the waiting timer would feel like pressure before this
const PAYMENT = [
  { id: "card", icon: "card", title: "Tarjeta sin contacto / celular", text: "Acerca tu tarjeta en la terminal del mostrador" },
  { id: "cash", icon: "cash", title: "Efectivo en caja", text: "Paga al salir" },
  { id: "app", icon: "phone", title: "Monedero de la app", text: "Pago en un clic" },
];
const TAGS: Record<string, string> = { Classic: "Clásico", "House favourite": "Favorito de la casa", Iced: "Frío" };
const DESC: Record<string, string> = {
  C1: "Doble espresso alargado con agua caliente. Limpio, intenso y suave.",
  C2: "Espresso con leche vaporizada sedosa y una fina capa de microespuma.",
  C3: "Café frío batido con leche, hielo y un toque de jarabe.",
};
const ING: Record<string, string> = {
  "Double espresso": "Doble espresso", "Hot water": "Agua caliente", Espresso: "Espresso", "Steamed milk": "Leche vaporizada",
  Microfoam: "Microespuma", Milk: "Leche", Ice: "Hielo", Syrup: "Jarabe",
};

function remember(id: number | null) {
  try {
    if (id == null) localStorage.removeItem(STORE_KEY);
    else localStorage.setItem(STORE_KEY, String(id));
  } catch { /* storage unavailable: progress still works until the page is closed */ }
}
function recall(): number | null {
  try { const v = localStorage.getItem(STORE_KEY); return v ? Number(v) : null; } catch { return null; }
}

function CupArt({ code }: { code: string }) {
  const tone = { C1: "#6b4a2a", C2: "#b8976c", C3: "#8c6239" }[code] ?? "#8c6239";
  return (
    <svg viewBox="0 0 120 90" className="cup-art" aria-hidden="true">
      <path d="M38 22c0-6 6-6 6-12M58 22c0-6 6-6 6-12M78 22c0-6 6-6 6-12" stroke="#d9c3a1" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M26 30h68l-8 44a8 8 0 0 1-8 6H42a8 8 0 0 1-8-6z" fill={tone} />
      <path d="M92 38h6a10 10 0 0 1 0 20h-9" stroke={tone} strokeWidth="5" fill="none" />
      <ellipse cx="60" cy="31" rx="34" ry="5" fill="#f2ece1" opacity=".55" />
    </svg>
  );
}

/** Real photo from /img/<code>.jpg when present (see frontend/public/img/README.md), else the illustration. */
function CoffeePhoto({ code }: { code: string }) {
  const [ok, setOk] = useState(true);
  return ok ? <img src={`/img/${code}.jpg`} alt="" className="coffee-photo" onError={() => setOk(false)} /> : <CupArt code={code} />;
  // .coffee-photo fills the frame (object-fit: cover), so horizontal or vertical photos never leave gaps
}

function StepDots({ step }: { step: Step }) {
  const i = STEPS.findIndex((s) => s.key === step);
  return (
    <div className="stepper" data-testid="stepper">
      {STEPS.map((s, k) => (
        <div key={s.key} className={`step ${k < i ? "done" : k === i ? "current" : ""}`}>
          <span className="step-dot">{k < i ? <Icon name="check" size={13} /> : k + 1}</span>
          <span className="step-label">{s.label}</span>
        </div>
      ))}
    </div>
  );
}

export default function CustomerPage() {
  const feed = usePublicFeed();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [step, setStep] = useState<Step>("menu");
  const [product, setProduct] = useState<Product | null>(null);
  const [info, setInfo] = useState<Product | null>(null);
  const [table, setTable] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [pay, setPay] = useState("card");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [orderId, setOrderId] = useState<number | null>(recall);
  const [fetched, setFetched] = useState<PublicOrder | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    let stop = false, timer: number | undefined;
    const load = (n: number) => getJson<Catalog>("/catalog").then((c) => !stop && setCatalog(c))
      .catch(() => { timer = window.setTimeout(() => load(n + 1), Math.min(1000 * 2 ** n, 10_000)); });
    load(0);
    return () => { stop = true; window.clearTimeout(timer); };
  }, []);

  // the customer's order: (re)fetched on (re)connection, and while pending whenever any order changes
  // (to know how many orders are ahead). Live updates of this order come from the feed.
  const pending = fetched != null && fetched.dispatched_at == null && fetched.status === "PENDIENTE";
  useEffect(() => {
    if (orderId == null || feed.status !== "live") return;
    getJson<PublicOrder>(`/orders/${orderId}/progress`).then((o) => { setFetched(o); setStep("progress"); })
      .catch(() => { remember(null); setOrderId(null); });
  }, [orderId, feed.status, pending ? feed.tick : -1]); // eslint-disable-line

  // demo reset from the admin: start over
  useEffect(() => { if (feed.resetCount > 0) startOver(); }, [feed.resetCount]); // eslint-disable-line

  const live = orderId != null ? feed.orders[orderId] : undefined;
  const order: PublicOrder | null = live ? { ...fetched, ...live } as PublicOrder : fetched;

  const tables = feed.tables ?? [];
  const chosen = tables.find((t) => t.number === table);
  useEffect(() => {
    if (step !== "progress" && table != null && chosen && !chosen.available) {
      setTable(null);
      setError(`La mesa T${table} ya no está disponible. Elige otra, por favor.`);
      if (step === "payment") setStep("table");
    }
  }, [chosen?.available]); // eslint-disable-line

  async function placeOrder() {
    if (!product || table == null) return;
    setSending(true);
    setError(null);
    try {
      const o = await postJson<Order>("/orders", { product_code: product.code, table_number: table, customer_name: name.trim() || null });
      remember(o.id);
      setOrderId(o.id);
      setFetched(o);
      setStep("progress");
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setError(m.startsWith("TABLE_OCCUPIED") ? "Esa mesa acaba de ocuparse. Elige otra, por favor." : `No se pudo enviar el pedido: ${m}`);
    } finally {
      setSending(false);
    }
  }

  function startOver() {
    remember(null);
    setOrderId(null);
    setFetched(null);
    setProduct(null);
    setTable(null);
    setName("");
    setError(null);
    setStep("menu");
    window.scrollTo({ top: 0 });
  }

  const go = (s: Step) => { setStep(s); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const cur = catalog?.currency ?? "MXN";
  const productOf = (code: string) => catalog?.products.find((p) => p.code === code);

  // sticky bottom action (mobile) / regular footer button (desktop)
  const cta = step === "menu" ? { label: product ? `Continuar · ${money(product.price, cur)}` : "Elige un café", ok: !!product, run: () => go("table") }
    : step === "table" ? { label: chosen?.available ? `Continuar · Mesa T${chosen.number}` : "Elige una mesa", ok: !!chosen?.available, run: () => go("payment") }
    : step === "payment" ? { label: sending ? "Enviando…" : "Confirmar y pagar", ok: !sending, run: placeOrder }
    : null;

  return (
    <div className="customer">
      <div className="subnav"><div className="subnav-inner"><StepDots step={step} /></div></div>

      {step === "menu" && (
        <section className="page with-cta">
          <header className="page-head center">
            <h2>Cafés de especialidad</h2>
            <p>Elige un café. Nuestro robot lo llevará a tu mesa.</p>
          </header>
          {!catalog ? <p className="muted center">Cargando el menú…</p> : (
            <div className="grid3">
              {catalog.products.map((p) => {
                const selected = product?.code === p.code;
                const disabled = !!product && !selected;
                return (
                  <article key={p.code} className={`coffee-card ${selected ? "selected" : ""} ${disabled ? "disabled" : ""}`}
                           data-testid={`coffee-${p.code}`} onClick={() => !disabled && !selected && setProduct(p)}>
                    <div className="coffee-img"><CoffeePhoto code={p.code} />{p.tag && <span className="tag">{TAGS[p.tag] ?? p.tag}</span>}
                      {selected && <span className="selected-badge"><Icon name="check" size={16} /> Elegido</span>}</div>
                    <div className="coffee-body">
                      <div className="row-between"><h3>{p.name}</h3><strong className="price">{money(p.price, cur)}</strong></div>
                      <p>{DESC[p.code] ?? p.description}</p>
                    </div>
                    <div className="coffee-actions" onClick={(e) => e.stopPropagation()}>
                      <button className="btn soft" disabled={disabled} onClick={() => setInfo(p)}><Icon name="info" size={16} /> Detalles</button>
                      {selected
                        ? <button className="btn sage" onClick={() => setProduct(null)}>Cambiar</button>
                        : <button className="btn dark" disabled={disabled} onClick={() => setProduct(p)}>Elegir</button>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {step === "table" && (
        <section className="page narrow with-cta">
          <header className="page-head center">
            <h2>Elige tu mesa</h2>
            <p>El robot sigue una ruta fija desde la base hasta tu mesa.</p>
          </header>
          <div className="panel">
            {!feed.tables ? <p className="muted center">Cargando mesas…</p> : (
              <>
                <FloorMap tables={tables} selected={table} onSelect={(n) => { setTable(n); setError(null); }} />
                <div className="tables-grid">
                  {tables.map((t) => (
                    <button key={t.number} className={`table-card ${t.available ? "free" : "busy"} ${table === t.number ? "selected" : ""}`}
                            disabled={!t.available} onClick={() => { setTable(t.number); setError(null); }} data-testid={`table-${t.number}`}>
                      <span className={`pill ${t.available ? "ok" : "warn"}`}>{t.available ? "Libre" : "Ocupada"}</span>
                      <span className="table-badge">T{t.number}</span>
                      <strong>{tableName(t)}</strong>
                      <small>{t.seats} lugares{t.distance_m ? ` · ${t.distance_m} m` : ""}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
          {error && <p className="error">{error}</p>}
          <div className="page-foot between hide-mobile">
            <button className="btn soft" onClick={() => go("menu")}><Icon name="back" size={16} /> Menú</button>
          </div>
          <button className="btn ghost show-mobile back-link" onClick={() => go("menu")}><Icon name="back" size={16} /> Volver al menú</button>
        </section>
      )}

      {step === "payment" && product && chosen && (
        <section className="page narrow with-cta">
          <header className="page-head center">
            <h2>Pago</h2>
            <p>Pago de demostración: no se solicitan datos de tarjeta ni se cobra nada.</p>
          </header>
          <div className="panel">
            <div className="row-between"><h3>Tu pedido</h3><span className="pill ok">Mesa T{chosen.number}</span></div>
            <div className="row-between summary-line"><span>{product.name}</span><strong>{money(product.price, cur)}</strong></div>
            <div className="row-between total"><span>Total</span><strong>{money(product.price, cur)}</strong></div>
            <label htmlFor="name">Tu nombre (opcional)</label>
            <input id="name" type="text" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Ana" />
            <div className="pay-options">
              {PAYMENT.map((m) => (
                <label key={m.id} className={`pay-option ${pay === m.id ? "on" : ""}`}>
                  <input type="radio" name="pay" checked={pay === m.id} onChange={() => setPay(m.id)} />
                  <Icon name={m.icon} size={22} />
                  <span><strong>{m.title}</strong><small>{m.text}</small></span>
                </label>
              ))}
            </div>
          </div>
          {error && <p className="error">{error}</p>}
          <button className="btn ghost back-link" onClick={() => go("table")}><Icon name="back" size={16} /> Cambiar mesa</button>
        </section>
      )}

      {step === "progress" && (
        order ? <Progress order={order} feed={feed} now={now} product={productOf(order.product_code)} tables={tables} onNew={startOver} />
          : <section className="page narrow"><p className="muted center">Cargando tu pedido…</p></section>
      )}

      {cta && (
        <div className="cta-bar">
          <button className="btn sage big" disabled={!cta.ok} onClick={cta.run}
                  data-testid={step === "payment" ? "confirm-order" : `next-${step}`}>
            {cta.label} {step !== "payment" && <Icon name="chevron" size={18} />}
          </button>
        </div>
      )}

      {info && (
        <div className="modal-back" onClick={() => setInfo(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={info.name}>
            <button className="modal-x" onClick={() => setInfo(null)} aria-label="Cerrar"><Icon name="x" size={16} /></button>
            <div className="coffee-img"><CoffeePhoto code={info.code} /></div>
            <h3>{info.name}</h3>
            <strong className="price">{money(info.price, cur)}</strong>
            <p>{DESC[info.code] ?? info.description}</p>
            <h4>Ingredientes</h4>
            <div className="chips">{info.ingredients.map((i) => <span key={i} className="chip">{ING[i] ?? i}</span>)}</div>
            <button className="btn dark wide" disabled={!!product && product.code !== info.code}
                    onClick={() => { setProduct(info); setInfo(null); }}>
              {product?.code === info.code ? "Elegido" : "Elegir este café"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const TABLE_ES: Record<string, string> = {
  "Window Corner": "Junto a la ventana", "Cozy Booth": "Gabinete", "Garden View": "Vista al jardín", "Center Lounge": "Salón central",
};
const tableName = (t: CafeTable) => TABLE_ES[t.name] ?? t.name;

function Progress({ order, feed, now, product, tables, onNew }: {
  order: PublicOrder; feed: PublicFeed; now: number; product?: Product; tables: CafeTable[]; onNew: () => void;
}) {
  const s = useMemo(() => stageOf(order, feed.robot, feed.adapterState, order.ahead ?? 0),
    [order, feed.robot, feed.adapterState]);
  const st = STAGES[s.index];
  const waitS = s.waitingSince ? (now - Date.parse(s.waitingSince)) / 1000 : null;

  // vibrate once when the robot arrives (if the phone supports it)
  const buzzed = useRef(false);
  useEffect(() => {
    if (!buzzed.current && (s.stage === "at_table" || s.stage === "waiting")) {
      buzzed.current = true;
      try { navigator.vibrate?.([180, 90, 180]); } catch { /* not supported */ }
    }
  }, [s.stage]);

  // kiosk mode: back to the menu after the trip is over
  const finished = s.stage === "completed" || s.outcome !== "ok";
  const [endAt, setEndAt] = useState<number | null>(null);
  useEffect(() => { setEndAt(finished ? Date.now() : null); }, [finished]);
  const left = endAt != null ? Math.max(0, Math.min(KIOSK_RESET_S, KIOSK_RESET_S - Math.floor((now - endAt) / 1000))) : null;
  useEffect(() => { if (left === 0) onNew(); }, [left]); // eslint-disable-line

  // 6.3: while the trip is open, never pretend all is well if the robot stopped or the link dropped
  const tripOpen = s.stage === "transit" || s.stage === "at_table" || s.stage === "waiting";
  const robotNote = !tripOpen || s.outcome !== "ok" ? null
    : feed.robot?.link && feed.robot.link !== "connected" ? "Reconectando con el robot…"
    : s.onTrip && feed.robot?.state === "DETENIDO" ? "El robot se detuvo un momento. Continuará en breve."
    : null;
  const dist = order.distance_m ?? null;
  const robotX = s.onTrip && feed.robot?.x != null ? Math.abs(feed.robot.x) : null;
  const toGo = robotX != null && dist != null ? Math.max(0, dist - robotX) : null;

  if (s.outcome === "cancelled") {
    return (
      <section className="page narrow">
        <div className="hero-card muted-hero">
          <span className="hero-icon"><Icon name="x" size={30} /></span>
          <h2>El pedido {order.folio} fue cancelado</h2>
          <p>Por favor, acércate al mostrador. Lamentamos el inconveniente.</p>
          <button className="btn dark" onClick={onNew}>Hacer otro pedido</button>
          {left != null && <small className="kiosk">Volviendo al menú en {left} s</small>}
        </div>
      </section>
    );
  }

  if (s.outcome === "failed") {
    return (
      <section className="page narrow">
        <div className="hero-card failed" data-testid="failed">
          <span className="hero-folio">Pedido {order.folio} · {product?.name ?? order.product_code} · Mesa T{order.table_number}</span>
          <span className="hero-icon"><Icon name="alert" size={32} /></span>
          <h2>No pudimos completar la entrega</h2>
          <p>{order.arrived_at ? "Tuvimos un problema con el robot antes de que pudieras tomar tu café."
            : "Tuvimos un problema con el robot y tu café no llegó a la mesa."}</p>
          <p className="hero-note">Acércate al mostrador: te lo entregamos en persona. Lamentamos el inconveniente.</p>
        </div>
        <div className="page-foot center column">
          <button className="btn dark big" onClick={onNew} data-testid="new-order"><Icon name="plus" size={18} /> Hacer otro pedido</button>
          {left != null && <small className="kiosk" data-testid="kiosk">Volviendo al menú en {left} s</small>}
        </div>
      </section>
    );
  }

  if (s.outcome === "expired") {
    return (
      <section className="page narrow">
        <div className="hero-card expired" data-testid="expired">
          <span className="hero-folio">Pedido {order.folio} · {product?.name ?? order.product_code} · Mesa T{order.table_number}</span>
          <span className="hero-icon"><Icon name="clock" size={32} /></span>
          <h2>El tiempo para recoger tu café terminó</h2>
          <p>{order.returned_at ? "El robot ya está en la base con tu café." : "El robot regresa a la base con tu café."}</p>
          <p className="hero-note">Acércate al mostrador y te lo entregamos de inmediato.</p>
          {!order.returned_at && tables.length > 0 && <FloorMap tables={tables} selected={order.table_number} robotX={robotX} />}
        </div>
        <div className="page-foot center column">
          <button className="btn dark big" onClick={onNew} data-testid="new-order"><Icon name="plus" size={18} /> Hacer otro pedido</button>
          {left != null && <small className="kiosk" data-testid="kiosk">Volviendo al menú en {left} s</small>}
        </div>
      </section>
    );
  }

  const thanks = s.index >= STAGES.findIndex((x) => x.key === "collected") && s.outcome === "ok";
  const created = order.created_at, delivered = order.delivered_at;
  const orderToDelivery = delivered ? (Date.parse(delivered) - Date.parse(created)) / 1000 : null;
  const arrivalToPickup = delivered && order.arrived_at ? (Date.parse(delivered) - Date.parse(order.arrived_at)) / 1000 : null;

  return (
    <section className="page narrow">
      {thanks ? (
        <div className="thanks" data-testid="thank-you">
          <div className="thanks-icon"><Icon name="heart" size={34} /></div>
          <h2>¡Gracias por visitar RoboCoffee!</h2>
          <p>Disfruta tu {product?.name ?? "café"}. Esperamos verte pronto.</p>
          <dl className="thanks-summary" data-testid="thanks-summary">
            <div><dt>Café</dt><dd>{product?.name ?? order.product_code}</dd></div>
            <div><dt>Mesa</dt><dd>T{order.table_number}</dd></div>
            <div><dt>Del pedido a tu mesa</dt><dd>{duration(orderToDelivery)}</dd></div>
            <div><dt>De la llegada a tu mano</dt><dd>{duration(arrivalToPickup)}</dd></div>
          </dl>
          <small className="muted">{s.stage === "completed" ? "El robot ya está de vuelta en la base." : "El robot regresa a la base…"}</small>
        </div>
      ) : (
        <div className={`hero-card ${s.stage}`} data-testid="hero">
          <span className="hero-folio">Pedido {order.folio} · {product?.name ?? order.product_code} · Mesa T{order.table_number}</span>
          <span className="hero-icon"><Icon name={s.gotIt ? "check" : st.icon} size={34} /></span>
          {s.gotIt ? (
            <>
              <h2 data-testid="got-it">¡Listo, lo tienes!</h2>
              <p>Detectamos que tomaste tu café. Confirmando…</p>
            </>
          ) : (s.stage === "at_table" || s.stage === "waiting") ? (
            <>
              <h2 data-testid="pickup-cta">Por favor, toma tu café del robot</h2>
              <p>Levanta el vaso de la bandeja. El robot regresará solo a la base.</p>
              {robotNote && <p className="hero-warn" data-testid="robot-note">{robotNote}</p>}
              {waitS != null && waitS >= SHOW_TIMER_AFTER_S && (
                <p className="wait-timer" data-testid="wait-timer">Tu café te espera desde hace {duration(waitS)}</p>
              )}
            </>
          ) : (
            <>
              <h2>{st.title}</h2>
              <p>{st.text}</p>
              {s.stage === "preparing" && (order.ahead ?? 0) > 0 && (
                <p className="hero-note">{order.ahead === 1 ? "Hay 1 pedido antes del tuyo." : `Hay ${order.ahead} pedidos antes del tuyo.`}</p>
              )}
              {s.stage === "transit" && toGo != null && robotNote == null && (
                <p className="hero-note" data-testid="distance">El robot está a {toGo.toFixed(1)} m de tu mesa</p>
              )}
              {robotNote && <p className="hero-warn" data-testid="robot-note">{robotNote}</p>}
            </>
          )}
          {(s.stage === "transit" || s.stage === "at_table" || s.stage === "waiting" || s.stage === "returning") && tables.length > 0 && (
            <FloorMap tables={tables} selected={order.table_number} robotX={robotX} />
          )}
        </div>
      )}

      {s.outcome === "not_collected" && (
        <div className="panel notice">
          <strong>No pudimos confirmar que tomaras tu café.</strong>
          <p>El robot regresó a la base. Acércate al mostrador y lo resolvemos de inmediato.</p>
        </div>
      )}

      <div className="panel">
        <ol className="timeline" data-testid="order-timeline">
          {STAGES.map((x, i) => {
            const state = i < s.index ? "done" : i === s.index ? "current" : "todo";
            return (
              <li key={x.key} className={state} data-testid={`stage-${x.key}`}>
                <span className="dot">{state === "done" ? <Icon name="check" size={16} /> : <Icon name={x.icon} size={18} />}</span>
                <div><strong>{x.title}</strong></div>
              </li>
            );
          })}
        </ol>
        <div className="row-between muted small-text">
          <span>Pedido a las {hms(order.created_at)}</span>
          <span className={`live ${feed.status === "live" ? "on" : ""}`}>{feed.status === "live" ? "● En vivo" : "● Reconectando…"}</span>
        </div>
      </div>

      {(thanks || finished) && (
        <div className="page-foot center column">
          <button className="btn dark big" onClick={onNew} data-testid="new-order"><Icon name="plus" size={18} /> Pedir otro café</button>
          {left != null && <small className="kiosk" data-testid="kiosk">Volviendo al menú en {left} s</small>}
        </div>
      )}
    </section>
  );
}
