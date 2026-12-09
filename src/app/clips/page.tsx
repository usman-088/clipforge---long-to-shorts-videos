"use client";

import { Clapperboard, Download, Pencil, Send } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PublishDialog } from "@/components/PublishDialog";
import { Badge, Button, Empty, PageHeader, Select } from "@/components/ui";
import { fmtDuration, timeAgo, usePoll } from "@/lib/client";
import type { ClipDto } from "@/lib/serialize";

type Row = ClipDto & { projectTitle: string };

export default function ClipsPage() {
  const [filter, setFilter] = useState("ready");
  const [sort, setSort] = useState<"new" | "score">("new");
  const { data, reload } = usePoll<Row[]>(`/api/clips${filter ? `?status=${filter}` : ""}`, 3000);
  const [pub, setPub] = useState<ClipDto | null>(null);
  const rows = [...(data ?? [])].sort((a, b) => (sort === "score" ? b.score - a.score : b.createdAt.localeCompare(a.createdAt)));

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Clip Library"
        subtitle="Every short ClipForge has made. Preview, download or publish."
        actions={
          <>
            <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="w-40">
              <option value="ready">Rendered</option>
              <option value="suggested">Suggestions</option>
              <option value="">All</option>
            </Select>
            <Select value={sort} onChange={(e) => setSort(e.target.value as "new" | "score")} className="w-36">
              <option value="new">Newest</option>
              <option value="score">Best score</option>
            </Select>
          </>
        }
      />
      {!data ? null : !rows.length ? (
        <Empty icon={<Clapperboard className="size-7" />} title="No clips here yet">
          Add a video on the <Link href="/projects" className="underline">Videos</Link> page.
        </Empty>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {rows.map((c) => (
            <div key={c.id} className="group overflow-hidden rounded-2xl border border-line bg-panel">
              <div className="relative aspect-[9/16] bg-bg">
                {c.status === "ready" && c.videoUrl ? (
                  <video
                    src={c.videoUrl}
                    poster={c.thumbUrl ?? undefined}
                    muted
                    loop
                    playsInline
                    preload="none"
                    className="h-full w-full object-cover"
                    onMouseEnter={(e) => void e.currentTarget.play().catch(() => null)}
                    onMouseLeave={(e) => e.currentTarget.pause()}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center p-4 text-center text-xs text-muted">{c.hook || c.title}</div>
                )}
                <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold">⚡ {c.score}</span>
                <span className="absolute right-2 top-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px]">{fmtDuration(c.end - c.start)}</span>
                {c.status !== "ready" && (
                  <span className="absolute bottom-2 left-2">
                    <Badge status={c.status} />
                  </span>
                )}
              </div>
              <div className="space-y-2 p-3">
                <p className="line-clamp-2 text-sm font-medium leading-snug">{c.title}</p>
                <p className="truncate text-[11px] text-muted">
                  {c.projectTitle} · {timeAgo(c.createdAt)}
                </p>
                <div className="flex gap-1.5">
                  {c.status === "ready" && (
                    <Button size="sm" variant="primary" className="flex-1" icon={<Send className="size-3.5" />} onClick={() => setPub(c)}>
                      Publish
                    </Button>
                  )}
                  <Link href={`/projects/${c.projectId}?clip=${c.id}`}>
                    <Button size="sm" icon={<Pencil className="size-3.5" />} />
                  </Link>
                  {c.status === "ready" && (
                    <a href={`${c.videoUrl}?download=1`}>
                      <Button size="sm" icon={<Download className="size-3.5" />} />
                    </a>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <PublishDialog clip={pub} open={!!pub} onClose={() => setPub(null)} onDone={reload} />
    </div>
  );
}
