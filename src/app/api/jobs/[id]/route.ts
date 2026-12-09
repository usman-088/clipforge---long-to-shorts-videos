import { bad, body, ok } from "@/lib/http";
import { cancelJob, getJob, retryJob } from "@/lib/jobs";
import { jobDto } from "@/lib/serialize";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const j = getJob(id);
  return j ? ok(jobDto(j, true)) : bad("Not found", 404);
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const { action } = await body<{ action?: "retry" | "cancel" }>(req);
  const j = getJob(id);
  if (!j) return bad("Not found", 404);
  if (action === "cancel") cancelJob(id);
  else if (action === "retry") {
    if (j.status !== "failed" && j.status !== "canceled") return bad("Only failed or canceled jobs can be retried");
    retryJob(id);
  } else return bad("Unknown action");
  return ok({ ok: true });
}
