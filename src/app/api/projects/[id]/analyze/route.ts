import { get, parseJson, patch } from "@/lib/db";
import { bad, body, ok } from "@/lib/http";
import { enqueue } from "@/lib/jobs";
import type { ProjectRow } from "@/lib/types";

/** Re-run Claude on an existing transcript, optionally with new instructions/options. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", id);
  if (!p) return bad("Not found", 404);
  if (!p.transcript_path) return bad("This video has not been transcribed yet");
  const b = await body<{ instructions?: string; maxClips?: number; minLen?: number; maxLen?: number }>(req);
  const opts = parseJson<Record<string, unknown>>(p.options, {});
  if (b.maxClips) opts.maxClips = b.maxClips;
  if (b.minLen) opts.minLen = b.minLen;
  if (b.maxLen) opts.maxLen = b.maxLen;
  opts.instructions = b.instructions ?? opts.instructions;
  patch("projects", id, { options: JSON.stringify(opts), status: "analyzing", error: null });
  const jobId = enqueue("analyze", { projectId: id, instructions: b.instructions ?? "" }, { projectId: id });
  return ok({ jobId });
}
