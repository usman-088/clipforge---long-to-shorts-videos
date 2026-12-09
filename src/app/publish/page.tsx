"use client";

import { ExternalLink, RotateCcw, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PlatformIcon } from "@/components/Platform";
import { Badge, Button, Card, Empty, PageHeader, cn } from "@/components/ui";
import { api, timeAgo, usePoll } from "@/lib/client";
import type { PublicationDto } from "@/lib/serialize";

const TABS = [
  ["upcoming", "Upcoming"],
  ["published", "Published"],
  ["failed", "Failed"],
  ["all", "All"],
] as const;

export default function PublishPage() {
  const { data, reload } = usePoll<PublicationDto[]>("/api/publications", 3000);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("upcoming");
  const rows = (data ?? []).filter((p) =>
    tab === "all" ? true : tab === "upcoming" ? ["scheduled", "queued", "uploading", "processing"].includes(p.status) : p.status === tab,
  );
  const counts = (s: string) =>
    (data ?? []).filter((p) => (s === "upcoming" ? ["scheduled", "queued", "uploading", "processing"].includes(p.status) : s === "all" || p.status === s)).length;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Publishing" subtitle="Your posting queue and history across every connected platform." />
      <div className="mb-4 flex gap-1 rounded-xl border border-line bg-panel p-1 text-sm w-fit">
        {TABS.map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={cn("rounded-lg px-4 py-1.5 transition cursor-pointer", tab === k ? "bg-panel-2 text-fg" : "text-muted hover:text-fg")}
          >
            {label} <span className="ml-1 text-xs text-muted">{counts(k)}</span>
          </button>
        ))}
      </div>
      {!data ? null : !rows.length ? (
        <Empty icon={<Send className="size-7" />} title="Nothing here">
          Publish a short from the <Link href="/clips" className="underline">Clip Library</Link>.
        </Empty>
      ) : (
        <Card pad={false}>
          <ul className="divide-y divide-line">
            {rows.map((p) => (
              <li key={p.id} className="flex items-center gap-4 px-4 py-3">
                <div className="h-14 w-8 shrink-0 overflow-hidden rounded bg-bg">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.clipThumbUrl && <img src={p.clipThumbUrl} alt="" className="h-full w-full object-cover" />}
                </div>
                <PlatformIcon platform={p.platform ?? ""} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{p.text.title || p.clipTitle}</p>
                  <p className="truncate text-xs text-muted">
                    {p.accountName} · {p.status === "scheduled" ? `scheduled ${new Date(p.scheduledAt).toLocaleString()} (${timeAgo(p.scheduledAt)})` : timeAgo(p.createdAt)}
                  </p>
                  {p.error && <p className="mt-0.5 line-clamp-2 text-xs text-red-300">{p.error}</p>}
                </div>
                <Badge status={p.status} />
                <div className="flex gap-1">
                  {p.remoteUrl && (
                    <a href={p.remoteUrl} target="_blank" rel="noreferrer">
                      <Button size="sm" variant="ghost" icon={<ExternalLink className="size-3.5" />} />
                    </a>
                  )}
                  {p.status === "failed" && (
                    <Button size="sm" variant="ghost" title="Retry" icon={<RotateCcw className="size-3.5" />} onClick={() => api(`/api/publications/${p.id}`, "POST", {}).then(reload)} />
                  )}
                  {p.status !== "uploading" && (
                    <Button size="sm" variant="ghost" title="Remove" icon={<Trash2 className="size-3.5" />} onClick={() => api(`/api/publications/${p.id}`, "DELETE").then(reload)} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
