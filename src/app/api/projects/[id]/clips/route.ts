import { get, newId, now, parseJson, run } from "@/lib/db";
import { bad, body, ok } from "@/lib/http";
import { DEFAULT_PROJECT_OPTIONS, type ProjectOptions, type ProjectRow } from "@/lib/types";

/** Create a clip manually (no AI) from a time range. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", id);
  if (!p) return bad("Not found", 404);
  const b = await body<{ start?: number; end?: number; title?: string }>(req);
  const dur = p.duration ?? 0;
  const start = Math.max(0, Number(b.start) || 0);
  const end = Math.min(dur || Infinity, Number(b.end) || start + 30);
  if (end - start < 1) return bad("Clip must be at least 1 second");
  const opts: ProjectOptions = { ...DEFAULT_PROJECT_OPTIONS, ...parseJson<Partial<ProjectOptions>>(p.options, {}) };
  const clipId = newId();
  run(
    `INSERT INTO clips(id, project_id, title, hook, reason, caption, hashtags, start, end, score, status, style, created_at)
     VALUES(?, ?, ?, '', 'Created manually', '', '[]', ?, ?, 0, 'suggested', ?, ?)`,
    clipId,
    id,
    b.title?.trim() || `Clip at ${Math.floor(start / 60)}:${String(Math.floor(start % 60)).padStart(2, "0")}`,
    start,
    end,
    JSON.stringify(opts.style),
    now(),
  );
  return ok({ id: clipId });
}
