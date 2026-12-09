import fs from "node:fs";
import path from "node:path";
import { get, parseJson, patch } from "../db";
import { nvencStatus } from "../gpu";
import { BIN, dirs } from "../paths";
import { runProc } from "../proc";
import { getSetting } from "../settings";
import { schedulePublications } from "../publish";
import {
  DEFAULT_PROJECT_OPTIONS,
  DEFAULT_STYLE,
  type ClipRow,
  type ClipStyle,
  type JobRow,
  type ProjectOptions,
  type ProjectRow,
  type Transcript,
  type Word,
} from "../types";
import { buildAss } from "./captions";
import type { JobContext } from "./context";
import { downloadSection } from "./download";
import { clampMapper, jumpCutPieces, piecesDuration, timeMapper, zoomExpr, zoomMoments, type Piece } from "./edit";
import { loadEnergy } from "./energy";
import { planLayout, trackExpr, trackFaces, type FaceTrack, type LayoutPlan } from "./faces";
import { probe, progressSeconds } from "./media";

const OUT_W = 1080;
const OUT_H = 1920;
const FPS = 30;
// stacked layouts: facecam panel on top, gameplay below
const TOP_H = 720;
const BOTTOM_H = OUT_H - TOP_H;
const ACCENT = "0xFFE600";

const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

function encoderArgs(enc: string) {
  switch (enc) {
    case "hevc_nvenc":
      return ["-c:v", "hevc_nvenc", "-preset", "p5", "-tune", "hq", "-rc", "vbr", "-cq", "24", "-b:v", "0", "-maxrate", "12M", "-bufsize", "24M", "-tag:v", "hvc1"];
    case "libx264":
      // superfast + CRF keeps quality; measured ~28% faster than veryfast on this CPU
      return ["-c:v", "libx264", "-preset", "superfast", "-crf", "20"];
    default:
      return ["-c:v", "h264_nvenc", "-preset", "p5", "-tune", "hq", "-rc", "vbr", "-cq", "21", "-b:v", "0", "-maxrate", "14M", "-bufsize", "28M", "-profile:v", "high"];
  }
}

/** Style of a clip; clips made before the pro-edit engine get the new automatic edit. */
function resolveStyle(raw: Partial<ClipStyle>): ClipStyle {
  const style: ClipStyle = { ...DEFAULT_STYLE, ...raw, captions: { ...DEFAULT_STYLE.captions, ...(raw.captions ?? {}) } };
  if (!raw.version && (raw.layout ?? "fill") === "fill" && (raw.cropX ?? 0.5) === 0.5) style.layout = "auto";
  return style;
}

/**
 * Crop window (source pixels) around a tracked face for a panel of the given aspect,
 * following the face over time.
 */
function faceCrop(track: FaceTrack, W: number, H: number, aspect: number, zoom: number, toOut: (t: number) => number) {
  const faceH = [...track.samples.map((s) => s.h)].sort((a, b) => a - b)[Math.floor(track.samples.length / 2)] * H;
  let ch = Math.min(H, faceH * zoom);
  let cw = ch * aspect;
  if (cw > W) {
    cw = W;
    ch = cw / aspect;
  }
  const cwE = even(cw);
  const chE = even(ch);
  const x = trackExpr(track, (s) => s.cx * W - cwE / 2, toOut, 1, 0, W - cwE);
  // face centre at ~48% of the panel height → natural headroom above the hair
  const y = trackExpr(track, (s) => s.cy * H - chE * 0.48, toOut, 1, 0, H - chE);
  return `crop=${cwE}:${chE}:${x}:${y}`;
}

/** Cover-crop the full frame to an aspect, horizontal focus 0..1. */
function coverCrop(W: number, H: number, aspect: number, focusX: number) {
  if (W / H > aspect) {
    const cw = even(H * aspect);
    return `crop=${cw}:${even(H)}:${Math.round((W - cw) * Math.max(0, Math.min(1, focusX)))}:0`;
  }
  const ch = even(W / aspect);
  return `crop=${even(W)}:${ch}:0:${Math.round((H - ch) / 2)}`;
}

