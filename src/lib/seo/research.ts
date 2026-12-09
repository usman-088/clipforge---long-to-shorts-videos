import { claudeJson } from "../ai/claude";
import type { ChildProcess } from "node:child_process";
import { youtubeSearchDemand, type SearchPhrase } from "./youtubeSuggest";

export type Tier = "broad" | "mid" | "niche";
export interface TagIdea {
  tag: string;
  tier: Tier;
}

export interface Research {
  niche: string;
  audience: string;
  language: string;
  seedKeywords: string[];
  trendNotes: string;
  titlePatterns: string[];
  hashtags: { tiktok: TagIdea[]; instagram: TagIdea[]; youtube: TagIdea[] };
  avoid: string[];
  sources: string[];
  searchDemand: SearchPhrase[];
  researchedAt: string;
}

export interface PlatformSeo {
  youtube: { title: string; description: string; tags: string[] };
  tiktok: { caption: string; hashtags: string[] };
  instagram: { caption: string; hashtags: string[] };
  facebook: { title: string; caption: string; hashtags: string[] };
  keywords: string[];
}

const tagList = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["tag", "tier"],
    properties: { tag: { type: "string" }, tier: { type: "string", enum: ["broad", "mid", "niche"] } },
  },
};

const RESEARCH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["niche", "audience", "language", "seedKeywords", "trendNotes", "titlePatterns", "hashtags", "avoid", "sources"],
  properties: {
    niche: { type: "string" },
    audience: { type: "string" },
    language: { type: "string", description: "ISO 639-1 code the titles should be written in" },
    seedKeywords: { type: "array", items: { type: "string" }, description: "3-8 short search phrases people use for this content" },
    trendNotes: { type: "string", description: "What is trending in this niche right now and why (2-5 sentences)" },
    titlePatterns: { type: "array", items: { type: "string" }, description: "3-6 title formats top shorts in this niche use now" },
    hashtags: {
      type: "object",
      additionalProperties: false,
      required: ["tiktok", "instagram", "youtube"],
      properties: { tiktok: tagList, instagram: tagList, youtube: tagList },
    },
    avoid: { type: "array", items: { type: "string" }, description: "Hashtags/phrases that are spammy, oversaturated or banned" },
    sources: { type: "array", items: { type: "string" }, description: "URLs you actually used" },
  },
};

const RESEARCH_SYSTEM = `You are a short-form growth strategist for TikTok, YouTube Shorts, Instagram Reels and Facebook Reels.
Research with web search — do not rely on memory for anything time-sensitive. Use at most 8 searches.

Find, for THIS niche and THIS week/month:
- what is trending and newsworthy right now (events, releases, drama, memes) that this video connects to
- hashtags that are currently active for this niche on each platform, labelled by size:
  broad = huge general tag (millions of posts), mid = active topic tag, niche = specific creator/moment tag
- the exact search phrases viewers use (names, game/show titles, events)
- title formats that the best-performing recent shorts in this niche use
- hashtags to avoid: spam tags (#fyp, #foryou, #viral, #xyzbca), banned/shadow-limited or stale tags

Be factual. Only list sources you opened. Prefer specific, active tags over generic ones.`;

/** Step 1: live web research about the niche (runs in parallel with clip picking). */
export async function researchNiche(opts: {
  title: string;
  sourceUrl: string | null;
  language: string;
  transcriptSample: string;
  instructions?: string;
  onSpawn?: (c: ChildProcess) => void;
}): Promise<Research> {
  const r = await claudeJson<Omit<Research, "searchDemand" | "researchedAt">>({
    system: RESEARCH_SYSTEM,
    webSearch: true,
    schema: RESEARCH_SCHEMA,
    onSpawn: opts.onSpawn,
    prompt: `Today is ${new Date().toISOString().slice(0, 10)}.
Video title: ${opts.title}
${opts.sourceUrl ? `Source: ${opts.sourceUrl}\n` : ""}Spoken language: ${opts.language || "unknown"}
${opts.instructions ? `Creator notes: ${opts.instructions}\n` : ""}
Sample of what is said in the video:
${opts.transcriptSample}

Research the niche and return the JSON.`,
  });
  // normalise hashtags ("#gta6" → "gta6"), drop duplicates
  for (const pl of ["tiktok", "instagram", "youtube"] as const) {
    const seen = new Set<string>();
    r.hashtags[pl] = r.hashtags[pl]
      .map((t) => ({ ...t, tag: t.tag.replace(/^#+/, "").replace(/\s+/g, "") }))
      .filter((t) => t.tag && !seen.has(t.tag.toLowerCase()) && seen.add(t.tag.toLowerCase()));
  }
  // Real search demand from YouTube's own suggestions (ordered by popularity)
  let searchDemand: SearchPhrase[] = [];
  try {
    searchDemand = await youtubeSearchDemand(r.seedKeywords, r.language || opts.language);
  } catch {
    /* optional */
  }
  return { ...r, searchDemand, researchedAt: new Date().toISOString() };
}

const PLATFORM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["clips"],
  properties: {
    clips: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "hook", "youtube", "tiktok", "instagram", "facebook", "keywords"],
        properties: {
          index: { type: "integer" },
          hook: { type: "string", description: "On-screen text for the first 3 seconds, max 8 words, no emoji" },
          youtube: {
            type: "object",
            additionalProperties: false,
            required: ["title", "description", "tags"],
            properties: {
              title: { type: "string", description: "Max 70 chars; main search phrase in the first 40 chars" },
              description: { type: "string", description: "2-4 short lines with search phrases, ending with 3 hashtags incl. #Shorts" },
              tags: { type: "array", items: { type: "string" }, description: "8-15 search keywords (YouTube tags)" },
            },
          },
          tiktok: {
            type: "object",
            additionalProperties: false,
            required: ["caption", "hashtags"],
            properties: {
              caption: { type: "string", description: "Max 150 chars, keyword-rich, hook first, ends with a question or CTA; no hashtags" },
              hashtags: { type: "array", items: { type: "string" }, description: "3-5 tags without #: 1 broad, 2 mid, 1-2 niche" },
            },
          },
          instagram: {
            type: "object",
            additionalProperties: false,
            required: ["caption", "hashtags"],
            properties: {
              caption: { type: "string", description: "1-3 short lines + a CTA (comment/share/save); no hashtags" },
              hashtags: { type: "array", items: { type: "string" }, description: "Max 5 tags without #" },
            },
          },
          facebook: {
            type: "object",
            additionalProperties: false,
            required: ["title", "caption", "hashtags"],
            properties: {
              title: { type: "string" },
              caption: { type: "string", description: "1-2 lines, conversational; no hashtags" },
              hashtags: { type: "array", items: { type: "string" }, description: "2-3 tags without #" },
            },
          },
          keywords: { type: "array", items: { type: "string" }, description: "The search phrases this clip targets" },
        },
      },
    },
  },
};

