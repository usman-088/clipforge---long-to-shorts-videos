import { get } from "@/lib/db";
import { bad, body, ok } from "@/lib/http";
import { schedulePublications } from "@/lib/publish";
import type { ClipRow } from "@/lib/types";

/** Publish (now or scheduled) one clip to several connected accounts. */
export async function POST(req: Request) {
  const b = await body<{
    clipId?: string;
    accountIds?: string[];
    caption?: string;
    title?: string;
    privacy?: string;
    scheduledAt?: string | null;
  }>(req);
  if (!b.clipId) return bad("clipId required");
  if (!b.accountIds?.length) return bad("Pick at least one account");
  const clip = get<ClipRow>("SELECT * FROM clips WHERE id = ?", b.clipId);
  if (!clip) return bad("Clip not found", 404);
  if (clip.status !== "ready" && clip.status !== "queued" && clip.status !== "rendering")
    return bad("Render the clip before publishing");
  const ids = schedulePublications({
    clipId: b.clipId,
    accountIds: b.accountIds,
    caption: b.caption,
    title: b.title,
    privacy: b.privacy,
    scheduledAt: b.scheduledAt || null,
  });
  return ok({ ids });
}
