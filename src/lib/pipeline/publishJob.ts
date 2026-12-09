import fs from "node:fs";
import { get, parseJson, patch } from "../db";
import { UPLOADERS } from "../platforms";
import type { AccountRow, ClipRow, PublicationRow } from "../types";
import type { JobContext } from "./context";

export async function publish(ctx: JobContext) {
  const pubId = String(ctx.payload.publicationId);
  const pub = get<PublicationRow>("SELECT * FROM publications WHERE id = ?", pubId);
  if (!pub) throw new Error("Publication not found");
  const clip = get<ClipRow>("SELECT * FROM clips WHERE id = ?", pub.clip_id);
  const acc = get<AccountRow>("SELECT * FROM accounts WHERE id = ?", pub.account_id);
  if (!clip || !acc) throw new Error("Clip or account was deleted");
  if (!clip.output_path || !fs.existsSync(clip.output_path)) throw new Error("Clip is not rendered yet");

  const text = parseJson<{ caption: string; title: string; tags?: string[] }>(pub.caption, { caption: clip.caption ?? "", title: clip.title });
  patch("publications", pub.id, { status: "uploading", error: null });
  ctx.log(`Publishing "${text.title}" to ${acc.platform} (${acc.display_name})`);
  ctx.progress(0.1, `Uploading to ${acc.platform}`);

  const res = await UPLOADERS[acc.platform](
    acc,
    { file: clip.output_path, title: text.title, caption: text.caption, privacy: pub.privacy || "public", tags: text.tags },
    (l) => ctx.log(l),
  );
  patch("publications", pub.id, { status: "published", remote_id: res.remoteId, remote_url: res.remoteUrl ?? null });
  ctx.log(`Published ✓ ${res.remoteUrl ?? res.remoteId}`);
}
