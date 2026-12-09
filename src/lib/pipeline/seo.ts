import fs from "node:fs";
import { all, get, parseJson, patch } from "../db";
import { packageClips, researchNiche, transcriptSample, type PlatformSeo, type Research } from "../seo/research";
import type { ClipRow, ProjectRow, Transcript } from "../types";
import type { JobContext } from "./context";
import { energyMarkers, loadEnergy } from "./energy";

/** YouTube tags keep their spaces — they are search phrases ("gta 6 funny moments"). */
const cleanKeywords = (tags: string[], max: number) =>
  [...new Map(tags.map((t) => t.replace(/^#+/, "").trim()).filter(Boolean).map((t) => [t.toLowerCase(), t])).values()].slice(0, max);

const cleanTags = (tags: string[], max: number) =>
  [...new Set(tags.map((h) => h.replace(/^#+/, "").replace(/\s+/g, "").trim()).filter(Boolean))].slice(0, max);

/**
 * Re-research trends and rewrite titles/captions/hashtags for a project's existing clips
 * (no re-cutting). Rendered clips keep their burned-in hook; unrendered ones get a new hook.
 */
export async function refreshSeo(ctx: JobContext) {
  const projectId = String(ctx.payload.projectId);
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", projectId);
  if (!p?.transcript_path) throw new Error("Transcript missing");
  const clips = all<ClipRow>("SELECT * FROM clips WHERE project_id = ? ORDER BY score DESC", p.id);
  if (!clips.length) throw new Error("This video has no clips yet");

  const t = JSON.parse(fs.readFileSync(p.transcript_path, "utf8")) as Transcript;
  let flags: string[] = t.segments.map(() => "");
  try {
    if (p.audio_path && fs.existsSync(p.audio_path)) flags = energyMarkers(t.segments, loadEnergy(p.audio_path));
  } catch {
    /* optional */
  }
  const lines = t.segments.map((s, i) => ({ start: s.start, end: s.end, text: s.text, energy: flags[i] }));

  // Fresh research unless the last one is under 6 hours old
  const cached = parseJson<Research | null>(p.research, null);
  let research: Research;
  if (cached && Date.now() - new Date(cached.researchedAt).getTime() < 6 * 3600_000) {
    research = cached;
    ctx.log("Using trend research from the last 6 hours");
  } else {
    ctx.progress(0.1, "Researching this week's trends on the web");
    research = await researchNiche({
      title: p.title,
      sourceUrl: p.source_url,
      language: t.language,
      transcriptSample: transcriptSample(lines),
      onSpawn: ctx.track,
    });
    patch("projects", p.id, { research: JSON.stringify(research) });
  }
  ctx.log(`Research: ${research.niche} · ${research.searchDemand.length} search phrases · ${research.sources.length} sources`);

  ctx.progress(0.55, `Writing SEO text for ${clips.length} clips`);
  const seo = await packageClips({
    videoTitle: p.title,
    language: research.language || t.language,
    research,
    onSpawn: ctx.track,
    clips: clips.map((c, i) => {
      const inClip = lines.filter((l) => l.end > c.start && l.start < c.end);
      const peaks = inClip.filter((l) => l.energy).length;
      return {
        index: i,
        text: inClip.map((l) => l.text).join(" ").split(/\s+/).slice(0, 160).join(" "),
        reason: c.reason ?? "",
        energy: peaks ? `(${peaks} loud moments ⚡)` : "",
      };
    }),
  });

  let updated = 0;
  clips.forEach((c, i) => {
    const pk = seo.find((s) => s.index === i);
    if (!pk) return;
    const platform: PlatformSeo = {
      youtube: { ...pk.youtube, title: pk.youtube.title.slice(0, 100), tags: cleanKeywords(pk.youtube.tags, 15) },
      tiktok: { caption: pk.tiktok.caption, hashtags: cleanTags(pk.tiktok.hashtags, 5) },
      instagram: { caption: pk.instagram.caption, hashtags: cleanTags(pk.instagram.hashtags, 5) },
      facebook: { ...pk.facebook, hashtags: cleanTags(pk.facebook.hashtags, 3) },
      keywords: pk.keywords,
    };
    const rendered = c.status === "ready" || c.status === "rendering" || c.status === "queued";
    patch("clips", c.id, {
      seo: JSON.stringify(platform),
      title: platform.youtube.title.slice(0, 120),
      caption: platform.tiktok.caption,
      hashtags: JSON.stringify(platform.tiktok.hashtags),
      hook: rendered ? undefined : pk.hook.slice(0, 80),
    });
    updated++;
  });
  ctx.log(`Updated SEO for ${updated} clips`);
}
