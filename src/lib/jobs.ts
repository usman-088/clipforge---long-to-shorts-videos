import { get, newId, now, patch, run } from "./db";
import type { JobRow, JobType } from "./types";

export function enqueue(
  type: JobType,
  payload: Record<string, unknown>,
  refs: { projectId?: string | null; clipId?: string | null } = {},
): string {
  const id = newId();
  run(
    `INSERT INTO jobs(id, type, payload, status, project_id, clip_id, created_at)
     VALUES(?, ?, ?, 'queued', ?, ?, ?)`,
    id,
    type,
    JSON.stringify(payload),
    refs.projectId ?? null,
    refs.clipId ?? null,
    now(),
  );
  return id;
}

export function getJob(id: string) {
  return get<JobRow>("SELECT * FROM jobs WHERE id = ?", id);
}

export function appendLog(id: string, line: string) {
  const stamped = `[${new Date().toLocaleTimeString()}] ${line}\n`;
  // keep the last ~40KB of log
  run(
    "UPDATE jobs SET log = substr(log || ?, -40000) WHERE id = ?",
    stamped,
    id,
  );
}

/** progress < 0 updates only the message. */
export function setProgress(id: string, progress: number, message?: string) {
  patch("jobs", id, { progress: progress < 0 ? undefined : Math.max(0, Math.min(1, progress)), message });
}

export function retryJob(id: string) {
  patch("jobs", id, { status: "queued", progress: 0, message: "Retrying", finished_at: null });
}

export function cancelJob(id: string) {
  run(
    "UPDATE jobs SET status = 'canceled', finished_at = ? WHERE id = ? AND status IN ('queued', 'running')",
    now(),
    id,
  );
}
