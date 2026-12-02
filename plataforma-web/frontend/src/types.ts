// Mirrors backend responses (backend/app/schemas.py and order_config.py).

export interface Health {
  status: "ok" | "degraded";
  version: string;
  time_utc: string;
  database: { status: "ok" | "error"; db_time?: string; schema_revision?: string | null; detail?: string };
  robot: { host: string; port: number; link: string; state: string | null };
  scale: { link: "live" | "no_data" | "never"; source: string | null; age_s: number | null;
           readings_received: number; stale_after_s: number };
  adapter: { mode: string; state: string; auto_return: boolean };
  realtime: { admin_clients: number };
}

// ---- WebSocket /api/ws/admin (docs/websocket.md). Envelope: {type, ts (UTC ISO), data}
export type ServerMessage =
  | { type: "hello"; ts: string; data: { version: string; snapshot_limit: number } }
  | { type: "snapshot"; ts: string; data: { orders: Order[] } }
  | { type: "order.created"; ts: string; data: Order }
  | { type: "order.updated"; ts: string; data: Order }
  | { type: "robot.status"; ts: string; data: RobotStatus }
  | { type: "scale.status"; ts: string; data: ScaleStatus }
  | { type: "scale.reading"; ts: string; data: ScaleReading }
  | { type: "adapter.status"; ts: string; data: AdapterStatus }
  | { type: "adapter.event"; ts: string; data: AdapterEventRow }
  | { type: "tables.updated"; ts: string; data: { tables: CafeTable[] } }
  | { type: "demo.reset"; ts: string; data: { orders_deleted: number } }
  | { type: "pong"; ts: string; data: Record<string, never> }
  | { type: "error"; ts: string; data: { detail: string } };

export type FeedStatus = "connecting" | "live" | "reconnecting";

export interface Product {
  code: string;
  name: string;
  // presentation only (Phase 6)
  price: number;
  description: string;
  ingredients: string[];
  tag: string;
  nominal_weight_g: number | null; // cup + drink + lid
  tolerance_g: number;
}

// Phase 6: café tables (GET /api/tables, WS "tables.updated" on both feeds)
export interface CafeTable {
  number: number;
  name: string;
  seats: number;
  occupied: boolean;
  deliverable: boolean; // the robot has a route to it
  available: boolean;   // deliverable and not occupied
  distance_m: number | null;
  updated_at: string | null;
}

// Phase 6: Robot sheet (GET/POST /api/sessions)
export interface RobotSession {
  id: number;
  day: string;
  shift_start: string | null;
  shift_end: string | null;
  recharges: number;
  recharge_min: number;
  downtime_min: number;
  notes: string | null;
}

export interface PublicRobot { link: RobotStatus["link"]; state: string | null; robot_order: number | null; x: number | null }

// 6.1: GET /api/recipes
export interface RecipeRow {
  code: string;
  name: string;
  nominal_weight_g: number | null;
  tolerance_g: number;
  source: "calibrated" | "default";
  samples: number | null;
  updated_at: string | null;
  measured: { n: number; excluded: number; mean: number | null; sd: number | null; min: number | null; max: number | null };
  suggested_tolerance_g: number | null;
  limits: { weight_min_g: number; weight_max_g: number; tol_min_g: number; tol_max_g: number };
}

// Phase 6: customer feed /api/ws/public
export type PublicOrder = Pick<Order, "id" | "folio" | "product_code" | "table_number" | "status" | "created_at" |
  "ready_at" | "loaded_at" | "dispatched_at" | "arrived_at" | "pickup_pending_at" | "delivered_at" |
  "delivered_source" | "returned_at" | "incident" | "robot_msg_id" | "return_cause" | "distance_m"> & {
  ahead?: number; // only from GET /progress: pending orders before this one
};
export type PublicMessage =
  | { type: "tables.updated"; ts: string; data: { tables: CafeTable[] } }
  | { type: "order.progress"; ts: string; data: PublicOrder }
  | { type: "robot.progress"; ts: string; data: PublicRobot }
  | { type: "demo.reset"; ts: string; data: { orders_deleted: number } }
  | { type: "adapter.progress"; ts: string; data: { state: string } }
  | { type: "pong"; ts: string; data: Record<string, never> };

export interface Table {
  number: number;
  robot_destination: string;
  distance_m: number;
}

