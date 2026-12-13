/**
 * Toasts announced through live regions: success/info use role="status"
 * (polite), errors use role="alert" (assertive). Toasts with an action (Undo)
 * stay longer and are keyboard reachable.
 * 2.5: toasts slide/fade in at the bottom-right, show a thin timer line, and pause
 * their auto-dismiss timer while hovered or focused (never dismissed while focused).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { UserSafeError } from '../../shared/result';
import { IconAlert, IconCheck, IconClose, IconInfo } from '../components/Icons';

export interface Toast {
  id: number;
  /** Auto-dismiss time in ms. */
  ttl?: number;
  kind: 'success' | 'info' | 'error';
  message: string;
  detail?: string | undefined;
  action?: { label: string; run: () => void } | undefined;
}

interface ToastApi {
  show(t: Omit<Toast, 'id'>, ttlMs?: number): void;
  success(message: string, action?: Toast['action']): void;
  error(e: UserSafeError | string): void;
}

const Ctx = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('ToastProvider missing');
  return c;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (t: Omit<Toast, 'id'>, ttlMs?: number) => {
      const id = next.current++;
      const ttl = ttlMs ?? (t.action ? 10_000 : t.kind === 'error' ? 9_000 : 5_000);
      setToasts((ts) => [...ts.slice(-3), { ...t, id, ttl }]);
    },
    [],
  );
  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (message, action) => show({ kind: 'success', message, action }),
      error: (e) =>
        typeof e === 'string'
          ? show({ kind: 'error', message: e })
          : show({ kind: 'error', message: e.message, detail: e.recovery }),
    }),
    [show],
  );
  const polite = toasts.filter((t) => t.kind !== 'error');
  const assertive = toasts.filter((t) => t.kind === 'error');
  const render = (t: Toast) => (
    <ToastItem key={t.id} toast={t} onDismiss={dismiss}>
      {t.kind === 'error' ? <IconAlert /> : t.kind === 'success' ? <IconCheck /> : <IconInfo />}
      <div className="toast-body">
        <p>{t.message}</p>
        {t.detail && <p className="toast-detail">{t.detail}</p>}
      </div>
      {t.action && (
        <button
          type="button"
          className="button button-small"
          onClick={() => {
            t.action?.run();
            dismiss(t.id);
          }}
        >
          {t.action.label}
        </button>
      )}
      <button
        type="button"
        className="icon-button"
        aria-label="Dismiss notification"
        onClick={() => dismiss(t.id)}
      >
        <IconClose size={14} />
      </button>
    </ToastItem>
  );
  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="toast-region">
        <div role="status" aria-live="polite">
          {polite.map(render)}
        </div>
        <div role="alert" aria-live="assertive">
          {assertive.map(render)}
        </div>
      </div>
    </Ctx.Provider>
  );
}

/** One toast: its timer runs only while it is neither hovered nor focused. */
function ToastItem({
  toast,
  onDismiss,
  children,
}: {
  toast: Toast;
  onDismiss: (id: number) => void;
  children: ReactNode;
}) {
  const ttl = toast.ttl ?? 5_000;
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const paused = hover || focus;
  const remaining = useRef(ttl);
  const startedAt = useRef(0);
  useEffect(() => {
    if (paused) return;
    startedAt.current = Date.now();
    const h = setTimeout(() => onDismiss(toast.id), remaining.current);
    return () => {
      clearTimeout(h);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current));
    };
  }, [paused, onDismiss, toast.id]);
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- hover/focus only pause the auto-dismiss timer; the toast's buttons are the interactive parts
    <div
      className={`toast toast-${toast.kind}`}
      data-paused={paused ? 'true' : 'false'}
      style={{ '--toast-ttl': `${ttl}ms` } as CSSProperties}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
      }}
    >
      {children}
      <span className="toast-timer" aria-hidden="true" />
    </div>
  );
}
