import { run } from "@/lib/db";
import { ok } from "@/lib/http";

/** Stop recording; the worker flushes the final segment into the pipeline. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  run("UPDATE live_sessions SET status = 'stopping' WHERE id = ? AND status IN ('starting','recording')", id);
  return ok({ ok: true });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  run("DELETE FROM live_sessions WHERE id = ? AND status IN ('stopped','failed')", id);
  return ok({ ok: true });
}
