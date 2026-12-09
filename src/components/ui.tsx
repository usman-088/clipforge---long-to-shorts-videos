"use client";

import clsx from "clsx";
import { Loader2, X } from "lucide-react";
import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

export const cn = clsx;

type Variant = "primary" | "secondary" | "ghost" | "danger";
export function Button({
  variant = "secondary",
  size = "md",
  loading,
  icon,
  className,
  children,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg"; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer whitespace-nowrap",
        size === "sm" && "h-8 px-3 text-xs",
        size === "md" && "h-9 px-4 text-sm",
        size === "lg" && "h-11 px-5 text-sm",
        variant === "primary" && "brand-gradient text-white shadow-lg shadow-brand/20 hover:brightness-110",
        variant === "secondary" && "border border-line bg-panel-2 text-fg hover:border-[#343a50] hover:bg-[#1b1f2b]",
        variant === "ghost" && "text-muted hover:bg-panel-2 hover:text-fg",
        variant === "danger" && "border border-bad/30 bg-bad/10 text-red-300 hover:bg-bad/20",
        className,
      )}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function Card({ className, children, title, action, pad = true }: { className?: string; children: ReactNode; title?: ReactNode; action?: ReactNode; pad?: boolean }) {
  return (
    <section className={cn("rounded-2xl border border-line bg-panel", className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
          {action}
        </header>
      )}
      <div className={cn(pad && "p-5")}>{children}</div>
    </section>
  );
}

const STATUS: Record<string, string> = {
  ready: "bg-ok/15 text-green-300 border-ok/25",
  done: "bg-ok/15 text-green-300 border-ok/25",
  published: "bg-ok/15 text-green-300 border-ok/25",
  recording: "bg-bad/15 text-red-300 border-bad/30",
  running: "bg-brand/15 text-violet-300 border-brand/30",
  rendering: "bg-brand/15 text-violet-300 border-brand/30",
  uploading: "bg-brand/15 text-violet-300 border-brand/30",
  downloading: "bg-brand/15 text-violet-300 border-brand/30",
  transcribing: "bg-brand/15 text-violet-300 border-brand/30",
  analyzing: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  processing: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  queued: "bg-warn/10 text-amber-300 border-warn/25",
  scheduled: "bg-warn/10 text-amber-300 border-warn/25",
  starting: "bg-warn/10 text-amber-300 border-warn/25",
  stopping: "bg-warn/10 text-amber-300 border-warn/25",
  suggested: "bg-panel-2 text-muted border-line",
  failed: "bg-bad/15 text-red-300 border-bad/30",
  canceled: "bg-panel-2 text-muted border-line",
  stopped: "bg-panel-2 text-muted border-line",
};
export function Badge({ status, children, className }: { status?: string; children?: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize",
        STATUS[status ?? ""] ?? "bg-panel-2 text-muted border-line",
        className,
      )}
    >
      {status === "recording" && <span className="size-1.5 animate-pulse rounded-full bg-red-400" />}
      {["running", "rendering", "uploading", "downloading", "transcribing", "analyzing"].includes(status ?? "") && (
        <Loader2 className="size-3 animate-spin" />
      )}
      {children ?? status}
    </span>
  );
}

const field =
  "w-full rounded-lg border border-line bg-bg px-3 text-sm text-fg placeholder:text-[#5b6178] outline-none transition focus:border-brand/60 focus:ring-2 focus:ring-brand/20";

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cn(field, "h-9", className)} />;
}
export function Textarea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...p} className={cn(field, "py-2", className)} />;
}
export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...p} className={cn(field, "h-9", className)}>
      {children}
    </select>
  );
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-[#646a82]">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2.5 text-sm cursor-pointer">
      <span className={cn("relative h-5 w-9 rounded-full transition", checked ? "brand-gradient" : "bg-line")}>
        <span className={cn("absolute top-0.5 size-4 rounded-full bg-white shadow transition-all", checked ? "left-[18px]" : "left-0.5")} />
      </span>
      {label && <span className="text-fg/90">{label}</span>}
    </button>
  );
}

export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-line", className)}>
      <div className="progress-anim h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }} />
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line px-6 py-14 text-center">
      {icon && <div className="mb-3 text-muted">{icon}</div>}
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1.5 max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        className={cn("max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-line bg-panel shadow-2xl", wide ? "max-w-4xl" : "max-w-lg")}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h3 className="font-semibold">{title}</h3>
          <button onClick={onClose} className="rounded-md p-1 text-muted hover:bg-panel-2 hover:text-fg cursor-pointer">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Alert({ kind = "info", children }: { kind?: "info" | "error" | "success" | "warn"; children: ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-xl border px-4 py-3 text-sm",
        kind === "info" && "border-brand/25 bg-brand/10 text-violet-200",
        kind === "error" && "border-bad/30 bg-bad/10 text-red-200",
        kind === "success" && "border-ok/30 bg-ok/10 text-green-200",
        kind === "warn" && "border-warn/30 bg-warn/10 text-amber-200",
      )}
    >
      {children}
    </div>
  );
}
