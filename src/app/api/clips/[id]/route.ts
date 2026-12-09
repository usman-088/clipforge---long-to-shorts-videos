import fs from "node:fs";
import path from "node:path";
import { all, get, parseJson, patch, run } from "@/lib/db";
import { bad, body, ok } from "@/lib/http";
import { STORAGE_DIR } from "@/lib/paths";
import { clipDto, publicationDto } from "@/lib/serialize";
import type { ClipRow, PublicationRow } from "@/lib/types";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const c = get<ClipRow>("SELECT * FROM clips WHERE id = ?", id);
  if (!c) return bad("Not found", 404);
  const pubs = all<PublicationRow & { platform: string; account_name: string }>(
    `SELECT pu.*, a.platform, a.display_name account_name FROM publications pu
     JOIN accounts a ON a.id = pu.account_id WHERE pu.clip_id = ? ORDER BY pu.created_at DESC`,
    id,
  );
  return ok({ clip: clipDto(c), publications: pubs.map(publicationDto) });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const c = get<ClipRow>("SELECT * FROM clips WHERE id = ?", id);
  if (!c) return bad("Not found", 404);
  const b = await body<{
    title?: string;
    hook?: string;
    caption?: string;
    hashtags?: string[];
    start?: number;
    end?: number;
    style?: Record<string, unknown>;
    seo?: Record<string, unknown>;
  }>(req);
  if (b.start != null && b.end != null && b.end - b.start < 1) return bad("Clip must be at least 1 second");
  patch("clips", id, {
    title: b.title,
    hook: b.hook,
    caption: b.caption,
    hashtags: b.hashtags ? JSON.stringify(b.hashtags.map((h) => h.replace(/^#/, ""))) : undefined,
    start: b.start,
    end: b.end,
    style: b.style ? JSON.stringify({ ...parseJson(c.style, {}), ...b.style }) : undefined,
    seo: b.seo ? JSON.stringify({ ...parseJson(c.seo, {}), ...b.seo }) : undefined,
  });
  return ok({ ok: true });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  run("UPDATE jobs SET status = 'canceled' WHERE clip_id = ? AND status IN ('queued','running')", id);
  run("DELETE FROM clips WHERE id = ?", id);
  fs.rmSync(path.join(STORAGE_DIR, "clips", id), { recursive: true, force: true });
  return ok({ ok: true });
}
