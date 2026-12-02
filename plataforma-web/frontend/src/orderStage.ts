// Customer-facing order stages, derived ONLY from real data: the order's timestamps (backend trip
// lifecycle), the robot state and the adapter state. No simulated progress. Used by the customer
// page and the admin Current Trip card.
import type { PublicOrder, PublicRobot } from "./types";

export type StageKey =
  | "preparing" | "ready" | "transit" | "at_table" | "waiting" | "collected" | "returning" | "completed";

export const STAGES: { key: StageKey; title: string; text: string; icon: string }[] = [
  { key: "preparing", title: "Preparando tu pedido", text: "Nuestro barista está preparando tu café.", icon: "coffee" },
  { key: "ready", title: "Listo para salir", text: "Tu vaso ya está en el robot y fue verificado.", icon: "check" },
  { key: "transit", title: "En camino", text: "El robot lleva tu café a tu mesa.", icon: "robot" },
  { key: "at_table", title: "En tu mesa", text: "¡El robot llegó! Tu café está aquí.", icon: "pin" },
  { key: "waiting", title: "Toma tu café", text: "Por favor, toma tu vaso del robot.", icon: "hand" },
  { key: "collected", title: "Café entregado", text: "¡Disfrútalo!", icon: "heart" },
  { key: "returning", title: "Regresando a base", text: "El robot regresa a la base.", icon: "back" },
  { key: "completed", title: "Completado", text: "Gracias por visitar RoboCoffee.", icon: "star" },
];

export type Outcome = "ok" | "cancelled" | "expired" | "failed" | "not_collected";

/** Order statuses that end an order WITHOUT a delivery (order_config.json, 6.2/6.3). */
export const FAILED_STATUSES = ["NO_ENTREGADO", "NO_RECOGIDO"];

export interface StageInfo {
  stage: StageKey;
  index: number;
  outcome: Outcome;
  waitingSince: string | null; // for the "waiting for pickup" timer
  gotIt: boolean;              // cup lifted, confirmation in progress (instant feedback)
  onTrip: boolean;             // the robot is on THIS order's trip
}

type RobotLike = Pick<PublicRobot, "state" | "robot_order"> | null;

export function stageOf(o: PublicOrder, robot: RobotLike, adapterState: string | null, ahead = 0): StageInfo {
  const onTrip = !!robot && o.robot_msg_id != null && String(robot.robot_order) === String(o.robot_msg_id);
  const at = (stage: StageKey, outcome: Outcome = "ok", waitingSince: string | null = null, gotIt = false): StageInfo =>
    ({ stage, index: STAGES.findIndex((s) => s.key === stage), outcome, waitingSince, gotIt, onTrip });
  if (o.status === "CANCELADA" || o.status === "RECHAZADA") return at("preparing", "cancelled");
  // 6.3: delivery failed (robot ERROR, or trip cancelled on the robot): show it NOW, whatever the stage
  if (!o.delivered_at && o.status === "NO_ENTREGADO") return at(o.returned_at ? "completed" : "transit", "failed");
  // 6.2: pickup window over (robot left the table by its t_entrega): show it NOW, not at the base
  if (!o.delivered_at && (o.status === "NO_RECOGIDO" || o.return_cause === "timeout"))
    return at(o.returned_at ? "completed" : "returning", "expired");
  if (o.returned_at) return at(o.delivered_at ? "completed" : "returning", o.delivered_at ? "ok" : "not_collected");
  if (o.delivered_at) return at(onTrip && robot?.state === "REGRESO_BASE" ? "returning" : "collected");
  const lifted = onTrip && (adapterState === "PICKUP_CONFIRMING" || adapterState === "PICKUP_CONFIRMED");
  if (o.pickup_pending_at) return at("waiting", "ok", o.arrived_at ?? o.pickup_pending_at, lifted);
  if (o.arrived_at) return at("at_table", "ok", o.arrived_at, lifted);
  if (o.dispatched_at) return at("transit");
  // Not dispatched yet. "Ready" only for the NEXT order in line (6.1): Dispatch pressed, or a verified
  // cup on the adapter while no other order is waiting before this one.
  if (o.ready_at || (adapterState === "CUP_VERIFIED" && ahead === 0)) return at("ready");
  return at("preparing");
}
