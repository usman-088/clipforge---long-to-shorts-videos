import fs from "node:fs";
import path from "node:path";
import { all, get, parseJson, patch, run } from "@/lib/db";
import { bad, body, ok } from "@/lib/http";
import { STORAGE_DIR } from "@/lib/paths";
import { clipDto, jobDto, projectDto } from "@/lib/serialize";
import type { ClipRow, JobRow, ProjectRow, Transcript } from "@/lib/types";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", id);
  if (!p) return bad("Not found", 404);
  let transcript: Transcript["segments"] = [];
  if (p.transcript_path && fs.existsSync(p.transcript_path)) {
    transcript = (JSON.parse(fs.readFileSync(p.transcript_path, "utf8")) as Transcript).segments.map((s) => ({
      ...s,
      words: [],
    }));
  }
  return ok({
    project: projectDto(p),
    clips: all<ClipRow>("SELECT * FROM clips WHERE project_id = ? ORDER BY score DESC", id).map(clipDto),
    jobs: all<JobRow>("SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC LIMIT 20", id).map((j) => jobDto(j)),
    transcript,
  });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", id);
  if (!p) return bad("Not found", 404);
  const b = await body<{ title?: string; options?: Record<string, unknown> }>(req);
  patch("projects", id, {
    title: b.title?.trim() || undefined,
    options: b.options ? JSON.stringify({ ...parseJson(p.options, {}), ...b.options }) : undefined,
  });
  return ok({ ok: true });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const clips = all<{ id: string }>("SELECT id FROM clips WHERE project_id = ?", id);
  run("UPDATE jobs SET status = 'canceled' WHERE project_id = ? AND status IN ('queued','running')", id);
  run("DELETE FROM projects WHERE id = ?", id);
  // remove files (best effort)
  for (const d of [path.join(STORAGE_DIR, "projects", id), ...clips.map((c) => path.join(STORAGE_DIR, "clips", c.id))]) {
    fs.rmSync(d, { recursive: true, force: true });
  }
  return ok({ ok: true });
}
