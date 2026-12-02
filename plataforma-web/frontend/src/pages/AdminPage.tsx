// Admin (Spanish). One live feed (/api/ws/admin) shared by every tab; tab in the URL (?tab=...).
// "Inicio" (Control Center) is the default. Optional admin PIN (backend ADMIN_PIN) gates the page.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { checkAdmin, getJson, setAdminPin } from "../api/http";
import { useOrdersFeed } from "../api/ws";
import Icon from "../components/Icon";
import { useToast } from "../components/Toast";
import { cupLabel, returnLabel, robotLabel } from "../i18n/labels";
import type { AdapterEventRow, Catalog, CafeTable, Order } from "../types";
import FinanceTab from "./admin/FinanceTab";
import OrderLogTab from "./admin/OrderLogTab";
import OrdersTab from "./admin/OrdersTab";
import HomeTab from "./admin/HomeTab";
import LiveTab from "./admin/LiveTab";
import QualityTab from "./admin/QualityTab";
import RobotTab from "./admin/RobotTab";
import SessionsTab from "./admin/SessionsTab";
import SystemTab from "./admin/SystemTab";
import TablesTab from "./admin/TablesTab";

const TABS = [
  { key: "home", label: "Inicio", icon: "home" },
  { key: "live", label: "Operación", icon: "route" },
  { key: "orders", label: "Pedidos", icon: "coffee" },
  { key: "tables", label: "Mesas", icon: "table" },
  { key: "quality", label: "Peso y calidad", icon: "scale" },
  { key: "robot", label: "Robot", icon: "robot" },
  { key: "finance", label: "Finanzas", icon: "wallet" },
  { key: "log", label: "Bitácora", icon: "list" },
  { key: "sessions", label: "Sesiones", icon: "calendar" },
  { key: "system", label: "Sistema", icon: "info" },
] as const;
export type TabKey = (typeof TABS)[number]["key"];
export type Feed = ReturnType<typeof useOrdersFeed>;

export interface TabProps {
  feed: Feed;
  catalog: Catalog | null;
  now: number;
  history: Order[];
  go: (tab: TabKey) => void;
}

/** Orders for history tabs: last 500 from REST, kept up to date by the live feed. */
function useHistory(feed: Feed): Order[] {
  const [rest, setRest] = useState<Order[]>([]);
  useEffect(() => {
    if (feed.status !== "live") return;
    getJson<Order[]>("/orders?limit=500").then(setRest).catch(() => undefined);
  }, [feed.status]);
  const byId = new Map<number, Order>();
  [...rest, ...feed.orders].forEach((o) => {
    const p = byId.get(o.id);
    if (!p || o.updated_at >= p.updated_at) byId.set(o.id, o);
  });
  return [...byId.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

/** Toasts for what the operator must notice: new orders, arrivals, returns, errors, lost links. */
function useEventToasts(feed: Feed) {
  const toast = useToast();
  const seen = useRef<Set<number>>(new Set());
  const prev = useRef<{ state?: string | null; link?: string; scale?: string; returned: Set<number> }>({ returned: new Set() });
  useEffect(() => {
    feed.newIds.forEach((id) => {
      if (seen.current.has(id)) return;
      seen.current.add(id);
      const o = feed.orders.find((x) => x.id === id);
      if (o) toast({ tone: "info", title: `Nuevo pedido ${o.folio}`, text: `Mesa ${o.table_number}${o.customer_name ? ` · ${o.customer_name}` : ""}` });
    });
  }, [feed.newIds]); // eslint-disable-line
  useEffect(() => {
    const r = feed.robot;
    if (!r) return;
    const p = prev.current;
    if (p.link === "connected" && r.link !== "connected") toast({ tone: "bad", title: "Robot desconectado", text: "Revisa main_real.py y la red." });
    if (p.link && p.link !== "connected" && r.link === "connected") toast({ tone: "ok", title: "Robot conectado" });
    if (p.state !== undefined && r.state !== p.state) {
      if (r.state === "EN_MESA") toast({ tone: "ok", title: "El robot llegó a la mesa" });
      if (r.state === "ERROR") {
        const o = feed.orders.find((x) => r.robot_order != null && String(x.robot_msg_id) === String(r.robot_order) && !x.delivered_at);
        toast({ tone: "bad", title: "Robot en ERROR", text: `${o ? `${o.folio} queda como No entregado. ` : ""}Lleva el robot a la base y reinicia main_real.py.` });
      }
      if (r.state === "DETENIDO") toast({ tone: "warn", title: "Robot detenido" });
    }
    p.state = r.state;
    p.link = r.link;
  }, [feed.robot]); // eslint-disable-line
  useEffect(() => {
    const s = feed.scale?.link;
    if (prev.current.scale === "live" && s === "no_data") toast({ tone: "bad", title: "Báscula sin datos", text: "Revisa el HC-05 y scale_bridge." });
    prev.current.scale = s;
  }, [feed.scale?.link]); // eslint-disable-line
  useEffect(() => {
    feed.orders.forEach((o) => {
      if (o.return_cause && !prev.current.returned.has(o.id)) {
        prev.current.returned.add(o.id);
        if (feed.status === "live" && Date.now() - Date.parse(o.updated_at) < 15_000)
          toast(o.return_cause === "timeout" && !o.delivered_at
            ? { tone: "warn", title: `${o.folio}: nadie tomó el vaso`, text: "Se acabó el tiempo de espera; el robot regresa con el café." }
            : { tone: "info", title: `${o.folio}: el robot regresa`, text: returnLabel(o.return_cause) });
      }
    });
  }, [feed.orders]); // eslint-disable-line
}

function PinGate({ onOk }: { onOk: () => void }) {
  const [pin, setPin] = useState("");
  const [bad, setBad] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await checkAdmin(pin).catch(() => false);
    if (ok) { setAdminPin(pin); onOk(); } else setBad(true);
  }
  return (
    <section className="page narrow">
      <form className="panel pin-card" onSubmit={submit}>
        <span className="hero-icon"><Icon name="lock" size={28} /></span>
        <h2>Acceso de administración</h2>
        <p className="muted">Escribe el PIN de administrador.</p>
        <input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => { setPin(e.target.value); setBad(false); }}
               aria-label="PIN" data-testid="pin" />
        {bad && <p className="error">PIN incorrecto.</p>}
        <button className="btn dark wide" type="submit">Entrar</button>
      </form>
    </section>
  );
}

