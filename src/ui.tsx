import React, { useEffect, useState, useRef, createContext, useContext } from "react";
import {
  LoaderCircle,
  FolderOpen,
  AlertCircle,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import * as apiModule from "./api";
import { animateNumber } from "./motion";
import { api, type Row } from "./api";
// Shared UI primitives used by the main workspace and lazily loaded modules.
export type ContextType = {
  session: Row;
  refresh: () => void;
  notify: (message: string) => void;
  can: (p: string) => boolean;
  navigate: (page: string) => void;
};
export const Ctx = createContext<ContextType>(null!);
export const useApp = () => useContext(Ctx);
export const fmt = (v: unknown) => Number(v || 0).toLocaleString("en-IN");
export const date = (v: string) =>
  v
    ? new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date(v))
    : "Not recorded";
export function Badge({ status, label }: { status: string; label?: string }) {
  return (
    <span className={"badge " + status}>
      {label ||
        (status === "submitted"
          ? "Awaiting approval"
          : status === "manual"
            ? "Manual review"
            : status === "reviewed"
              ? "Ready to import"
              : status.replaceAll("_", " "))}
    </span>
  );
}
export function Button({
  children,
  className = "",
  busy = false,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
  return (
    <button
      className={"button " + className}
      disabled={busy || props.disabled}
      {...props}
    >
      {busy ? <LoaderCircle className="spin" size={17} /> : null}
      {children}
    </button>
  );
}
export function Empty({
  title,
  description,
  icon: Icon = FolderOpen,
  action,
}: {
  title: string;
  description: string;
  icon?: any;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <Icon size={34} strokeWidth={1.3} />
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function ErrorBox({ error }: { error: string }) {
  return error ? (
    <div className="error" role="alert">
      <AlertCircle size={17} />
      {error}
    </div>
  ) : null;
}
export function useData(path: string | null, deps: unknown[] = [], pollMs = 0) {
  const [data, setData] = useState<Row | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) {
      setData(null);
      setLoading(false);
      setError("");
      return;
    }
    let live = true;
    let pending = true;
    setLoading(true);
    setError("");
    const load = () =>
      api(path)
        .then((d) => {
          if (live) {
            setError("");
            setData(d);
            pending = Boolean(
              d.items?.some((item: Row) =>
                ["queued", "processing"].includes(item.status),
              ),
            );
          }
        })
        .catch((e) => {
          if (live) setError(e.message);
        })
        .finally(() => {
          if (live) setLoading(false);
        });
    void load();
    const timer = pollMs
      ? setInterval(() => {
          if (live && pending && !document.hidden) void load();
        }, pollMs)
      : undefined;
    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, [path, tick, pollMs, ...deps]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <span className="loading-mark" aria-hidden="true">
        <LoaderCircle className="spin" />
      </span>
      Loading your workspace…
      <span className="skeleton" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}
/** Number that counts up when it first appears or changes (instant with reduced motion). */
export function CountUp({ value, format = (n: number) => n.toLocaleString("en-IN") }: { value: unknown; format?: (n: number) => string }) {
  const target = Number(value || 0);
  const [shown, setShown] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    const stop = animateNumber(last.current, target, (v) => {
      last.current = v;
      setShown(v);
    });
    return stop;
  }, [target]);
  return <span className="count-up">{format(shown)}</span>;
}
export function Modal({
  title,
  subtitle,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    ref.current?.showModal();
    return () => previous?.focus();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={"modal " + (wide ? "wide" : "")}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <header>
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button
          className="icon-button"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <X size={22} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Pagination({
  data,
  page,
  setPage,
}: {
  data: Row | null;
  page: number;
  setPage: (v: number) => void;
}) {
  if (!data?.total) return null;
  return (
    <div className="pagination">
      <span>
        Showing {fmt((page - 1) * data.limit + 1)}–
        {fmt(Math.min(page * data.limit, data.total))} of {fmt(data.total)}
      </span>
      <div>
        <button
          className="icon-button"
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft size={18} />
        </button>
        <span>Page {page}</span>
        <button
          className="icon-button"
          aria-label="Next page"
          disabled={page * data.limit >= data.total}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight size={18} />
        </button>
      </div>
    </div>
  );
}
export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <p className="eyebrow">{eyebrow || "PARISH WORKSPACE"}</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export const clergyRoleLabels: Record<string, string> = {
  parish_priest: "Parish priest (Vicar)",
  priest_in_charge: "Priest in charge",
  vicar: "Vicar",
  assistant_vicar: "Assistant vicar",
  resident_priest: "Resident priest",
  visiting_priest: "Visiting priest",
  deacon: "Deacon",
  bishop: "Bishop",
  chaplain: "Chaplain",
  religious_sister: "Religious sister",
  religious_brother: "Religious brother",
  other: "Other clergy",
};
export const initials = (name = "") =>
  name
    .replace(/^((Most Rev\.|Very Rev\.|Rev\.|Fr\.|Dn\.|Msgr\.|Sr\.|Br\.|Mother|Mar\b)\s*)+/i, "")
    .split(/\s+/)
    .map((s) => s[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
/** Photo with upload/remove controls for clergy, catechism students and teachers. */
export function ProfilePhoto({
  path,
  name,
  version = 0,
  editable = false,
  size = 96,
  onSaved,
}: {
  path: string;
  name: string;
  version?: number;
  editable?: boolean;
  size?: number;
  onSaved?: () => void;
}) {
  const [current, setCurrent] = useState(version),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => setCurrent(version), [version]);
  const { parishQuery } = apiModule;
  return (
    <div className="profile-photo">
      <div className="profile-photo-frame" style={{ width: size, height: size }}>
        {current ? (
          <img
            src={`/api/v1${path}?v=${current}${parishQuery()}`}
            alt={name}
            loading="lazy"
            width={size}
            height={size}
          />
        ) : (
          <span aria-hidden="true">{initials(name)}</span>
        )}
      </div>
      {editable && (
        <div className="profile-photo-actions">
          <label className={"button secondary small " + (busy ? "busy" : "")}>
            {busy ? "Saving…" : current ? "Change photo" : "Add photo"}
            <input
              aria-label={`Upload photo for ${name}`}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (
                  file.size > 4 * 1024 * 1024 ||
                  !["image/jpeg", "image/png", "image/webp"].includes(file.type)
                ) {
                  setError("Choose a JPEG, PNG or WebP up to 4 MB.");
                  return;
                }
                setBusy(true);
                setError("");
                try {
                  const body = new FormData();
                  body.append("file", file);
                  const r = await api(path, { method: "POST", body });
                  setCurrent(Number(r.photo_version ?? r.version ?? current + 1));
                  onSaved?.();
                } catch (err: any) {
                  setError(err.message);
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
          {current > 0 && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api(path, { method: "DELETE" });
                  setCurrent(0);
                  onSaved?.();
                } catch (err: any) {
                  setError(err.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Remove
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
/** Small avatar used in lists: photo when available, otherwise initials. */
export function Avatar({
  path,
  name,
  version = 0,
  size = 38,
}: {
  path: string;
  name: string;
  version?: number;
  size?: number;
}) {
  return (
    <span className="avatar-chip" style={{ width: size, height: size }}>
      {version ? (
        <img
          src={`/api/v1${path}?v=${version}${apiModule.parishQuery()}`}
          alt=""
          loading="lazy"
          width={size}
          height={size}
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}
export const ageFrom = (birth?: string | null) => {
  if (!birth || !/^\d{4}-\d{2}-\d{2}/.test(birth)) return null;
  const b = new Date(birth.slice(0, 10) + "T00:00:00");
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a >= 0 && a < 150 ? a : null;
};