function buildGraph(o: {
  W: number;
  H: number;
  pieces: Piece[];
  hasAudio: boolean;
  plan: LayoutPlan;
  style: ClipStyle;
  zooms: number[];
  outDur: number;
  toOut: (t: number) => number;
}) {
  const g: string[] = [];
  const { W, H, pieces } = o;

  // 1) jump cuts — keep only the pieces with speech/action
  g.push(`[0:v]fps=${FPS},setsar=1[v0]`);
  if (pieces.length > 1) {
    const n = pieces.length;
    g.push(`[v0]split=${n}${pieces.map((_, i) => `[vs${i}]`).join("")}`);
    pieces.forEach((p, i) => g.push(`[vs${i}]trim=start=${p.a.toFixed(3)}:end=${p.b.toFixed(3)},setpts=PTS-STARTPTS[vp${i}]`));
    if (o.hasAudio) {
      g.push(`[0:a]asplit=${n}${pieces.map((_, i) => `[as${i}]`).join("")}`);
      pieces.forEach((p, i) => g.push(`[as${i}]atrim=start=${p.a.toFixed(3)}:end=${p.b.toFixed(3)},asetpts=PTS-STARTPTS[ap${i}]`));
      g.push(`${pieces.map((_, i) => `[vp${i}][ap${i}]`).join("")}concat=n=${n}:v=1:a=1[vc][ac]`);
    } else {
      g.push(`${pieces.map((_, i) => `[vp${i}]`).join("")}concat=n=${n}:v=1:a=0[vc]`);
    }
  } else {
    const p = pieces[0];
    g.push(`[v0]trim=start=${p.a.toFixed(3)}:end=${p.b.toFixed(3)},setpts=PTS-STARTPTS[vc]`);
    if (o.hasAudio) g.push(`[0:a]atrim=start=${p.a.toFixed(3)}:end=${p.b.toFixed(3)},asetpts=PTS-STARTPTS[ac]`);
  }

  // 2) layout (+ punch-in zooms on the main picture)
  const z = o.style.zooms ? zoomExpr(o.zooms) : "1";
  const zp = (w: number, h: number) =>
    z === "1" ? "" : `,zoompan=z=${z}:x=iw/2-(iw/zoom/2):y=ih/2-(ih/zoom/2):d=1:s=${w}x${h}:fps=${FPS}`;
  const { plan } = o;

  if (plan.layout === "stack" || plan.layout === "duo") {
    g.push(`[vc]split=${plan.layout === "duo" ? 3 : 2}[gm]${plan.layout === "duo" ? "[f0][f1]" : "[f0]"}`);
    // gameplay: tall centre crop, zoomed on reactions
    g.push(`[gm]${coverCrop(W, H, OUT_W / BOTTOM_H, o.style.cropX)},scale=${OUT_W}:${BOTTOM_H}${zp(OUT_W, BOTTOM_H)}[game]`);
    if (plan.layout === "duo") {
      const panelW = OUT_W / 2;
      plan.faces.forEach((f, i) =>
        g.push(`[f${i}]${faceCrop(f, W, H, panelW / TOP_H, 2.9, o.toOut)},scale=${panelW}:${TOP_H}[face${i}]`),
      );
      g.push(`[face0][face1]hstack=inputs=2,drawbox=x=${panelW - 3}:y=0:w=6:h=${TOP_H}:color=black@0.9:t=fill[top]`);
    } else {
      g.push(`[f0]${faceCrop(plan.faces[0], W, H, OUT_W / TOP_H, 2.8, o.toOut)},scale=${OUT_W}:${TOP_H}[top]`);
    }
    g.push(`[top][game]vstack=inputs=2,drawbox=x=0:y=${TOP_H - 4}:w=${OUT_W}:h=8:color=${ACCENT}@0.95:t=fill[base]`);
  } else if (plan.layout === "fit-blur") {
    g.push(`[vc]split=2[bgsrc][fgsrc]`);
    g.push(`[bgsrc]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=10:2,scale=${OUT_W}:${OUT_H},eq=brightness=-0.08[bg]`);
    g.push(`[fgsrc]scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=decrease[fg]`);
    g.push(`[bg][fg]overlay=(W-w)/2:(H-h)/2${zp(OUT_W, OUT_H)}[base]`);
  } else {
    // fill: 9:16 crop that follows the face (talking head) or the chosen focus
    const face = plan.faces[0];
    let crop: string;
    if (face && W / H > 9 / 16) {
      const cw = even(H * (9 / 16));
      crop = `crop=${cw}:${even(H)}:${trackExpr(face, (s) => s.cx * W - cw / 2, o.toOut, 1, 0, W - cw)}:0`;
    } else crop = coverCrop(W, H, 9 / 16, o.style.cropX);
    g.push(`[vc]${crop},scale=${OUT_W}:${OUT_H}${zp(OUT_W, OUT_H)}[base]`);
  }

  // 3) captions + hook, 4) progress bar
  g.push(`[base]ass=subs.ass[cap]`);
  if (o.style.progressBar) {
    g.push(`color=c=${ACCENT}:s=${OUT_W}x10:r=${FPS}[bar]`);
    g.push(`[cap][bar]overlay=x=-w+w*t/${o.outDur.toFixed(3)}:y=H-h:shortest=1:eval=frame,format=yuv420p[vo]`);
  } else g.push(`[cap]format=yuv420p[vo]`);

  // 5) audio: platform loudness (-14 LUFS)
  if (o.hasAudio) g.push(`[ac]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[ao]`);
  return g.join(";");
}

