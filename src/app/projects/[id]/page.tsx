"use client";

import { ArrowLeft, Clapperboard, Download, Flag, FlagOff, Play, Plus, RefreshCw, Save, Send, Sparkles, Trash2, TrendingUp, Wand2 } from "lucide-react";
import Link from "next/link";
import { use, useMemo, useRef, useState } from "react";
import { PublishDialog } from "@/components/PublishDialog";
import { ResearchCard, SeoPanel } from "@/components/SeoPanel";
import { Alert, Badge, Button, Card, Empty, Field, Input, Modal, Progress, Select, Textarea, Toggle, cn } from "@/components/ui";
import { api, fmtDuration, usePoll } from "@/lib/client";
import type { ClipDto, JobDto, ProjectDto } from "@/lib/serialize";
import { DEFAULT_STYLE, type ClipStyle, type Segment } from "@/lib/types";

const LAYOUTS: [ClipStyle["layout"], string][] = [
  ["auto", "Auto — detect facecam (recommended)"],
  ["stack", "Facecam on top + gameplay"],
  ["duo", "Two facecams + gameplay"],
  ["fill", "Full crop (follows the face)"],
  ["fit-blur", "Fit + blurred background"],
];

const JOB_LABEL: Record<string, string> = {
  ingest: "audio",
  fetchvideo: "video dl",
  transcribe: "transcribe",
  analyze: "claude",
  seo: "seo research",
  render: "render",
  publish: "publish",
};

