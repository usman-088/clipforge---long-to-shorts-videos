import { get, patch } from "@/lib/db";
import { bad, ok } from "@/lib/http";
import { enqueue } from "@/lib/jobs";
import type { ClipRow } from "@/lib/types";

export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const c = get<ClipRow>("SELECT * FROM clips WHERE id = ?", id);
  if (!c) return bad("Not found", 404);
  if (c.status === "queued" || c.status === "rendering") return bad("Already rendering");
  patch("clips", id, { status: "queued", error: null });
  const jobId = enqueue("render", { clipId: id }, { projectId: c.project_id, clipId: id });
  return ok({ jobId });
}