/**
 * If the background full-video download will finish soon (< ~75s by its current
 * rate), waiting is faster than fetching a section that competes for bandwidth.
 * Returns the local file, or null to fall back to a section download.
 */
async function waitForFullVideo(ctx: JobContext, projectId: string): Promise<string | null> {
  const deadline = Date.now() + 4 * 60_000;
  while (Date.now() < deadline && !ctx.isCanceled()) {
    const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", projectId);
    if (p?.file_path && fs.existsSync(p.file_path)) return p.file_path;
    const dl = get<JobRow>(
      "SELECT * FROM jobs WHERE project_id = ? AND type = 'fetchvideo' ORDER BY created_at DESC LIMIT 1",
      projectId,
    );
    if (!dl || dl.status === "failed" || dl.status === "canceled" || dl.status === "done") return null;
    if (dl.status === "running" && dl.started_at && dl.progress > 0.05) {
      const elapsed = (Date.now() - new Date(dl.started_at).getTime()) / 1000;
      const remaining = (elapsed * (1 - dl.progress)) / dl.progress;
      if (remaining > 75) return null; // long download (e.g. multi-hour video) → use exact sections
      ctx.progress(-1, `Full video almost downloaded (~${Math.ceil(remaining)}s) — waiting`);
    } else if (dl.status === "queued" || dl.progress <= 0.05) {
      if (Date.now() > deadline - 3.5 * 60_000) return null;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return null;
}

/**
 * Render one professional 9:16 short:
 * jump cuts → auto layout (facecam over gameplay / duo / face-tracked crop) → punch-in zooms
 * → animated captions + hook → progress bar → loudness-normalised audio.
 */
export async function render(ctx: JobContext) {
  const clipId = String(ctx.payload.clipId);
  const clip = get<ClipRow>("SELECT * FROM clips WHERE id = ?", clipId);
  if (!clip) throw new Error("Clip not found");
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", clip.project_id);
  if (!p) throw new Error("Project not found");
  patch("clips", clip.id, { status: "rendering", error: null });
  const dir = dirs.clip(clip.id);

  let input = p.file_path && fs.existsSync(p.file_path) ? p.file_path : null;
  if (!input && p.source_type === "url") input = await waitForFullVideo(ctx, p.id);
  let seek = clip.start;
  let usedSection = false;
  if (!input) {
    if (p.source_type !== "url" || !p.source_url) throw new Error("Source video missing");
    ctx.log(`Full video still downloading — fetching only ${clip.start.toFixed(1)}–${clip.end.toFixed(1)}s`);
    input = await downloadSection(ctx, p.source_url, dir, clip.start, clip.end);
    seek = 0;
    usedSection = true;
  }

  const style = resolveStyle(parseJson<Partial<ClipStyle>>(clip.style, {}));
  const dur = clip.end - clip.start;
  const info = await probe(input);
  const W = info.width || p.width || 1920;
  const H = info.height || p.height || 1080;

  const transcript = p.transcript_path
    ? (JSON.parse(fs.readFileSync(p.transcript_path, "utf8")) as Transcript)
    : { segments: [] as Transcript["segments"] };
  const words = transcript.segments.flatMap((s) => s.words);

  let energy: number[] | null = null;
  let median = -30;
  try {
    if (p.audio_path && fs.existsSync(p.audio_path)) {
      energy = loadEnergy(p.audio_path);
      const audible = energy.filter((d) => d > -60).sort((a, b) => a - b);
      median = audible[Math.floor(audible.length / 2)] ?? -30;
    }
  } catch {
    energy = null;
  }

  // 1) jump cuts
  const pieces = style.jumpCuts ? jumpCutPieces({ words, clipStart: clip.start, dur, energy, energyMedian: median }) : [{ a: 0, b: dur }];
  const outDur = piecesDuration(pieces);
  const map = timeMapper(pieces);
  const toOut = clampMapper(pieces);
  if (pieces.length > 1) ctx.log(`Jump cuts: removed ${(dur - outDur).toFixed(1)}s of dead air (${pieces.length} pieces)`);

  // 2) layout
  ctx.progress(usedSection ? 0.42 : 0.03, "Finding faces & planning the edit");
  let plan: LayoutPlan = { layout: "fill", faces: [], reason: "manual" };
  if (style.layout === "auto" || style.layout === "stack" || style.layout === "duo" || style.layout === "fill") {
    let tracks: FaceTrack[] = [];
    try {
      tracks = await trackFaces(input, seek, dur, dir);
    } catch (e) {
      ctx.log(`Face detection skipped: ${(e as Error).message.split("\n")[0]}`);
    }
    const auto = planLayout(tracks);
    if (style.layout === "auto") plan = auto;
    else if (style.layout === "duo" && tracks.length >= 2)
      plan = { layout: "duo", faces: tracks.slice(0, 2).sort((a, b) => a.samples[0].cx - b.samples[0].cx), reason: "duo (chosen)" };
    else if ((style.layout === "stack" || style.layout === "duo") && tracks.length) plan = { layout: "stack", faces: [tracks[0]], reason: "stack (chosen)" };
    else if (style.layout === "fill") plan = { layout: "fill", faces: style.cropX === 0.5 ? tracks.slice(0, 1) : [], reason: "fill (chosen)" };
    else plan = auto;
  } else plan = { layout: "fit-blur", faces: [], reason: "fit-blur (chosen)" };
  ctx.log(`Layout: ${plan.layout} — ${plan.reason}`);

  // 3) zooms on the loudest reactions
  const zooms = style.zooms ? zoomMoments({ clipStart: clip.start, dur, energy, energyMedian: median, map }) : [];
  if (zooms.length) ctx.log(`Punch-in zooms at ${zooms.map((z) => z.toFixed(1) + "s").join(", ")}`);

  // 4) captions on the output timeline
  const outWords: Word[] = [];
  for (const w of words) {
    if (w.end <= clip.start || w.start >= clip.end) continue;
    const s = map(w.start - clip.start);
    if (s == null) continue;
    const e = map(Math.min(w.end, clip.end) - clip.start) ?? s + 0.3;
    outWords.push({ start: s, end: Math.max(s + 0.05, e), word: w.word });
  }
  const stacked = plan.layout === "stack" || plan.layout === "duo";
  fs.writeFileSync(
    path.join(dir, "subs.ass"),
    buildAss({
      words: outWords,
      dur: outDur,
      style: style.captions,
      hook: style.hookTitle ? clip.hook : null,
      // stacked: hook at the top of the gameplay (never over a face), captions lower in the gameplay
      position: stacked && style.captions.position === DEFAULT_STYLE.captions.position ? 0.64 : undefined,
      hookMarginV: stacked ? TOP_H + 36 : undefined,
    }),
    "utf8",
  );

  const graph = buildGraph({ W, H, pieces, hasAudio: info.hasAudio, plan, style, zooms, outDur, toOut });
  fs.writeFileSync(path.join(dir, "graph.txt"), graph, "utf8"); // for debugging

  const out = path.join(dir, "clip.mp4");
  const preferred = getSetting("encoder");
  const gpuDecode = getSetting("gpu_decode") === "1";
  const attempts: { hw: boolean; enc: string }[] = [];
  const nvenc = preferred === "libx264" ? { ok: false } : await nvencStatus();
  if (preferred !== "libx264" && !nvenc.ok) {
    ctx.log(`NVENC unavailable (${nvenc.error ?? "unknown"}) — encoding on CPU. Update your NVIDIA driver to use the GPU encoder.`);
  }
  if (preferred !== "libx264" && nvenc.ok) {
    if (gpuDecode) attempts.push({ hw: true, enc: preferred });
    attempts.push({ hw: false, enc: preferred });
  }
  if (gpuDecode) attempts.push({ hw: true, enc: "libx264" });
  attempts.push({ hw: false, enc: "libx264" });

  let lastErr: unknown;
  for (const a of attempts) {
    ctx.log(`Rendering ${outDur.toFixed(1)}s (${plan.layout}) with ${a.enc}${a.hw ? " + CUDA decode" : ""}`);
    const args = [
      "-y",
      ...(a.hw ? ["-hwaccel", "cuda"] : []),
      "-ss", seek.toFixed(3),
      "-t", dur.toFixed(3),
      "-i", input,
      "-filter_complex", graph,
      "-map", "[vo]",
      ...(info.hasAudio ? ["-map", "[ao]"] : []),
      ...encoderArgs(a.enc),
      "-r", String(FPS),
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
      "-movflags", "+faststart",
      "-progress", "pipe:1", "-nostats",
      "clip.mp4",
    ];
    try {
      await runProc(BIN.ffmpeg, args, {
        cwd: dir,
        onSpawn: ctx.track,
        onStdout: (l) => {
          const s = progressSeconds(l);
          if (s != null) {
            const f = Math.min(1, s / outDur);
            ctx.progress(usedSection ? 0.45 + 0.55 * f : 0.05 + 0.95 * f, `Rendering ${Math.round(f * 100)}%`);
          }
        },
      });
      lastErr = null;
      break;
    } catch (e) {
      lastErr = e;
      if (ctx.isCanceled()) throw e;
      ctx.log(`Attempt failed: ${(e as Error).message.split("\n").slice(-3).join(" ")}`);
    }
  }
  if (usedSection) fs.rmSync(input, { force: true });
  if (lastErr) throw lastErr;

  const thumb = path.join(dir, "thumb.jpg");
  await runProc(BIN.ffmpeg, ["-y", "-ss", String(Math.min(1.5, outDur / 2)), "-i", out, "-frames:v", "1", "-vf", "scale=540:-2", thumb]).catch(
    () => null,
  );

  patch("clips", clip.id, {
    status: "ready",
    output_path: out,
    thumb_path: fs.existsSync(thumb) ? thumb : null,
  });

  const opts: ProjectOptions = { ...DEFAULT_PROJECT_OPTIONS, ...parseJson<Partial<ProjectOptions>>(p.options, {}) };
  if (opts.autoPublishAccountIds?.length) {
    schedulePublications({ clipId: clip.id, accountIds: opts.autoPublishAccountIds });
    ctx.log(`Queued auto-publish to ${opts.autoPublishAccountIds.length} account(s)`);
  }
}
