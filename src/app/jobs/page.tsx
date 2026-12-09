"use client";

import { ListChecks, RotateCcw, Square, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge, Button, Card, Empty, Modal, PageHeader, Progress } from "@/components/ui";
import { api, timeAgo, usePoll } from "@/lib/client";
import type { JobDto } from "@/lib/serialize";

type Row = JobDto & { projectTitle: string | null };

export default function JobsPage() {
  const { data, reload } = usePoll<Row[]>("/api/jobs", 2000);
  const [logId, setLogId] = useState<string | null>(null);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Jobs"
        subtitle="Everything the worker is doing: downloads, GPU transcription, Claude analysis, renders and uploads."
        actions={
          <Button icon={<Trash2 className="size-4" />} onClick={() => api("/api/jobs", "DELETE").then(reload)}>
            Clear finished
          </Button>
        }
      />
      {!data ? null : !data.length ? (
        <Empty icon={<ListChecks className="size-7" />} title="Queue is empty" />
      ) : (
        <Card pad={false}>
          <ul className="divide-y divide-line">
            {data.map((j) => (
              <li key={j.id} className="flex items-center gap-4 px-4 py-3">
                <span className="w-20 shrink-0 rounded-md bg-panel-2 px-2 py-1 text-center font-mono text-[10px] uppercase text-muted">{j.type}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">
                    {j.projectId ? (
                      <Link href={`/projects/${j.projectId}`} className="hover:underline">
                        {j.projectTitle ?? j.projectId}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {j.message ?? ""} · {timeAgo(j.createdAt)}
                    {j.attempts > 1 ? ` · attempt ${j.attempts}` : ""}
                  </p>
                  {j.status === "running" && <Progress value={j.progress} className="mt-2" />}
                </div>
                <Badge status={j.status} />
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setLogId(j.id)}>
                    Log
                  </Button>
                  {["queued", "running"].includes(j.status) && (
                    <Button size="sm" variant="ghost" title="Cancel" icon={<Square className="size-3.5" />} onClick={() => api(`/api/jobs/${j.id}`, "POST", { action: "cancel" }).then(reload)} />
                  )}
                  {["failed", "canceled"].includes(j.status) && (
                    <Button size="sm" variant="ghost" title="Retry" icon={<RotateCcw className="size-3.5" />} onClick={() => api(`/api/jobs/${j.id}`, "POST", { action: "retry" }).then(reload)} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <LogModal id={logId} onClose={() => setLogId(null)} />
    </div>
  );
}

function LogModal({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data } = usePoll<JobDto & { log: string }>(id ? `/api/jobs/${id}` : null, 1500);
  return (
    <Modal open={!!id} onClose={onClose} title={`Job log · ${data?.type ?? ""}`} wide>
      <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-xl bg-bg p-4 font-mono text-[11px] leading-relaxed text-fg/80">
        {data?.log || "No output yet."}
      </pre>
    </Modal>
  );
}