export default function AdminPage() {
  const [auth, setAuth] = useState<"checking" | "ok" | "pin">("checking");
  useEffect(() => {
    checkAdmin().then((ok) => setAuth(ok ? "ok" : "pin")).catch(() => setAuth("ok")); // backend down: the page shows it
  }, []);
  if (auth === "checking") return <section className="page"><p className="muted center">Cargando…</p></section>;
  if (auth === "pin") return <PinGate onOk={() => setAuth("ok")} />;
  return <AdminHome />;
}

function AdminHome() {
  const feed = useOrdersFeed();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "home") as TabKey;
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [now, setNow] = useState(Date.now());
  const history = useHistory(feed);
  const { status, mergeAdapterEvents, setTables } = feed;
  useEventToasts(feed);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(t);
  }, []);

  // catalog + adapter history + tables, (re)loaded on every (re)connection and retried until they succeed
  useEffect(() => {
    if (status !== "live") return;
    let stopped = false;
    let timer: number | undefined;
    const load = async (attempt: number) => {
      const [cat, hist, tabs] = await Promise.allSettled([
        getJson<Catalog>("/catalog"),
        getJson<AdapterEventRow[]>("/adapter/events?minutes=720&limit=2000"),
        getJson<CafeTable[]>("/tables"),
      ]);
      if (stopped) return;
      if (cat.status === "fulfilled") setCatalog(cat.value);
      if (hist.status === "fulfilled") mergeAdapterEvents(hist.value);
      if (tabs.status === "fulfilled") setTables(tabs.value);
      if ([cat, hist, tabs].some((r) => r.status === "rejected"))
        timer = window.setTimeout(() => load(attempt + 1), Math.min(1000 * 2 ** attempt, 10_000));
    };
    load(0);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [status, mergeAdapterEvents, setTables]);

  const go = (t: TabKey) => { setParams({ tab: t }); window.scrollTo({ top: 0 }); };
  const props: TabProps = { feed, catalog, now, history, go };
  const r = feed.robot, a = feed.adapter;
  return (
    <div className="admin">
      <div className="subnav">
        <div className="subnav-inner wide">
          {TABS.map((t) => (
            <button key={t.key} className={`tab ${tab === t.key ? "active" : ""}`} data-testid={`tab-${t.key}`} onClick={() => go(t.key)}>
              <Icon name={t.icon} size={16} /> <span className="tab-text">{t.label}</span>
            </button>
          ))}
          <span className="status-chips">
            <span className={`chip-status ${r?.link === "connected" ? "ok" : "bad"}`} title={r?.state ?? ""}>
              <Icon name="robot" size={14} /> {r?.link === "connected" ? robotLabel(r.state) : "Robot desconectado"}</span>
            <span className={`chip-status ${a?.state === "CUP_VERIFIED" ? "ok" : ""}`}><Icon name="cup" size={14} /> {cupLabel(a?.state)}</span>
            <span className={`live ${status === "live" ? "on" : ""}`} data-testid="feed-status">
              {status === "live" ? "● En vivo" : status === "connecting" ? "Conectando…" : "● Reconectando…"}
            </span>
          </span>
        </div>
      </div>
      {tab === "home" && <HomeTab {...props} />}
      {tab === "live" && <LiveTab {...props} />}
      {tab === "orders" && <OrdersTab {...props} />}
      {tab === "tables" && <TablesTab {...props} />}
      {tab === "quality" && <QualityTab {...props} />}
      {tab === "robot" && <RobotTab {...props} />}
      {tab === "finance" && <FinanceTab {...props} />}
      {tab === "log" && <OrderLogTab {...props} />}
      {tab === "sessions" && <SessionsTab />}
      {tab === "system" && <SystemTab />}
    </div>
  );
}
