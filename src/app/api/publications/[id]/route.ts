import { get, now, patch, run } from "@/lib/db";
import { bad, body, ok } from "@/lib/http";
import type { PublicationRow } from "@/lib/types";

/** Retry a failed publication, or reschedule a pending one. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const p = get<PublicationRow>("SELECT * FROM publications WHERE id = ?", id);
  if (!p) return bad("Not found", 404);
  const b = await body<{ scheduledAt?: string }>(req);
  patch("publications", id, {
    status: "scheduled",
    error: null,
    scheduled_at: b.scheduledAt ? new Date(b.scheduledAt).toISOString() : now(),
  });
  return ok({ ok: true });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  run("DELETE FROM publications WHERE id = ? AND status NOT IN ('uploading')", id);
  return ok({ ok: true });
}
