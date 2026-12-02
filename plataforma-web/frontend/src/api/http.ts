// All REST calls go to /api, which Vite proxies to the backend.

/** Turns FastAPI error bodies ({detail: string | [{msg}]}) into a readable message. */
async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body.detail === "string") return body.detail;
    if (Array.isArray(body.detail))
      return body.detail.map((d: { msg?: string }) => d.msg?.replace(/^Value error, /, "")).join("; ");
  } catch {
    /* not JSON */
  }
  return `${res.status} ${res.statusText}`;
}

export async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`);
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as T;
}

// 6.1: admin PIN (settings.admin_pin), kept for this browser tab only, sent on admin actions.
const PIN_KEY = "robocoffee.adminPin";
export function adminPin(): string {
  try { return sessionStorage.getItem(PIN_KEY) ?? ""; } catch { return ""; }
}
export function setAdminPin(pin: string) {
  try { sessionStorage.setItem(PIN_KEY, pin); } catch { /* private mode: PIN asked again on reload */ }
}
function headers(json: boolean): Record<string, string> {
  const h: Record<string, string> = json ? { "Content-Type": "application/json" } : {};
  const pin = adminPin();
  if (pin) h["X-Admin-Pin"] = pin;
  return h;
}

export async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: "POST",
    headers: headers(true),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()) as T;
}

export async function sendJson<T>(method: "PUT" | "DELETE", path: string, body?: unknown): Promise<T | null> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: headers(body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.status === 204 ? null : ((await res.json()) as T);
}

/** Local HH:MM:SS of a UTC ISO timestamp. */
export function hms(iso: string | null): string {
  return iso ? new Date(iso).toLocaleTimeString("es-MX", { hour12: false }) : "—";
}

/** Seconds between two ISO timestamps (or until now). */
export function secondsBetween(a: string | null, b: string | null | number): number | null {
  if (!a) return null;
  const end = typeof b === "number" ? b : b ? Date.parse(b) : null;
  return end == null ? null : Math.max(0, (end - Date.parse(a)) / 1000);
}

export function duration(s: number | null): string {
  if (s == null) return "—";
  const r = Math.round(s);
  if (r < 60) return `${r} s`;
  const m = Math.floor(r / 60);
  return m < 60 ? `${m} min ${String(r % 60).padStart(2, "0")} s` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** GET /api/admin/check with the stored PIN: true if accepted (or no PIN configured). */
export async function checkAdmin(pin?: string): Promise<boolean> {
  const h = headers(false);
  if (pin !== undefined) h["X-Admin-Pin"] = pin;
  const res = await fetch("/api/admin/check", { headers: h });
  if (res.ok) return true;
  if (res.status === 401) return false;
  throw new Error(`${res.status}`);
}

export function money(v: number, currency = "MXN"): string {
  return v.toLocaleString("es-MX", { style: "currency", currency, minimumFractionDigits: 2 });
}

/** POST /api/orders/{id}/dispatch. Returns the HTTP status and body; never throws for 4xx/5xx. */
export async function dispatchOrder(orderId: number): Promise<{ status: number; body: any }> {
  const res = await fetch(`/api/orders/${orderId}/dispatch`, { method: "POST", headers: headers(false) });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* empty */
  }
  return { status: res.status, body };
}

/** POST /api/robot/retirado (manual pickup). Returns status and body; never throws for 4xx/5xx. */
export async function sendRetirado(): Promise<{ status: number; body: any }> {
  const res = await fetch("/api/robot/retirado", { method: "POST", headers: headers(false) });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* empty */
  }
  return { status: res.status, body };
}

/** UTC ISO timestamp -> local date/time of this computer, e.g. 17/11/2026, 03:41:20 */
export function localTime(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString("es-MX", { hour12: false }) : "—";
}

/** UTC ISO timestamp -> HH:MM:SS.mmm in this computer's local time. */
export function clockMs(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleTimeString("es-MX", { hour12: false }) + "." + String(d.getMilliseconds()).padStart(3, "0");
}
