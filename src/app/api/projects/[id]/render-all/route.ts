import { all, patch } from "@/lib/db";
import { ok } from "@/lib/http";
import { enqueue } from "@/lib/jobs";
import type { ClipRow } from "@/lib/types";

/** Re-render every rendered (or failed) clip of a video with the current editing engine. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const clips = all<ClipRow>("SELECT * FROM clips WHERE project_id = ? AND status IN ('ready','failed') ORDER BY score DESC", id);
  for (const c of clips) {
    patch("clips", c.id, { status: "queued", error: null });
    enqueue("render", { clipId: c.id }, { projectId: id, clipId: c.id });
  }
  return ok({ queued: clips.length });
}
