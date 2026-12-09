import { run } from "@/lib/db";
import { ok } from "@/lib/http";

/** Disconnect: removes the stored tokens from this machine. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  run("DELETE FROM accounts WHERE id = ?", id);
  return ok({ ok: true });
}
