// Dispatch / cancel / RETIRADO actions shared by Overview and Live orders, with toasts.
import { useState } from "react";
import { dispatchOrder, postJson, sendRetirado } from "../../api/http";
import { useToast } from "../../components/Toast";
import { cupLabel, REASONS, robotLabel } from "../../i18n/labels";
import type { AdapterStatus, Catalog, Order, RobotStatus } from "../../types";

/** Order of checks = what the operator must fix first. Mirrors the backend's 409 rules. */
export function dispatchBlocker(o: Order, catalog: Catalog | null, robot: RobotStatus | null,
                                adapter: AdapterStatus | null): string | null {
  if (o.dispatched_at) return "ya despachado";
  if (!catalog) return "cargando catálogo…";
  if (!catalog.dispatch_from.includes(o.status)) return "este pedido no se puede despachar";
  if (!robot || robot.link !== "connected") return "robot desconectado";
  if (!robot.free) return `robot: ${robotLabel(robot.state)}`;
  if (!adapter) return "estado del vaso desconocido…";
  if (adapter.dispatch_requires_cup && adapter.state !== "CUP_VERIFIED") return `coloca el vaso: ${cupLabel(adapter.state).toLowerCase()}`;
  return null;
}

export function useOrderActions() {
  const toast = useToast();
  const [busy, setBusy] = useState<number | null>(null);

  async function dispatch(o: Order) {
    setBusy(o.id);
    const { status, body } = await dispatchOrder(o.id).catch(() => ({ status: 0, body: null }));
    setBusy(null);
    if (status === 200) toast({ tone: "ok", title: `${o.folio} despachado`, text: `El robot va a la Mesa ${o.table_number}.` });
    else if (status === 401) toast({ tone: "bad", title: "PIN de administrador requerido" });
    else if (body?.reason) toast({ tone: "bad", title: `No se despachó ${o.folio}`, text: REASONS[body.reason] ?? body.reason });
    else toast({ tone: "bad", title: `No se despachó ${o.folio}`,
                 text: String(body?.detail ?? `error de red (${status || "sin conexión"})`).replace(/^NO_CUP: /, "") });
  }

  async function cancel(o: Order) {
    if (!window.confirm(`¿Cancelar el pedido ${o.folio}? El cliente lo verá como cancelado.`)) return;
    setBusy(o.id);
    try {
      await postJson(`/orders/${o.id}/cancel`, {});
      toast({ tone: "info", title: `${o.folio} cancelado` });
    } catch (e) {
      toast({ tone: "bad", title: `No se canceló ${o.folio}`, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  async function retirado(trip?: Order) {
    if (!window.confirm(`¿Confirmas que el cliente tomó el vaso${trip ? ` (${trip.folio})` : ""}?\n` +
                        "Se envía RETIRADO: el robot deja la mesa y regresa a la base.")) return;
    const { status, body } = await sendRetirado().catch(() => ({ status: 0, body: null }));
    if (status === 200) toast({ tone: "ok", title: "RETIRADO enviado", text: "El robot regresa a la base." });
    else toast({ tone: "bad", title: "RETIRADO no aceptado", text: body?.reason ?? body?.detail ?? `error (${status || "red"})` });
  }

  return { dispatch, cancel, retirado, busy };
}

/** The order on the robot now, else the latest dispatched trip that hasn't returned. */
export function currentTrip(orders: Order[], robot: RobotStatus | null): Order | undefined {
  if (robot?.robot_order != null) {
    const o = orders.find((x) => x.robot_msg_id != null && String(x.robot_msg_id) === String(robot.robot_order));
    if (o) return o;
  }
  return orders.find((o) => o.dispatched_at && !o.returned_at && o.status !== "CANCELADA");
}

/** Oldest order still waiting for Dispatch. */
export function nextOrder(orders: Order[], catalog: Catalog | null): Order | undefined {
  const from = catalog?.dispatch_from ?? ["PENDIENTE"];
  return [...orders].filter((o) => !o.dispatched_at && from.includes(o.status))
    .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))[0];
}
