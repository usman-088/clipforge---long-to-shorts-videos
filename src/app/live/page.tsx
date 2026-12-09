"use client";

import { Radio, Square, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { OptionsForm, useDefaultOptions } from "@/components/OptionsForm";
import { Alert, Badge, Button, Card, Empty, Field, Input, PageHeader, Select } from "@/components/ui";
import { api, timeAgo, usePoll } from "@/lib/client";
import type { LiveDto } from "@/lib/serialize";

type Row = LiveDto & { clips?: number };

export default function LivePage() {
  const { data, reload } = usePoll<Row[]>("/api/live", 3000);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [seg, setSeg] = useState(5);
  const [opts, setOpts] = useDefaultOptions();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setErr(null);
    try {
      await api("/api/live", "POST", { url, title, segmentMinutes: seg, options: { ...opts, maxClips: Math.min(opts.maxClips, 4) } });
      setUrl("");
      setTitle("");
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Live Clipper"
        subtitle="Record a live stream while it's happening. Every few minutes the latest chunk is transcribed, clipped by Claude and rendered — optionally auto-posted."
      />
      <Card className="mb-8">
        <div className="grid gap-6 lg:grid-cols-5">
          <div className="space-y-3 lg:col-span-2">
            <Field label="Live stream URL">
              <Input className="h-11" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.twitch.tv/… · youtube.com/watch?v=… · kick.com/…" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Name">
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Friday stream" />
              </Field>
              <Field label="Clip every">
                <Select value={seg} onChange={(e) => setSeg(Number(e.target.value))}>
                  {[3, 5, 10, 15, 20].map((m) => (
                    <option key={m} value={m}>
                      {m} minutes
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {err && <Alert kind="error">{err}</Alert>}
            <Button variant="primary" size="lg" className="w-full" loading={busy} disabled={!url.trim()} onClick={start} icon={<Radio className="size-4" />}>
              Start live clipping
            </Button>
            <p className="text-xs text-muted">Supports YouTube Live, Twitch, Kick and other sites yt-dlp can record. Only record streams you have rights to.</p>
          </div>
          <div className="lg:col-span-3">
            <OptionsForm value={opts} onChange={setOpts} compact />
          </div>
        </div>
      </Card>

      {!data ? null : !data.length ? (
        <Empty icon={<Radio className="size-7" />} title="No live sessions yet">
          Paste a stream link above to start.
        </Empty>
      ) : (
        <div className="space-y-3">
          {data.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-panel p-4">
              <span className={`flex size-11 items-center justify-center rounded-xl ${s.status === "recording" ? "bg-bad/15 text-red-300" : "bg-panel-2 text-muted"}`}>
                <Radio className={`size-5 ${s.status === "recording" ? "animate-pulse" : ""}`} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-medium">
                  {s.title} <Badge status={s.status} />
                </p>
                <p className="truncate text-xs text-muted">{s.url}</p>
                {s.error && <p className="mt-1 text-xs text-red-300">{s.error}</p>}
              </div>
              <div className="grid grid-cols-3 gap-6 text-center text-xs">
                <div>
                  <p className="text-lg font-semibold">{s.segments}</p>
                  <p className="text-muted">segments</p>
                </div>
                <div>
                  <p className="text-lg font-semibold">{s.clips ?? 0}</p>
                  <p className="text-muted">shorts</p>
                </div>
                <div>
                  <p className="text-lg font-semibold">{Math.round(s.segmentSeconds / 60)}m</p>
                  <p className="text-muted">chunk</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted">{timeAgo(s.startedAt)}</span>
                <Link href={`/projects`}>
                  <Button size="sm">View clips</Button>
                </Link>
                {["starting", "recording"].includes(s.status) ? (
                  <Button size="sm" variant="danger" icon={<Square className="size-3.5" />} onClick={() => api(`/api/live/${s.id}`, "POST").then(reload)}>
                    Stop
                  </Button>
                ) : (
                  ["stopped", "failed"].includes(s.status) && (
                    <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => api(`/api/live/${s.id}`, "DELETE").then(reload)} />
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
