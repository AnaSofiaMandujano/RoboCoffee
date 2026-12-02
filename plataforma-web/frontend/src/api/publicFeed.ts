// Customer live feed over /api/ws/public (Phase 6): table occupancy, the customer's own order
// progress and the robot/adapter state names. Reconnects automatically; each connection resends tables.
import { useEffect, useState } from "react";
import type { CafeTable, FeedStatus, PublicMessage, PublicOrder, PublicRobot } from "../types";

export interface PublicFeed {
  status: FeedStatus;
  tables: CafeTable[] | null;
  robot: PublicRobot | null;
  adapterState: string | null;
  orders: Record<number, PublicOrder>; // orders seen on this connection, by id
  tick: number;                        // increments on every order.progress (any order)
  resetCount: number;                  // increments on demo.reset
}

export function usePublicFeed(): PublicFeed {
  const [status, setStatus] = useState<FeedStatus>("connecting");
  const [tables, setTables] = useState<CafeTable[] | null>(null);
  const [robot, setRobot] = useState<PublicFeed["robot"]>(null);
  const [adapterState, setAdapterState] = useState<string | null>(null);
  const [orders, setOrders] = useState<Record<number, PublicOrder>>({});
  const [tick, setTick] = useState(0);
  const [resetCount, setResetCount] = useState(0);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let stopped = false;
    let retry = 1000;
    let retryTimer: number | undefined;
    let ping: number | undefined;
    const connect = () => {
      const scheme = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${scheme}://${location.host}/api/ws/public`);
      ws.onopen = () => {
        retry = 1000;
        setStatus("live");
        ping = window.setInterval(() => ws?.send("ping"), 25_000);
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data) as PublicMessage;
        if (msg.type === "tables.updated") setTables(msg.data.tables);
        else if (msg.type === "robot.progress") setRobot(msg.data);
        else if (msg.type === "adapter.progress") setAdapterState(msg.data.state);
        else if (msg.type === "order.progress") {
          setOrders((o) => ({ ...o, [msg.data.id]: { ...o[msg.data.id], ...msg.data } }));
          setTick((t) => t + 1);
        } else if (msg.type === "demo.reset") {
          setOrders({});
          setResetCount((n) => n + 1);
        }
      };
      ws.onclose = () => {
        window.clearInterval(ping);
        if (stopped) return;
        setStatus("reconnecting");
        retryTimer = window.setTimeout(connect, retry);
        retry = Math.min(retry * 2, 10_000);
      };
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(ping);
      ws?.close();
    };
  }, []);

  return { status, tables, robot, adapterState, orders, tick, resetCount };
}
