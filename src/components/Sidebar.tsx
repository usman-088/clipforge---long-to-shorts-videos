"use client";

import clsx from "clsx";
import { Clapperboard, Cpu, Film, LayoutDashboard, ListChecks, Radio, Send, Settings, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { usePoll } from "@/lib/client";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/projects", label: "Videos", icon: Film },
  { href: "/clips", label: "Clip Library", icon: Clapperboard },
  { href: "/live", label: "Live Clipper", icon: Radio },
  { href: "/publish", label: "Publishing", icon: Send },
  { href: "/accounts", label: "Accounts", icon: Users },
  { href: "/jobs", label: "Jobs", icon: ListChecks },
  { href: "/settings", label: "Settings", icon: Settings },
];

interface Stats {
  worker: { online: boolean };
  counts: { jobsActive: number; liveActive: number };
}
interface Gpu {
  available: boolean;
  name?: string;
  utilization?: number;
  memoryUsed?: number;
  memoryTotal?: number;
}

export function Sidebar() {
  const path = usePathname();
  const { data: stats } = usePoll<Stats>("/api/stats", 4000);
  const { data: gpu } = usePoll<Gpu>("/api/gpu", 3000);

  return (
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-[#0c0e14] md:flex">
      <Link href="/" className="flex items-center gap-2.5 px-5 py-5">
        <span className="brand-gradient flex size-9 items-center justify-center rounded-xl shadow-lg shadow-brand/30">
          <Sparkles className="size-5 text-white" />
        </span>
        <span>
          <span className="block text-[15px] font-semibold leading-tight">ClipForge</span>
          <span className="block text-[11px] text-muted">AI Shorts Studio</span>
        </span>
      </Link>

      <nav className="flex-1 space-y-0.5 px-3">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          const badge =
            href === "/jobs" ? stats?.counts.jobsActive : href === "/live" ? stats?.counts.liveActive : undefined;
          return (
            <Link
              key={href}
              href={href}
              className={clsx(
                "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition",
                active ? "bg-panel-2 text-fg shadow-[inset_2px_0_0_var(--color-brand)]" : "text-muted hover:bg-panel hover:text-fg",
              )}
            >
              <Icon className={clsx("size-4", active ? "text-violet-300" : "")} />
              <span className="flex-1">{label}</span>
              {!!badge && (
                <span
                  className={clsx(
                    "rounded-full px-1.5 py-px text-[10px] font-semibold",
                    href === "/live" ? "bg-bad/20 text-red-300" : "bg-brand/20 text-violet-200",
                  )}
                >
                  {badge}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="m-3 space-y-3 rounded-xl border border-line bg-panel p-3.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-muted">
            <Cpu className="size-3.5" /> GPU
          </span>
          <span className={gpu?.available ? "text-green-300" : "text-muted"}>{!gpu ? "…" : gpu.available ? "Ready" : "Not found"}</span>
        </div>
        {gpu?.available && (
          <>
            <p className="truncate text-[11px] text-fg/80">{gpu.name}</p>
            <div className="space-y-1">
              <Meter label="Load" value={(gpu.utilization ?? 0) / 100} text={`${gpu.utilization}%`} />
              <Meter
                label="VRAM"
                value={(gpu.memoryUsed ?? 0) / (gpu.memoryTotal || 1)}
                text={`${((gpu.memoryUsed ?? 0) / 1024).toFixed(1)}/${((gpu.memoryTotal ?? 0) / 1024).toFixed(0)} GB`}
              />
            </div>
          </>
        )}
        <div className="flex items-center justify-between border-t border-line pt-2.5">
          <span className="text-muted">Worker</span>
          <span className="flex items-center gap-1.5">
            <span className={clsx("size-1.5 rounded-full", !stats ? "bg-line" : stats.worker.online ? "bg-green-400" : "bg-red-400")} />
            {!stats ? "…" : stats.worker.online ? "Online" : "Offline"}
          </span>
        </div>
      </div>
    </aside>
  );
}

function Meter({ label, value, text }: { label: string; value: number; text: string }) {
  return (
    <div>
      <div className="mb-0.5 flex justify-between text-[10px] text-muted">
        <span>{label}</span>
        <span>{text}</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-line">
        <div className="brand-gradient h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, value * 100)}%` }} />
      </div>
    </div>
  );
}