const PACKAGE_SYSTEM = `You write the packaging (titles, captions, hashtags, on-screen hook) for short videos so they get found and watched.

How each platform ranks a short:
- YouTube Shorts: search + suggested. Put the exact phrase people search (from SEARCH DEMAND) at the start of the title. Names, games, events > vague words. Tags = search phrases.
- TikTok: the caption text is searchable (TikTok SEO). Write a keyword-rich caption, hook first, then 3-5 hashtags mixing sizes (1 broad, 2 mid, 1-2 niche). Never use #fyp/#foryou/#viral-type spam.
- Instagram Reels: max 5 relevant hashtags; caption with a reason to comment, share or save.
- Facebook Reels: conversational title and caption, 2-3 hashtags.

Rules:
- The title must honestly describe what happens in the clip — curiosity yes, lies no.
- Use trending context from RESEARCH only if the clip really relates to it.
- Prefer hashtags from RESEARCH that fit the clip; add clip-specific ones (names, moment).
- The hook is a different sentence from the title — it creates curiosity in the first 3 seconds.
- Write in the requested language. Keep proper names exactly as spelled in RESEARCH.`;

/** Step 2: per-platform titles, captions and hashtags for each chosen clip. */
export async function packageClips(opts: {
  videoTitle: string;
  language: string;
  research: Research | null;
  instructions?: string;
  clips: { index: number; text: string; reason: string; energy: string }[];
  onSpawn?: (c: ChildProcess) => void;
}) {
  const r = opts.research;
  const researchBlock = r
    ? `RESEARCH (${r.researchedAt.slice(0, 10)}):
Niche: ${r.niche}
Audience: ${r.audience}
Trending now: ${r.trendNotes}
Title formats that work now: ${r.titlePatterns.join(" | ")}
Hashtags TikTok: ${r.hashtags.tiktok.map((t) => `#${t.tag}(${t.tier})`).join(" ")}
Hashtags Instagram: ${r.hashtags.instagram.map((t) => `#${t.tag}(${t.tier})`).join(" ")}
Hashtags YouTube: ${r.hashtags.youtube.map((t) => `#${t.tag}(${t.tier})`).join(" ")}
Avoid: ${r.avoid.join(", ")}

SEARCH DEMAND (real YouTube searches, most searched first):
${r.searchDemand.map((s) => `- ${s.phrase}`).join("\n") || "- (none found)"}`
    : "RESEARCH: not available — rely on the clip content and well-known names/topics in it.";

  const res = await claudeJson<{ clips: (PlatformSeo & { index: number; hook: string })[] }>({
    system: PACKAGE_SYSTEM,
    schema: PLATFORM_SCHEMA,
    onSpawn: opts.onSpawn,
    prompt: `Long video: ${opts.videoTitle}
Write in language: ${opts.language || "same as the clip"}
${opts.instructions ? `Creator notes: ${opts.instructions}\n` : ""}
${researchBlock}

CLIPS (what is said; ⚡ = loud/hype moment):
${opts.clips.map((c) => `#${c.index} ${c.energy}\nWhy it was picked: ${c.reason}\nSaid: ${c.text}`).join("\n\n")}

Return packaging for every clip index.`,
  });
  return res.clips;
}

/** Spread sample of the transcript for research (start, middle, loudest lines). */
export function transcriptSample(lines: { start: number; text: string; energy: string }[], maxLines = 60) {
  if (lines.length <= maxLines) return lines.map((l) => l.text).join("\n");
  const loud = lines.filter((l) => l.energy).slice(0, maxLines / 3);
  const step = Math.max(1, Math.floor(lines.length / (maxLines - loud.length)));
  const spread = lines.filter((_, i) => i % step === 0);
  return [...spread, ...loud]
    .sort((a, b) => a.start - b.start)
    .slice(0, maxLines)
    .map((l) => l.text)
    .join("\n");
}