interface Detail {
  project: ProjectDto;
  clips: ClipDto[];
  jobs: JobDto[];
  transcript: Segment[];
}

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, reload } = usePoll<Detail>(`/api/projects/${id}`, 2500);
  const [pickedId, setSelectedId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("clip"),
  );
  const [reanalyze, setReanalyze] = useState(false);
  const [publishClip, setPublishClip] = useState<ClipDto | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stopAt = useRef<number | null>(null);
  const [time, setTime] = useState(0);

  const clips = data?.clips ?? [];
  const selectedId = clips.some((c) => c.id === pickedId) ? pickedId : (clips[0]?.id ?? null);
  const selected = clips.find((c) => c.id === selectedId) ?? null;

  if (!data) return <p className="text-muted">Loading…</p>;
  const p = data.project;
  const activeJobs = data.jobs
    .filter((j) => j.status === "running" || j.status === "queued")
    .sort((a, b) => (a.status === b.status ? a.createdAt.localeCompare(b.createdAt) : a.status === "running" ? -1 : 1))
    .slice(0, 6);
  const videoDownloading = data.jobs.some((j) => j.type === "fetchvideo" && (j.status === "running" || j.status === "queued"));

  const seek = (t: number, until?: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = t;
    stopAt.current = until ?? null;
    void v.play();
  };

  return (
    <div className="mx-auto max-w-[1500px]">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/projects" className="rounded-lg border border-line p-2 text-muted hover:text-fg">
            <ArrowLeft className="size-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold">{p.title}</h1>
            <p className="text-xs text-muted">
              {fmtDuration(p.duration)} · {p.width}×{p.height} · {p.language?.toUpperCase() || "—"} · {clips.length} clips
            </p>
          </div>
          <Badge status={p.status} />
        </div>
        <div className="flex gap-2">
          <Button
            icon={<Plus className="size-4" />}
            disabled={!p.duration}
            onClick={async () => {
              const r = await api<{ id: string }>(`/api/projects/${p.id}/clips`, "POST", { start: time, end: time + 30 });
              setSelectedId(r.id);
              reload();
            }}
          >
            Clip from player
          </Button>
          <Button icon={<Sparkles className="size-4" />} disabled={!["ready", "failed"].includes(p.status)} onClick={() => setReanalyze(true)}>
            Find more clips
          </Button>
          <Button
            icon={<TrendingUp className="size-4" />}
            disabled={!clips.length || activeJobs.some((j) => j.type === "seo" || j.type === "analyze")}
            title="Research this week's trends and rewrite titles, captions & hashtags for every clip"
            onClick={() => api(`/api/projects/${p.id}/seo`, "POST").then(reload).catch((e) => alert(e.message))}
          >
            Refresh SEO
          </Button>
          <Button
            icon={<Wand2 className="size-4" />}
            disabled={!clips.some((c) => c.status === "ready" || c.status === "failed")}
            title="Re-render every finished clip with the current edit settings (layout, jump cuts, zooms, captions)"
            onClick={async () => {
              if (!confirm("Re-render all finished clips with the pro edit? The current MP4 files are replaced.")) return;
              await api(`/api/projects/${p.id}/render-all`, "POST").catch((e) => alert(e.message));
              reload();
            }}
          >
            Re-render all
          </Button>
        </div>
      </div>

      {activeJobs.length > 0 && (
        <Card className="mb-5">
          <div className="space-y-3">
            {activeJobs.map((j) => (
              <div key={j.id}>
                <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">
                    <span className="mr-2 inline-block w-24 rounded bg-panel-2 px-1.5 py-0.5 text-center font-mono text-[10px] uppercase text-muted">
                      {JOB_LABEL[j.type] ?? j.type}
                    </span>
                    {j.status === "queued" ? "Waiting for a free slot" : (j.message ?? "Starting")}
                  </span>
                  <span className="shrink-0 text-xs text-muted">{j.status === "queued" ? "queued" : `${Math.round(j.progress * 100)}%`}</span>
                </div>
                <Progress value={j.status === "queued" ? 0 : j.progress} />
              </div>
            ))}
          </div>
        </Card>
      )}
      {p.error && p.status === "failed" && (
        <div className="mb-5">
          <Alert kind="error">
            {p.error}{" "}
            <Link href="/jobs" className="underline">
              Open jobs to retry
            </Link>
          </Alert>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Source + transcript */}
        <div className="space-y-5">
          <Card pad={false}>
            <div className="relative overflow-hidden rounded-t-2xl bg-black">
              {p.videoUrl ? (
                <video
                  ref={videoRef}
                  src={p.videoUrl}
                  controls
                  className="aspect-video w-full"
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime;
                    setTime(t);
                    if (stopAt.current != null && t >= stopAt.current) {
                      e.currentTarget.pause();
                      stopAt.current = null;
                    }
                  }}
                />
              ) : (
                <div className="flex aspect-video flex-col items-center justify-center gap-1 px-6 text-center text-sm text-muted">
                  {videoDownloading ? (
                    <>
                      <span>Full video is downloading in the background.</span>
                      <span className="text-xs">Transcription and Claude are already running, and clips can render now from exact sections.</span>
                    </>
                  ) : (
                    "Video is still being prepared…"
                  )}
                </div>
              )}
              {selected && p.width && p.height && (selected.style as ClipStyle).layout !== "fit-blur" && (
                <CropOverlay aspect={p.width / p.height} cropX={(selected.style as ClipStyle).cropX ?? 0.5} />
              )}
            </div>
            <Timeline duration={p.duration ?? 0} clips={clips} selectedId={selectedId} time={time} onPick={(c) => { setSelectedId(c.id); seek(c.start, c.end); }} />
          </Card>

          {p.research && <ResearchCard research={p.research} />}

          <Card title="Transcript" pad={false}>
            {!data.transcript.length ? (
              <p className="p-5 text-sm text-muted">Transcript appears here after GPU transcription.</p>
            ) : (
              <div className="max-h-[420px] space-y-0.5 overflow-y-auto p-3 text-sm">
                {data.transcript.map((s, i) => {
                  const inSel = selected && s.start >= selected.start - 0.5 && s.end <= selected.end + 0.5;
                  const now = time >= s.start && time < s.end;
                  return (
                    <button
                      key={i}
                      onClick={() => seek(s.start)}
                      className={cn(
                        "flex w-full gap-3 rounded-lg px-2 py-1.5 text-left transition cursor-pointer",
                        now ? "bg-brand/20" : inSel ? "bg-brand/[0.07]" : "hover:bg-panel-2",
                      )}
                    >
                      <span className="w-12 shrink-0 font-mono text-[11px] leading-5 text-muted">{fmtDuration(s.start)}</span>
                      <span className={cn("leading-5", inSel ? "text-fg" : "text-fg/75")}>{s.text}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        {/* Clips */}
        <div className="space-y-5">
          <Card title={`AI clips (${clips.length})`} pad={false}>
            {!clips.length ? (
              <div className="p-5">
                <Empty icon={<Clapperboard className="size-6" />} title="No clips yet">
                  Claude will suggest clips once transcription finishes.
                </Empty>
              </div>
            ) : (
              <ul className="max-h-[330px] divide-y divide-line overflow-y-auto">
                {clips.map((c) => (
                  <li key={c.id}>
                    <button
                      onClick={() => {
                        setSelectedId(c.id);
                        seek(c.start, c.end);
                      }}
                      className={cn("flex w-full items-center gap-3 px-4 py-3 text-left transition cursor-pointer", c.id === selectedId ? "bg-brand/10" : "hover:bg-panel-2")}
                    >
                      <ScoreRing score={c.score} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{c.title}</span>
                        <span className="block text-[11px] text-muted">
                          {fmtDuration(c.start)} – {fmtDuration(c.end)} · {Math.round(c.end - c.start)}s
                        </span>
                      </span>
                      <Badge status={c.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {selected && (
            <ClipEditor
              key={selected.id}
              clip={selected}
              currentTime={time}
              onPreview={() => seek(selected.start, selected.end)}
              onChanged={reload}
              onPublish={() => setPublishClip(selected)}
            />
          )}
        </div>
      </div>

      <ReanalyzeModal open={reanalyze} onClose={() => setReanalyze(false)} projectId={p.id} onDone={reload} />
      <PublishDialog clip={publishClip} open={!!publishClip} onClose={() => setPublishClip(null)} onDone={reload} />
    </div>
  );
}

function CropOverlay({ aspect, cropX }: { aspect: number; cropX: number }) {
  const frac = Math.min(1, 9 / 16 / aspect);
  if (frac >= 0.999) return null;
  const left = cropX * (1 - frac) * 100;
  return (
    <div className="pointer-events-none absolute inset-0 bottom-[52px]">
      <div className="absolute inset-y-0 left-0" style={{ width: `${left}%`, background: "rgba(0,0,0,.55)" }} />
      <div className="absolute inset-y-0 border-x-2 border-brand/80" style={{ left: `${left}%`, width: `${frac * 100}%` }}>
        <span className="absolute left-1 top-1 rounded bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-white">9:16</span>
      </div>
      <div className="absolute inset-y-0 right-0" style={{ width: `${100 - left - frac * 100}%`, background: "rgba(0,0,0,.55)" }} />
    </div>
  );
}

function Timeline({ duration, clips, selectedId, time, onPick }: { duration: number; clips: ClipDto[]; selectedId: string | null; time: number; onPick: (c: ClipDto) => void }) {
  if (!duration) return null;
  return (
    <div className="px-4 pb-4 pt-3">
      <div className="relative h-8 rounded-lg border border-line bg-bg">
        {clips.map((c) => (
          <button
            key={c.id}
            title={c.title}
            onClick={() => onPick(c)}
            className={cn(
              "absolute inset-y-1 rounded transition cursor-pointer",
              c.id === selectedId ? "brand-gradient z-10 ring-2 ring-white/50" : c.status === "ready" ? "bg-green-500/50 hover:bg-green-500/70" : "bg-violet-400/40 hover:bg-violet-400/60",
            )}
            style={{ left: `${(c.start / duration) * 100}%`, width: `${Math.max(0.4, ((c.end - c.start) / duration) * 100)}%` }}
          />
        ))}
        <div className="absolute inset-y-0 z-20 w-px bg-white" style={{ left: `${(time / duration) * 100}%` }} />
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-muted">
        <span>0:00</span>
        <span>{fmtDuration(duration)}</span>
      </div>
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const color = score >= 85 ? "#22c55e" : score >= 70 ? "#a78bfa" : score >= 50 ? "#f59e0b" : "#8a90a6";
  return (
    <span className="relative flex size-10 shrink-0 items-center justify-center">
      <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90">
        <circle cx="18" cy="18" r="15.5" fill="none" stroke="#232736" strokeWidth="3" />
        <circle cx="18" cy="18" r="15.5" fill="none" stroke={color} strokeWidth="3" strokeDasharray={`${(score / 100) * 97.4} 97.4`} strokeLinecap="round" />
      </svg>
      <span className="text-[11px] font-semibold">{score}</span>
    </span>
  );
}

function ClipEditor({ clip, currentTime, onPreview, onChanged, onPublish }: { clip: ClipDto; currentTime: number; onPreview: () => void; onChanged: () => void; onPublish: () => void }) {
  const initialStyle = useMemo<ClipStyle>(() => {
    const s = clip.style as Partial<ClipStyle>;
    const merged: ClipStyle = { ...DEFAULT_STYLE, ...s, captions: { ...DEFAULT_STYLE.captions, ...(s.captions ?? {}) }, version: 2 };
    // clips made before the pro-edit engine: same rule as the renderer
    if (!s.version && (s.layout ?? "fill") === "fill" && (s.cropX ?? 0.5) === 0.5) merged.layout = "auto";
    return merged;
  }, [clip.style]);
  const [title, setTitle] = useState(clip.title);
  const [hook, setHook] = useState(clip.hook ?? "");
  const [caption, setCaption] = useState(clip.caption ?? "");
  const [tags, setTags] = useState(clip.hashtags.join(", "));
  const [start, setStart] = useState(clip.start);
  const [end, setEnd] = useState(clip.end);
  const [style, setStyle] = useState<ClipStyle>(initialStyle);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cap = style.captions;
  const setCap = (p: Partial<ClipStyle["captions"]>) => setStyle({ ...style, captions: { ...cap, ...p } });
  const rendering = clip.status === "queued" || clip.status === "rendering";

  async function save(render: boolean) {
    setBusy(render ? "render" : "save");
    setErr(null);
    try {
      await api(`/api/clips/${clip.id}`, "PATCH", {
        // with SEO packaging, title/caption/hashtags are edited in the SEO panel
        ...(clip.seo ? {} : { title, caption, hashtags: tags.split(/[,\s]+/).filter(Boolean) }),
        hook,
        start,
        end,
        style,
      });
      if (render) await api(`/api/clips/${clip.id}/render`, "POST");
      onChanged();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!confirm("Delete this clip?")) return;
    await api(`/api/clips/${clip.id}`, "DELETE");
    onChanged();
  }

  return (
    <Card
      title="Edit clip"
      action={
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={onPreview} icon={<Play className="size-3.5" />}>
            Preview range
          </Button>
          <Button size="sm" variant="ghost" onClick={remove} icon={<Trash2 className="size-3.5" />} />
        </div>
      }
    >
      <div className="grid gap-5 md:grid-cols-[1fr_180px]">
        <div className="space-y-3">
          {clip.reason && <p className="rounded-lg bg-panel-2 px-3 py-2 text-xs leading-relaxed text-muted">💡 {clip.reason}</p>}
          {!clip.seo && (
            <Field label="Title">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
          )}
          <Field label="Hook text (shown on screen for the first seconds)">
            <Input value={hook} onChange={(e) => setHook(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Start · ${fmtDuration(start)}`}>
              <div className="flex gap-1">
                <Input type="number" step={0.1} value={start} onChange={(e) => setStart(Number(e.target.value))} />
                <Button size="sm" className="h-9" title="Set to player time" onClick={() => setStart(Number(currentTime.toFixed(2)))} icon={<Flag className="size-3.5" />} />
              </div>
            </Field>
            <Field label={`End · ${fmtDuration(end)} (${Math.round(end - start)}s)`}>
              <div className="flex gap-1">
                <Input type="number" step={0.1} value={end} onChange={(e) => setEnd(Number(e.target.value))} />
                <Button size="sm" className="h-9" title="Set to player time" onClick={() => setEnd(Number(currentTime.toFixed(2)))} icon={<FlagOff className="size-3.5" />} />
              </div>
            </Field>
          </div>
          {clip.seo ? (
            <SeoPanel clipId={clip.id} seo={clip.seo} onSaved={onChanged} />
          ) : (
            <>
              <Field label="Caption">
                <Textarea rows={3} value={caption} onChange={(e) => setCaption(e.target.value)} />
              </Field>
              <Field label="Hashtags">
                <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="gta6, kaicenat, streamclips" />
              </Field>
            </>
          )}

          <details className="group rounded-xl border border-line bg-panel-2 p-3" open>
            <summary className="cursor-pointer text-xs font-medium text-muted">Look & captions</summary>
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Layout">
                  <Select value={style.layout} onChange={(e) => setStyle({ ...style, layout: e.target.value as ClipStyle["layout"] })}>
                    {LAYOUTS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={`${style.layout === "fill" ? "Crop" : "Gameplay"} focus · ${Math.round(style.cropX * 100)}%`}>
                  <input type="range" min={0} max={1} step={0.01} value={style.cropX} disabled={style.layout === "fit-blur"} onChange={(e) => setStyle({ ...style, cropX: Number(e.target.value) })} className="mt-2.5 w-full" />
                </Field>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                <Toggle checked={style.jumpCuts !== false} onChange={(v) => setStyle({ ...style, jumpCuts: v })} label="Jump cuts" />
                <Toggle checked={style.zooms !== false} onChange={(v) => setStyle({ ...style, zooms: v })} label="Punch-in zooms" />
                <Toggle checked={style.progressBar !== false} onChange={(v) => setStyle({ ...style, progressBar: v })} label="Progress bar" />
                <Toggle checked={style.hookTitle} onChange={(v) => setStyle({ ...style, hookTitle: v })} label="Hook title" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Caption style">
                  <Select value={cap.preset ?? "viral"} onChange={(e) => setCap({ preset: e.target.value as "viral" | "clean" | "neon" })}>
                    <option value="viral">Viral — bold, word pop, coloured keywords</option>
                    <option value="clean">Clean — calm, for podcasts & talks</option>
                    <option value="neon">Neon — glowing highlight</option>
                  </Select>
                </Field>
                <div className="flex items-end gap-x-5 gap-y-2 pb-2">
                  <Toggle checked={cap.enabled} onChange={(v) => setCap({ enabled: v })} label="Captions" />
                  <Toggle checked={cap.uppercase} onChange={(v) => setCap({ uppercase: v })} label="CAPS" />
                </div>
              </div>
              <div className="grid grid-cols-4 gap-3">
                <Field label="Text">
                  <input type="color" value={cap.color} onChange={(e) => setCap({ color: e.target.value })} className="h-9 w-full cursor-pointer rounded-lg border border-line bg-bg" />
                </Field>
                <Field label="Highlight">
                  <input type="color" value={cap.highlight} onChange={(e) => setCap({ highlight: e.target.value })} className="h-9 w-full cursor-pointer rounded-lg border border-line bg-bg" />
                </Field>
                <Field label="Size">
                  <Input type="number" min={40} max={140} value={cap.size} onChange={(e) => setCap({ size: Number(e.target.value) })} />
                </Field>
                <Field label="Words/line">
                  <Input type="number" min={1} max={8} value={cap.wordsPerLine} onChange={(e) => setCap({ wordsPerLine: Number(e.target.value) })} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Font">
                  <Select value={cap.font} onChange={(e) => setCap({ font: e.target.value })}>
                    {["Arial Black", "Impact", "Segoe UI Black", "Montserrat", "Bebas Neue", "Verdana"].map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </Select>
                </Field>
                <Field label={`Vertical position · ${Math.round(cap.position * 100)}%`}>
                  <input type="range" min={0.15} max={0.92} step={0.01} value={cap.position} onChange={(e) => setCap({ position: Number(e.target.value) })} className="mt-2.5 w-full" />
                </Field>
              </div>
            </div>
          </details>

          {err && <Alert kind="error">{err}</Alert>}
          {clip.error && clip.status === "failed" && <Alert kind="error">{clip.error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => save(false)} loading={busy === "save"} icon={<Save className="size-4" />}>
              Save
            </Button>
            <Button variant="primary" onClick={() => save(true)} loading={busy === "render"} disabled={rendering} icon={<Wand2 className="size-4" />}>
              {clip.status === "ready" ? "Re-render" : rendering ? "Rendering…" : "Render short"}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="relative aspect-[9/16] overflow-hidden rounded-xl border border-line bg-bg">
            {clip.videoUrl && clip.status === "ready" ? (
              <video key={clip.videoUrl + clip.status} src={clip.videoUrl} controls className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-3 text-center text-xs text-muted">
                {rendering ? <RefreshCw className="size-5 animate-spin text-violet-300" /> : <Clapperboard className="size-5" />}
                {rendering ? "Rendering on GPU…" : "Not rendered yet"}
              </div>
            )}
          </div>
          {clip.status === "ready" && (
            <>
              <Button variant="primary" className="w-full" onClick={onPublish} icon={<Send className="size-4" />}>
                Publish
              </Button>
              <a href={`${clip.videoUrl}?download=1`} className="block">
                <Button className="w-full" icon={<Download className="size-4" />}>
                  Download MP4
                </Button>
              </a>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

function ReanalyzeModal({ open, onClose, projectId, onDone }: { open: boolean; onClose: () => void; projectId: string; onDone: () => void }) {
  const [instructions, setInstructions] = useState("");
  const [maxClips, setMaxClips] = useState(8);
  const [minLen, setMinLen] = useState(20);
  const [maxLen, setMaxLen] = useState(60);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="Ask Claude for new clips">
      <div className="space-y-4">
        <p className="text-sm text-muted">Unrendered suggestions are replaced; clips you already rendered are kept.</p>
        <Field label="Instructions">
          <Textarea rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Find the most controversial takes, 30-45s each" />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Max clips">
            <Input type="number" value={maxClips} onChange={(e) => setMaxClips(Number(e.target.value))} />
          </Field>
          <Field label="Min (s)">
            <Input type="number" value={minLen} onChange={(e) => setMinLen(Number(e.target.value))} />
          </Field>
          <Field label="Max (s)">
            <Input type="number" value={maxLen} onChange={(e) => setMaxLen(Number(e.target.value))} />
          </Field>
        </div>
        <div className="flex justify-end">
          <Button
            variant="primary"
            loading={busy}
            icon={<Sparkles className="size-4" />}
            onClick={async () => {
              setBusy(true);
              await api(`/api/projects/${projectId}/analyze`, "POST", { instructions, maxClips, minLen, maxLen }).catch((e) => alert(e.message));
              setBusy(false);
              onDone();
              onClose();
            }}
          >
            Run Claude
          </Button>
        </div>
      </div>
    </Modal>
  );
}
