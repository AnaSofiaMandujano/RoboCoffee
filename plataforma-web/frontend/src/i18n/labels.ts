// Operator/customer-facing Spanish labels for internal codes. Raw codes stay visible only in the
// technical views (Robot status → Detalles técnicos) and as tooltips.

const ROBOT: Record<string, string> = {
  ESPERANDO_ORDEN: "En base, listo",
  EN_MESA: "En la mesa",
  REGRESO_BASE: "Regresando a base",
  DETENIDO: "Detenido",
  ERROR: "Error",
};
export function robotLabel(s: string | null | undefined): string {
  if (!s) return "Sin datos";
  const m = /^RECORRIDO_MESA_(\d+)$/.exec(s);
  return m ? `Yendo a Mesa ${m[1]}` : ROBOT[s] ?? s;
}

const STATUS: Record<string, string> = {
  PENDIENTE: "Pendiente",
  DESPACHADA: "Despachado",
  EN_CAMINO: "En camino",
  EN_MESA: "En la mesa",
  ESPERANDO_RETIRO: "Esperando retiro",
  ENTREGADA: "Entregado",
  NO_RECOGIDO: "No recogido",
  NO_ENTREGADO: "No entregado",
  RECHAZADA: "Rechazado",
  CANCELADA: "Cancelado",
};
export const statusLabel = (s: string) => STATUS[s] ?? s;
export function statusTone(s: string): "ok" | "warn" | "bad" | "" {
  if (s === "ENTREGADA") return "ok";
  if (s === "CANCELADA" || s === "RECHAZADA" || s === "NO_ENTREGADO") return "bad";
  if (s === "NO_RECOGIDO") return "warn";
  if (s === "PENDIENTE") return "warn";
  return "";
}

const CUP: Record<string, string> = {
  NO_DATA: "Sin datos de la báscula",
  SENSOR_FAULT: "Lectura anómala",
  EMPTY: "Sin vaso",
  CUP_DETECTED: "Vaso detectado, estabilizando…",
  CUP_VERIFIED: "Vaso verificado",
  IN_TRANSIT: "Vaso en camino",
  AT_TABLE: "Vaso en la mesa",
  PICKUP_PENDING: "Esperando que el cliente lo tome",
  PICKUP_CONFIRMING: "Vaso retirado, confirmando…",
  PICKUP_CONFIRMED: "Retiro confirmado",
  CUP_LOST: "Vaso perdido en el trayecto",
};
export const cupLabel = (s: string | null | undefined) => (s ? CUP[s] ?? s : "Sin datos");

const RETURN: Record<string, string> = {
  auto_pickup: "Retiro detectado (automático)",
  manual: "Botón manual",
  timeout: "Tiempo de espera del robot",
  external: "RETIRADO de otro programa",
};
export const returnLabel = (s: string | null | undefined) => (s ? RETURN[s] ?? s : "—");

const INCIDENT: Record<string, string> = { Ninguna: "Ninguna", "Navegación": "Navegación", Vaso: "Vaso" };
export const incidentLabel = (s: string | null | undefined) => (s ? INCIDENT[s] ?? s : "—");

const SOURCE: Record<string, string> = { scale: "Báscula", admin: "Manual", robot: "Robot" };
export const sourceLabel = (s: string | null | undefined) => (s ? SOURCE[s] ?? s : "—");

export const REASONS: Record<string, string> = {
  OCUPADO: "el robot está ocupado con otro pedido",
  FUERA_DE_BASE: "el robot no está en la base",
  SIN_ENLACE_ROBOT: "el programa del robot no tiene enlace con el OAK9",
  BATERIA_BAJA: "batería baja",
  EN_ERROR: "el robot está en ERROR (llévalo a la base y haz RESET)",
  SIN_RESPUESTA: "sin respuesta: si el robot arranca se confirmará solo; si no, despacha de nuevo",
};
