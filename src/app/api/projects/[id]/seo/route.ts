import { get } from "@/lib/db";
import { bad, ok } from "@/lib/http";
import { enqueue } from "@/lib/jobs";
import type { ProjectRow } from "@/lib/types";

/** Re-research trends and rewrite per-platform SEO for this video's existing clips. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", id);
  if (!p) return bad("Not found", 404);
  if (!p.transcript_path) return bad("This video has not been transcribed yet");
  const running = get<{ n: number }>(
    "SELECT COUNT(*) n FROM jobs WHERE project_id = ? AND type IN ('seo','analyze') AND status IN ('queued','running')",
    id,
  );
  if (running?.n) return bad("Already analysing this video");
  return ok({ jobId: enqueue("seo", { projectId: id }, { projectId: id }) });
}