export interface Catalog {
  currency: string;
  products: Product[];
  tables: Table[];
  statuses: string[]; // provisional names, from order_config.json
  initial_status: string;
  dispatch_from: string[];
  dispatched_status: string;
}

// GET /api/robot and WebSocket "robot.status" (from ClienteRobot.resumen())
export interface RobotStatus {
  host: string;
  port: number;
  link: "connected" | "disconnected" | "unavailable";
  state: string | null;          // robot FSM state: ESPERANDO_ORDEN, RECORRIDO_MESA_2, EN_MESA, ...
  robot_order: number | null;    // = Order.robot_msg_id of the current trip
  battery_v: number | null;
  pose: { x: number; y: number; th: number } | null;
  error: string | null;
  free: boolean;                 // connected and ESPERANDO_ORDEN
  last_message_at: string | null;
}

// Scale live view (5.1c): GET /api/scale, WebSocket "scale.status" / "scale.reading"
export interface ScaleReading {
  grams: number;
  raw: string | null;
  received_at: string; // PC time (UTC) when the bridge read the line from the COM port
  source: string;      // e.g. "COM5"
}

export interface ScaleStatus {
  link: "never" | "live" | "no_data";
  source: string | null;
  last_reading: ScaleReading | null;
  age_s: number | null;           // seconds since the newest reading ARRIVED at the backend
  ingest_delay_s: number | null;  // backend time - PC reception time of the newest reading
  readings_received: number;
  stale_after_s: number;
}

// Adapter state machine (5.2/5.3): GET /api/adapter, WebSocket "adapter.status" / "adapter.event"
export interface AdapterEventRow {
  id: number;
  at: string;                 // UTC: reading time (PC) or backend time for robot changes
  mode: string;               // "shadow": nothing was sent to the robot
  from_state: string | null;
  to_state: string;
  cause: string;
  action: string | null;      // LOAD_WEIGHT, DELIVERY_WEIGHT, PICKUP_CONFIRMED, PICKUP_BLOCKED, INCIDENT, WINDOW_RESTART
  value: number | null;
  grams: number | null;
  robot_state: string | null;
  robot_msg_id: number | null;
  order_id: number | null;
}

export interface AdapterStatus {
  mode: "shadow" | "active" | "off";
  state: string;
  armed: boolean;
  trip_order: number | null;  // robot_msg_id of the current trip
  robot_state: string | null;
  robot_order: number | null;
  last_grams: number | null;
  window_frames: number;
  pickup_pending_since: number | null; // epoch seconds: waiting for the customer since (display only)
  counters: Record<string, number>;
  config: Record<string, number>;
  fresh_max_age_s: number;
  auto_return: boolean;            // 6.1: ADAPTER_MODE=active
  return_grace_s: number;
  dispatch_requires_cup: boolean;  // Phase 6: Dispatch only with a verified cup
  dispatch_blocker: string | null; // backend's reason why Dispatch would be refused now
  recent_events: AdapterEventRow[];
}

// POST /api/orders/{id}/dispatch (200 / 409 / 504 share this body; 503/404 use {detail})
export interface DispatchResult {
  ok: boolean;
  robot_msg_id: number;
  reason: string;
  robot_state: string | null;
  order: Order;
}

export interface OrderCreate {
  product_code: string;
  table_number: number;
  customer_name?: string | null;
  notes?: string | null;
}

export interface Order {
  id: number;
  folio: string;
  product_code: string;
  table_number: number;
  distance_m: number;
  customer_name: string | null;
  notes: string | null;
  status: string;
  incident: string | null;
  incident_cause: string | null;
  load_weight_g: number | null;
  delivery_weight_g: number | null;
  robot_msg_id: number | null;
  created_at: string; // ISO 8601, UTC
  updated_at: string;
  ready_at: string | null;          // HoraListo: operator pressed Dispatch (5.5)
  loaded_at: string | null;         // HoraInicioCarga: first stable cup weight (5.5)
  pickup_pending_at: string | null; // waiting for the customer (5.5)
  dispatched_at: string | null;
  arrived_at: string | null;
  delivered_at: string | null;
  delivered_source: "scale" | "admin" | "robot" | null; // who established delivered_at (5.4)
  returned_at: string | null;
  return_cause: string | null; // 6.1: auto_pickup | manual | timeout | external
}
