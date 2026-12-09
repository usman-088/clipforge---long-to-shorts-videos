"use client";

import { ArrowRight, Clapperboard, Cpu, Film, Plus, Radio, Send, Users } from "lucide-react";
import Link from "next/link";
import { Alert, Badge, Button, Card, Empty, PageHeader, Progress } from "@/components/ui";
import { fmtDuration, timeAgo, usePoll } from "@/lib/client";
import type { ClipDto, JobDto, ProjectDto } from "@/lib/serialize";

interface Stats {
  worker: { online: boolean; lastSeen: string | null };
  counts: Record<string, number>;
  activeJobs: JobDto[];
  recentProjects: ProjectDto[];
  topClips: ClipDto[];
  publishedByDay: { day: string; n: number }[];
}
interface Gpu {
  available: boolean;
  name?: string;
  utilization?: number;
  memoryUsed?: number;
  memoryTotal?: number;
  temperature?: number;
  encoderUtil?: number;
  driver?: string;
  nvenc?: { ok: boolean; error?: string };
  onBattery?: boolean;
}

export default function Dashboard() {
  const { data } = usePoll<Stats>("/api/stats", 2500);
  const { data: gpu } = usePoll<Gpu>("/api/gpu", 2000);
  const c = data?.counts ?? {};

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Dashboard"
        subtitle="Long videos and live streams in — viral shorts out, rendered on your GPU and written by Claude."
        actions={
          <>
            <Link href="/live">
              <Button icon={<Radio className="size-4" />}>Clip a live stream</Button>
            </Link>
            <Link href="/projects">
              <Button variant="primary" icon={<Plus className="size-4" />}>
                New video
              </Button>
            </Link>
          </>
        }
      />

      {data && !data.worker.online && (
        <div className="mb-6">
          <Alert kind="warn">
            The background worker is offline, so jobs won&apos;t run. Start everything with <code className="font-mono">npm run dev</code>{" "}
            (or just the worker with <code className="font-mono">npm run worker</code>).
          </Alert>
        </div>
      )}

      {gpu?.onBattery && (
        <div className="mb-6">
          <Alert kind="warn">
            Your laptop is running on battery, so Windows slows the CPU and video rendering takes about 3–4× longer. Plug in the charger (and
            set Windows power mode to “Best performance”) when processing long videos.
          </Alert>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<Film className="size-4" />} label="Videos processed" value={c.projects ?? 0} sub={`${(c.hoursProcessed ?? 0).toFixed(1)} h of footage`} />
        <Stat icon={<Clapperboard className="size-4" />} label="Shorts rendered" value={c.clips ?? 0} sub={`${c.suggested ?? 0} AI suggestions`} />
        <Stat icon={<Send className="size-4" />} label="Published" value={c.published ?? 0} sub={`${c.scheduled ?? 0} scheduled / in progress`} />
        <Stat icon={<Users className="size-4" />} label="Connected accounts" value={c.accounts ?? 0} sub={c.liveActive ? `${c.liveActive} live recording` : "TikTok · YT · IG · FB"} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title="Pipeline activity"
          action={
            <Link href="/jobs" className="text-xs text-muted hover:text-fg">
              All jobs →
            </Link>
          }
        >
          {!data?.activeJobs.length ? (
            <p className="py-6 text-center text-sm text-muted">Nothing running. Add a video to start the pipeline.</p>
          ) : (
            <ul className="space-y-3">
              {data.activeJobs.map((j) => (
                <li key={j.id} className="rounded-xl border border-line bg-panel-2 p-3">
                  <div className="mb-2 flex items-center justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="rounded-md bg-bg px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted">{j.type}</span>
                      <span className="truncate text-fg/90">{j.message || "Waiting for a free slot"}</span>
                    </span>
                    <Badge status={j.status} />
                  </div>
                  <Progress value={j.status === "queued" ? 0 : j.progress} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={<span className="flex items-center gap-2"><Cpu className="size-4 text-violet-300" /> GPU</span>}>
          {!gpu?.available ? (
            <p className="text-sm text-muted">No NVIDIA GPU detected — ClipForge will fall back to CPU encoding.</p>
          ) : (
            <div className="space-y-4">
              <div>
                <p className="font-medium">{gpu.name}</p>
                <p className="text-xs text-muted">Driver {gpu.driver} · NVENC + CUDA Whisper</p>
              </div>
              <Gauge label="GPU load" value={gpu.utilization ?? 0} unit="%" />
              <Gauge label="Encoder (NVENC)" value={gpu.encoderUtil ?? 0} unit="%" />
              <Gauge
                label="VRAM"
                value={((gpu.memoryUsed ?? 0) / (gpu.memoryTotal || 1)) * 100}
                unit="%"
                text={`${((gpu.memoryUsed ?? 0) / 1024).toFixed(1)} / ${((gpu.memoryTotal ?? 0) / 1024).toFixed(1)} GB`}
              />
              <div className="flex justify-between text-xs text-muted">
                <span>Temperature</span>
                <span className="text-fg">{gpu.temperature}°C</span>
              </div>
              {gpu.nvenc && !gpu.nvenc.ok && (
                <p className="rounded-lg bg-warn/10 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
                  GPU encoder (NVENC) unavailable: {gpu.nvenc.error}. Renders use the CPU until you update the NVIDIA driver. Transcription still runs on the GPU.
                </p>
              )}
            </div>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Latest shorts" className="lg:col-span-2" action={<Link href="/clips" className="text-xs text-muted hover:text-fg">Library →</Link>}>
          {!data?.topClips.length ? (
            <Empty icon={<Clapperboard className="size-6" />} title="No shorts yet">
              Rendered clips appear here, ready to publish.
            </Empty>
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
              {data.topClips.map((cl) => (
                <Link key={cl.id} href={`/projects/${cl.projectId}?clip=${cl.id}`} className="group relative overflow-hidden rounded-xl border border-line bg-bg">
                  <div className="aspect-[9/16]">
                    {cl.thumbUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={cl.thumbUrl} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />
                    ) : null}
                  </div>
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2 pt-8">
                    <p className="line-clamp-2 text-[11px] font-medium leading-tight">{cl.title}</p>
                    <p className="mt-0.5 text-[10px] text-muted">Score {cl.score} · {fmtDuration(cl.end - cl.start)}</p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card title="Recent videos" action={<Link href="/projects" className="text-xs text-muted hover:text-fg">All →</Link>}>
          {!data?.recentProjects.length ? (
            <p className="py-6 text-center text-sm text-muted">No videos yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.recentProjects.map((p) => (
                <li key={p.id}>
                  <Link href={`/projects/${p.id}`} className="flex items-center gap-3 py-2.5 hover:opacity-90">
                    <div className="h-10 w-16 shrink-0 overflow-hidden rounded-md bg-bg">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {p.thumbUrl && <img src={p.thumbUrl} alt="" className="h-full w-full object-cover" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{p.title}</p>
                      <p className="text-[11px] text-muted">
                        {fmtDuration(p.duration)} · {timeAgo(p.createdAt)}
                      </p>
                    </div>
                    <Badge status={p.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6" title="How ClipForge works">
        <ol className="grid gap-4 text-sm sm:grid-cols-5">
          {[
            ["Ingest", "Upload a file, paste a link (YouTube, Twitch, Kick…) or record a live stream."],
            ["Transcribe", "faster-whisper runs on your GPU with word-level timestamps."],
            ["Find moments", "Claude reads the transcript and picks the most viral, self-contained moments."],
            ["Render", "FFmpeg + NVENC crops to 9:16 and burns animated word-by-word captions."],
            ["Publish", "Post now or schedule to TikTok, YouTube Shorts, Instagram & Facebook Reels."],
          ].map(([t, d], i) => (
            <li key={t} className="rounded-xl border border-line bg-panel-2 p-3.5">
              <p className="mb-1 flex items-center gap-2 font-medium">
                <span className="brand-gradient flex size-5 items-center justify-center rounded-full text-[10px] text-white">{i + 1}</span>
                {t}
                {i < 4 && <ArrowRight className="ml-auto hidden size-3.5 text-muted sm:block" />}
              </p>
              <p className="text-xs leading-relaxed text-muted">{d}</p>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

function Stat({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: number; sub: string }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-panel p-5">
      <div className="brand-gradient absolute -right-8 -top-8 size-24 rounded-full opacity-10 blur-2xl" />
      <div className="flex items-center gap-2 text-xs text-muted">
        <span className="rounded-md bg-panel-2 p-1.5 text-violet-300">{icon}</span>
        {label}
      </div>
      <p className="mt-3 text-3xl font-semibold tracking-tight">{value.toLocaleString()}</p>
      <p className="mt-1 text-xs text-muted">{sub}</p>
    </div>
  );
}

function Gauge({ label, value, unit, text }: { label: string; value: number; unit: string; text?: string }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span>{text ?? `${Math.round(value)}${unit}`}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-line">
        <div className="brand-gradient h-full rounded-full transition-all duration-700" style={{ width: `${Math.min(100, value)}%` }} />
      </div>
    </div>
  );
}
