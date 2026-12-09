import fs from "node:fs";
import { claudeJson } from "../ai/claude";
import { all, get, newId, now, parseJson, patch, run } from "../db";
import { enqueue } from "../jobs";
import { packageClips, researchNiche, transcriptSample, type PlatformSeo, type Research } from "../seo/research";
import { getSetting } from "../settings";
import {
  DEFAULT_PROJECT_OPTIONS,
  type ClipRow,
  type ProjectOptions,
  type ProjectRow,
  type Transcript,
  type Word,
} from "../types";
import type { JobContext } from "./context";
import { energyMarkers, loadEnergy } from "./energy";
import { fmtTime } from "./media";

interface AiClip {
  start: number;
  end: number;
  title: string;
  hook: string;
  score: number;
  reason: string;
  caption: string;
  hashtags: string[];
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["clips"],
  properties: {
    clips: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["start", "end", "title", "hook", "score", "reason", "caption", "hashtags"],
        properties: {
          start: { type: "number", description: "Clip start in seconds — ON the hook line" },
          end: { type: "number", description: "Clip end in seconds — right after the payoff" },
          title: { type: "string", description: "Working title, max 70 chars" },
          hook: { type: "string", description: "On-screen hook for the first seconds, max 8 words, no emoji" },
          score: { type: "integer", description: "Predicted performance 0-100 using the rubric" },
          reason: { type: "string", description: "One sentence: the hook, the payoff, and why people share it" },
          caption: { type: "string", description: "Fallback caption, 1-2 sentences, no hashtags" },
          hashtags: { type: "array", items: { type: "string" }, description: "Fallback: 3-5 specific hashtags without #" },
        },
      },
    },
  },
};

const SYSTEM = `You are the head of clipping at a top short-form agency. You turn long videos and livestreams into shorts that hold attention and get shared.

You get a timestamped transcript. ⚡ marks a loud moment (shouting, hype, laughter, crowd), ⚡⚡ a very loud peak — these are often the best reactions in gaming streams and should be strongly considered, together with the lines just before them (the setup).

Pick moments that will PERFORM:
1. Hook in the first 1.5 seconds: start on a bold line, a reaction, a question, conflict or a surprising statement — never on "so", "um", greetings or setup filler.
2. Retention: something keeps happening; no long dead air; tension builds toward a payoff.
3. Payoff: a punchline, reveal, fail/win, big reaction, strong opinion or emotional peak. End right after it (a quick end makes people rewatch).
4. Zero context needed: a stranger scrolling understands it.
5. Shareability: funny, shocking, relatable, controversial, impressive or useful — people tag friends or comment.

Score (0-100) = hook strength (30) + retention (25) + payoff (25) + shareability (20). Be strict: 90+ only for moments you would bet on. Ordinary talk scores under 50.

Rules: clips must not overlap; use only timestamps from the transcript; respect the length range; write in the transcript's language; return clips sorted by score, best first.`;

/** Compact: start time only (end = next line's start) — ~30% fewer tokens than [start-end]. */
function buildTranscriptText(segments: Transcript["segments"], markers: Map<Transcript["segments"][number], string>) {
  const lines = segments.map((s) => `[${s.start.toFixed(1)}]${markers.get(s) ? markers.get(s) : ""} ${s.text}`);
  const last = segments[segments.length - 1];
  if (last) lines.push(`[${last.end.toFixed(1)}] (end)`);
  return lines.join("\n");
}

const SINGLE_PASS_MAX = 45 * 60; // longer videos are analysed in parallel parts
const PART_SEC = 30 * 60;
const PART_OVERLAP = 60;
const PARALLEL = 3;
const RESEARCH_MAX_AGE = 3 * 24 * 3600_000; // reuse research for 3 days

function overlapRatio(a: { start: number; end: number }, b: { start: number; end: number }) {
  const inter = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
  return inter / Math.min(a.end - a.start, b.end - b.start || 1);
}

async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>) {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        try {
          results[i] = { status: "fulfilled", value: await fn(items[i], i) };
        } catch (e) {
          results[i] = { status: "rejected", reason: e };
        }
      }
    }),
  );
  return results;
}

/** Snap AI timestamps to real word boundaries and enforce length limits. */
function snap(words: Word[], start: number, end: number, minLen: number, maxLen: number, duration: number) {
  if (!words.length) return { start: Math.max(0, start), end: Math.min(duration, end) };
  const firstAfter = words.find((w) => w.start >= start - 0.4) ?? words[0];
  let s = Math.max(0, firstAfter.start - 0.15);
  const lastBefore = [...words].reverse().find((w) => w.end <= end + 0.6) ?? words[words.length - 1];
  let e = Math.min(duration, lastBefore.end + 0.35);
  if (e - s > maxLen) {
    const cut = [...words].reverse().find((w) => w.end <= s + maxLen && w.end > s + minLen);
    e = cut ? cut.end + 0.3 : s + maxLen;
  }
  if (e - s < minLen) e = Math.min(duration, s + minLen);
  if (e - s < minLen) s = Math.max(0, e - minLen);
  return { start: Number(s.toFixed(2)), end: Number(e.toFixed(2)) };
}

