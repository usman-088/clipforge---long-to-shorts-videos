import { all, run } from "@/lib/db";
import { ok } from "@/lib/http";
import { jobDto } from "@/lib/serialize";
import type { JobRow } from "@/lib/types";

export async function GET() {
  const rows = all<JobRow & { project_title: string | null }>(
    `SELECT j.*, p.title project_title FROM jobs j LEFT JOIN projects p ON p.id = j.project_id
     ORDER BY CASE j.status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END, j.created_at DESC LIMIT 200`,
  );
  return ok(rows.map((r) => ({ ...jobDto(r), projectTitle: r.project_title })));
}

/** Clear finished jobs from the list. */
export async function DELETE() {
  run("DELETE FROM jobs WHERE status IN ('done','canceled')");
  return ok({ ok: true });
}
