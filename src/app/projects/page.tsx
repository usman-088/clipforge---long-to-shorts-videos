"use client";

import { Film, Link2, Trash2, Upload, Wand2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { OptionsForm, useDefaultOptions } from "@/components/OptionsForm";
import { Alert, Badge, Button, Card, Empty, Input, PageHeader, Progress, cn } from "@/components/ui";
import { api, fmtDuration, timeAgo, usePoll } from "@/lib/client";
import type { ProjectDto } from "@/lib/serialize";

type Row = ProjectDto & { clipCount: number; readyCount: number };

export default function ProjectsPage() {
  const { data, reload } = usePoll<Row[]>("/api/projects", 2500);
  const [tab, setTab] = useState<"link" | "upload">("link");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [opts, setOpts] = useDefaultOptions();
  const [busy, setBusy] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function submit() {
    setErr(null);
    setBusy(true);
    try {
      if (tab === "link") {
        await api("/api/projects", "POST", { url, options: opts });
        setUrl("");
      } else if (file) {
        await uploadFile(file, opts, setUploadPct);
        setFile(null);
      }
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      setUploadPct(null);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this video, its clips and files from disk?")) return;
    await api(`/api/projects/${id}`, "DELETE");
    reload();
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Videos" subtitle="Turn any long video into a batch of ready-to-post shorts." />

      <Card className="mb-8" pad={false}>
        <div className="flex border-b border-line">
          {(
            [
              ["link", "Paste a link", Link2],
              ["upload", "Upload a file", Upload],
            ] as const
          ).map(([k, label, Icon]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={cn(
                "flex items-center gap-2 border-b-2 px-5 py-3 text-sm transition cursor-pointer",
                tab === k ? "border-brand text-fg" : "border-transparent text-muted hover:text-fg",
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
        <div className="grid gap-6 p-5 lg:grid-cols-5">
          <div className="space-y-3 lg:col-span-2">
            {tab === "link" ? (
              <>
                <Input
                  className="h-11"
                  placeholder="https://www.youtube.com/watch?v=…  ·  Twitch VOD  ·  Kick  ·  X  ·  Vimeo"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <p className="text-xs text-muted">Downloads up to 1080p with yt-dlp. Works with 1000+ sites. Only clip content you own or have rights to.</p>
              </>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]);
                }}
                onClick={() => fileRef.current?.click()}
                className={cn(
                  "flex h-40 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition",
                  drag ? "border-brand bg-brand/10" : "border-line hover:border-[#3a4056]",
                )}
              >
                <Upload className="mb-2 size-6 text-muted" />
                {file ? (
                  <p className="text-sm">
                    {file.name} <span className="text-muted">· {(file.size / 1e9).toFixed(2)} GB</span>
                  </p>
                ) : (
                  <p className="text-sm text-muted">Drop a video here or click to browse (MP4, MOV, MKV, WEBM)</p>
                )}
                <input ref={fileRef} type="file" accept="video/*,.mkv,.ts,.flv" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </div>
            )}
            {uploadPct != null && <Progress value={uploadPct} />}
            {err && <Alert kind="error">{err}</Alert>}
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              loading={busy}
              disabled={tab === "link" ? !url.trim() : !file}
              onClick={submit}
              icon={<Wand2 className="size-4" />}
            >
              {uploadPct != null ? `Uploading ${Math.round(uploadPct * 100)}%` : busy && tab === "link" ? "Checking link…" : "Generate shorts"}
            </Button>
          </div>
          <div className="lg:col-span-3">
            <OptionsForm value={opts} onChange={setOpts} />
          </div>
        </div>
      </Card>

      {!data ? null : !data.length ? (
        <Empty icon={<Film className="size-7" />} title="No videos yet">
          Paste a link or upload a long video above — ClipForge will transcribe it on your GPU and let Claude pick the best moments.
        </Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((p) => (
            <div key={p.id} className="group overflow-hidden rounded-2xl border border-line bg-panel transition hover:border-[#343a50]">
              <Link href={`/projects/${p.id}`} className="block">
                <div className="relative aspect-video bg-bg">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.thumbUrl && <img src={p.thumbUrl} alt="" className="h-full w-full object-cover" />}
                  <div className="absolute left-3 top-3">
                    <Badge status={p.status} />
                  </div>
                  {p.duration ? (
                    <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[11px]">{fmtDuration(p.duration)}</span>
                  ) : null}
                  {p.sourceType === "live" && (
                    <span className="absolute right-2 top-3 rounded bg-bad/80 px-1.5 py-0.5 text-[10px] font-semibold">LIVE</span>
                  )}
                </div>
              </Link>
              <div className="flex items-start gap-3 p-4">
                <Link href={`/projects/${p.id}`} className="min-w-0 flex-1">
                  <p className="line-clamp-1 font-medium">{p.title}</p>
                  <p className="mt-1 text-xs text-muted">
                    {p.readyCount}/{p.clipCount} clips rendered · {timeAgo(p.createdAt)}
                  </p>
                  {p.error && <p className="mt-1 line-clamp-2 text-xs text-red-300">{p.error}</p>}
                </Link>
                <button onClick={() => remove(p.id)} className="rounded-md p-1.5 text-muted opacity-0 transition hover:bg-panel-2 hover:text-red-300 group-hover:opacity-100 cursor-pointer" title="Delete">
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function uploadFile(file: File, options: unknown, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/projects/upload");
    xhr.setRequestHeader("x-filename", encodeURIComponent(file.name));
    xhr.setRequestHeader("x-options", encodeURIComponent(JSON.stringify(options)));
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(JSON.parse(xhr.responseText || "{}").error || "Upload failed")));
    xhr.onerror = () => reject(new Error("Upload failed"));
    xhr.send(file);
  });
}