/** YouTube tags keep their spaces — they are search phrases ("gta 6 funny moments"). */
const cleanKeywords = (tags: string[], max: number) =>
  [...new Map(tags.map((t) => t.replace(/^#+/, "").trim()).filter(Boolean).map((t) => [t.toLowerCase(), t])).values()].slice(0, max);

const cleanTags = (tags: string[], max: number) =>
  [...new Set(tags.map((h) => h.replace(/^#+/, "").replace(/\s+/g, "").trim()).filter(Boolean))].slice(0, max);

export async function analyze(ctx: JobContext) {
  const projectId = String(ctx.payload.projectId);
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", projectId);
  if (!p?.transcript_path) throw new Error("Transcript missing");
  patch("projects", p.id, { status: "analyzing", error: null });

  const opts: ProjectOptions = { ...DEFAULT_PROJECT_OPTIONS, ...parseJson<Partial<ProjectOptions>>(p.options, {}) };
  const t = JSON.parse(fs.readFileSync(p.transcript_path, "utf8")) as Transcript;
  const duration = p.duration || t.duration;
  const words = t.segments.flatMap((s) => s.words);
  if (!words.length) throw new Error("Transcript is empty (no speech detected)");

  const instructions = (ctx.payload.instructions as string | undefined) || opts.instructions || "";
  const wanted = Math.max(1, Math.min(30, opts.maxClips));

  // 1) Loudness markers (hype/reaction moments the transcript can't show)
  const markers = new Map<Transcript["segments"][number], string>();
  try {
    if (p.audio_path && fs.existsSync(p.audio_path)) {
      const flags = energyMarkers(t.segments, loadEnergy(p.audio_path));
      t.segments.forEach((s, i) => flags[i] && markers.set(s, flags[i]));
      ctx.log(`Audio energy: ${[...markers.values()].filter((m) => m === "⚡⚡").length} big peaks, ${markers.size} loud moments`);
    }
  } catch (e) {
    ctx.log(`Energy scan skipped: ${(e as Error).message}`);
  }

  // 2) Live trend/keyword research — runs in parallel with clip picking
  const cached = parseJson<Research | null>(p.research, null);
  const researchOn = getSetting("seo_research") !== "off";
  const researchPromise: Promise<Research | null> = !researchOn
    ? Promise.resolve(null)
    : cached && Date.now() - new Date(cached.researchedAt).getTime() < RESEARCH_MAX_AGE
      ? Promise.resolve(cached)
      : researchNiche({
          title: p.title,
          sourceUrl: p.source_url,
          language: t.language,
          instructions,
          transcriptSample: transcriptSample(t.segments.map((s) => ({ start: s.start, text: s.text, energy: markers.get(s) ?? "" }))),
          onSpawn: ctx.track,
        })
          .then((r) => {
            patch("projects", p.id, { research: JSON.stringify(r) });
            ctx.log(`Research: ${r.niche} · ${r.searchDemand.length} real search phrases · ${r.sources.length} sources`);
            return r;
          })
          .catch((e: Error) => {
            ctx.log(`Trend research failed (continuing without it): ${e.message}`);
            return null;
          });

  // 3) Clip picking (long videos in parallel 30-min parts)
  const parts: { from: number; to: number; segments: Transcript["segments"] }[] = [];
  if (duration <= SINGLE_PASS_MAX) {
    parts.push({ from: 0, to: duration, segments: t.segments });
  } else {
    for (let from = 0; from < duration; from += PART_SEC) {
      const to = Math.min(duration, from + PART_SEC);
      const segments = t.segments.filter((s) => s.end > from - PART_OVERLAP && s.start < to);
      if (segments.some((s) => s.words.length)) parts.push({ from, to, segments });
    }
  }
  const perPart = parts.length === 1 ? wanted : Math.min(wanted, Math.max(2, Math.ceil((wanted * 1.5) / parts.length) + 1));
  ctx.log(
    parts.length === 1
      ? `Asking Claude for up to ${wanted} clips (${words.length} words)${researchOn ? " + researching trends on the web" : ""}`
      : `Long video: ${parts.length} parts in parallel (${perPart} candidates each, best ${wanted} kept)${researchOn ? " + web research" : ""}`,
  );
  ctx.progress(0.05, "Finding the best moments + researching trends");

  let done = 0;
  const settled = await pool(parts, PARALLEL, async (part, i) => {
    const prompt = `Video title: ${p.title}
Video length: ${fmtTime(duration)} (${duration.toFixed(0)}s)
${parts.length > 1 ? `This is part ${i + 1} of ${parts.length}: ${fmtTime(part.from)}–${fmtTime(part.to)}. Only pick clips from this part.\n` : ""}Clips wanted: up to ${perPart}
Each clip length: ${opts.minLen}-${opts.maxLen} seconds
${instructions ? `Creator instructions: ${instructions}\n` : ""}
Transcript ([start seconds] text; a line ends where the next begins; ⚡ = loud):
${buildTranscriptText(part.segments, markers)}`;
    const r = await claudeJson<{ clips: AiClip[] }>({
      system: SYSTEM,
      prompt,
      schema: SCHEMA,
      onWait: parts.length === 1 ? (s) => ctx.progress(Math.min(0.55, 0.05 + s / 400), `Finding the best moments (${Math.round(s)}s)`) : undefined,
      onSpawn: ctx.track,
    });
    done++;
    if (parts.length > 1) ctx.progress(0.05 + 0.5 * (done / parts.length), `Analysed ${done}/${parts.length} parts`);
    return r.clips.filter((c) => c.end > part.from - PART_OVERLAP && c.start < part.to + PART_OVERLAP);
  });

  const failures = settled.filter((s) => s.status === "rejected") as PromiseRejectedResult[];
  if (failures.length === settled.length) throw failures[0].reason;
  if (failures.length) ctx.log(`${failures.length} part(s) failed: ${(failures[0].reason as Error).message}`);

  const merged: AiClip[] = [];
  for (const c of settled.flatMap((s) => (s.status === "fulfilled" ? s.value : [])).sort((a, b) => b.score - a.score)) {
    if (!merged.some((m) => overlapRatio(m, c) > 0.5)) merged.push(c);
  }
  const ranked = merged.slice(0, wanted).map((c) => ({ ...c, ...snap(words, c.start, c.end, opts.minLen, opts.maxLen, duration) }));

  // 4) SEO packaging per platform, using the research + real search demand
  ctx.progress(0.6, researchOn ? "Waiting for trend research" : "Writing titles & hashtags");
  const research = await researchPromise;
  let seo: (PlatformSeo & { index: number; hook: string })[] = [];
  try {
    ctx.progress(0.7, "Writing SEO titles, captions & hashtags per platform");
    seo = await packageClips({
      videoTitle: p.title,
      language: research?.language || t.language,
      research,
      instructions,
      onSpawn: ctx.track,
      clips: ranked.map((c, i) => {
        const inClip = t.segments.filter((s) => s.end > c.start && s.start < c.end);
        const said = inClip.map((s) => s.text).join(" ").split(/\s+/).slice(0, 160).join(" ");
        const peaks = inClip.filter((s) => markers.get(s)).length;
        return { index: i, text: said, reason: c.reason, energy: peaks ? `(${peaks} loud moments ⚡)` : "" };
      }),
    });
  } catch (e) {
    ctx.log(`SEO packaging failed (using basic titles): ${(e as Error).message}`);
  }

  // Replace previous *unrendered* suggestions; keep clips the user already rendered.
  run("DELETE FROM clips WHERE project_id = ? AND status = 'suggested'", p.id);
  const kept = all<ClipRow>("SELECT * FROM clips WHERE project_id = ?", p.id);

  const created: string[] = [];
  ranked.forEach((c, i) => {
    if (c.end - c.start < 3) return;
    if (kept.some((k) => Math.abs(k.start - c.start) < 2 && Math.abs(k.end - c.end) < 2)) return;
    const pk = seo.find((s) => s.index === i);
    const platform: PlatformSeo | null = pk
      ? {
          youtube: { ...pk.youtube, title: pk.youtube.title.slice(0, 100), tags: cleanKeywords(pk.youtube.tags, 15) },
          tiktok: { caption: pk.tiktok.caption, hashtags: cleanTags(pk.tiktok.hashtags, 5) },
          instagram: { caption: pk.instagram.caption, hashtags: cleanTags(pk.instagram.hashtags, 5) },
          facebook: { ...pk.facebook, hashtags: cleanTags(pk.facebook.hashtags, 3) },
          keywords: pk.keywords,
        }
      : null;
    const id = newId();
    run(
      `INSERT INTO clips(id, project_id, title, hook, reason, caption, hashtags, start, end, score, status, style, seo, created_at)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'suggested', ?, ?, ?)`,
      id,
      p.id,
      (platform?.youtube.title || c.title).slice(0, 120),
      (pk?.hook || c.hook).slice(0, 80),
      c.reason,
      platform?.tiktok.caption || c.caption,
      JSON.stringify(platform?.tiktok.hashtags || cleanTags(c.hashtags, 6)),
      c.start,
      c.end,
      Math.max(0, Math.min(100, Math.round(c.score))),
      JSON.stringify(opts.style),
      platform ? JSON.stringify(platform) : null,
      now(),
    );
    created.push(id);
  });
  ctx.log(`Created ${created.length} clips${seo.length ? " with per-platform SEO" : ""}`);
  patch("projects", p.id, { status: "ready" });

  if (opts.autoRender) {
    for (const id of created.slice(0, opts.autoRenderTop)) {
      patch("clips", id, { status: "queued" });
      enqueue("render", { clipId: id }, { projectId: p.id, clipId: id });
    }
  }
}
