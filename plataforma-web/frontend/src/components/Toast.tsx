// Small toast notifications (top-right, auto-dismiss).
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import Icon from "./Icon";

type Tone = "ok" | "bad" | "info" | "warn";
interface ToastItem { id: number; title: string; text?: string; tone: Tone }
const Ctx = createContext<(t: Omit<ToastItem, "id">) => void>(() => undefined);
let seq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((t: Omit<ToastItem, "id">) => {
    const id = ++seq;
    setItems((xs) => [...xs.slice(-3), { ...t, id }]);
    window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), t.tone === "bad" ? 7000 : 4500);
  }, []);
  const icon = { ok: "check", bad: "alert", info: "info", warn: "alert" } as const;
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`} data-testid="toast" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}>
            <Icon name={icon[t.tone]} size={20} />
            <div><strong>{t.title}</strong>{t.text && <span>{t.text}</span>}</div>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
