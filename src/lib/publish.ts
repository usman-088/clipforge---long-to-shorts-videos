import { get, newId, now, parseJson, run } from "./db";
import type { PlatformSeo } from "./seo/research";
import type { AccountRow, ClipRow, Platform } from "./types";

export function defaultCaption(clip: ClipRow) {
  const tags = parseJson<string[]>(clip.hashtags, []).map((t) => "#" + t);
  return [clip.caption || clip.title, tags.join(" ")].filter(Boolean).join("\n\n");
}

const hash = (tags: string[]) => tags.map((t) => "#" + t.replace(/^#/, "")).join(" ");

/** The SEO-optimised text for one platform (falls back to the generic caption). */
export function platformText(clip: ClipRow, platform: Platform): { title: string; caption: string; tags: string[] } {
  const seo = parseJson<PlatformSeo | null>(clip.seo, null);
  if (!seo) return { title: clip.title, caption: defaultCaption(clip), tags: [] };
  switch (platform) {
    case "youtube": {
      const d = seo.youtube.description;
      return {
        title: seo.youtube.title,
        caption: /#shorts/i.test(d) ? d : `${d}\n#Shorts`,
        tags: seo.youtube.tags,
      };
    }
    case "tiktok":
      return { title: seo.youtube.title, caption: `${seo.tiktok.caption}\n\n${hash(seo.tiktok.hashtags)}`.trim(), tags: [] };
    case "instagram":
      return { title: seo.youtube.title, caption: `${seo.instagram.caption}\n\n${hash(seo.instagram.hashtags)}`.trim(), tags: [] };
    case "facebook":
      return { title: seo.facebook.title, caption: `${seo.facebook.caption}\n\n${hash(seo.facebook.hashtags)}`.trim(), tags: [] };
  }
}

/**
 * Create one publication per account; the worker uploads them when due.
 * Without a custom caption, every account gets its own platform-optimised text.
 */
export function schedulePublications(opts: {
  clipId: string;
  accountIds: string[];
  caption?: string;
  title?: string;
  privacy?: string;
  scheduledAt?: string | null;
}) {
  const clip = get<ClipRow>("SELECT * FROM clips WHERE id = ?", opts.clipId);
  if (!clip) throw new Error("Clip not found");
  const when = opts.scheduledAt ? new Date(opts.scheduledAt).toISOString() : now();
  const ids: string[] = [];
  for (const accountId of opts.accountIds) {
    const acc = get<AccountRow>("SELECT * FROM accounts WHERE id = ?", accountId);
    if (!acc) continue;
    const auto = platformText(clip, acc.platform);
    const text = opts.caption != null ? { title: opts.title ?? auto.title, caption: opts.caption, tags: auto.tags } : auto;
    const id = newId();
    run(
      `INSERT INTO publications(id, clip_id, account_id, caption, privacy, status, scheduled_at, created_at)
       VALUES(?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
      id,
      clip.id,
      accountId,
      JSON.stringify(text),
      opts.privacy ?? "public",
      when,
      now(),
    );
    ids.push(id);
  }
  return ids;
}
