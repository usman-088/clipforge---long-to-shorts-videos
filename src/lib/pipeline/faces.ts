import fs from "node:fs";
import path from "node:path";
import { BIN, SCRIPTS_DIR } from "../paths";
import { runProc } from "../proc";
import type { Layout } from "../types";

/** A face tracked across the clip: normalised box per sample time (source seconds from clip start). */
export interface FaceTrack {
  samples: { t: number; cx: number; cy: number; w: number; h: number }[];
  presence: number; // share of sampled frames it appears in
  size: number; // median face width (0..1 of frame width)
}

export interface LayoutPlan {
  layout: Exclude<Layout, "auto">;
  faces: FaceTrack[]; // 1 for stack/fill, 2 for duo
  reason: string;
}

const SAMPLES = 10;
const BIG_FACE = 0.12; // face wider than 12% of the frame → it's a talking-head shot, not a facecam

/** Sample frames across [start, start+dur] and detect faces (OpenCV YuNet). */
export async function trackFaces(input: string, seek: number, dur: number, workDir: string): Promise<FaceTrack[]> {
  const frames: { t: number; file: string }[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    const t = (dur * (i + 0.5)) / SAMPLES;
    const file = path.join(workDir, `face_${i}.jpg`);
    await runProc(BIN.ffmpeg, ["-y", "-loglevel", "error", "-ss", (seek + t).toFixed(2), "-i", input, "-frames:v", "1", "-vf", "scale=1280:-2", file]).catch(() => null);
    if (fs.existsSync(file)) frames.push({ t, file });
  }
  if (!frames.length) return [];
  const { stdout } = await runProc(BIN.python, [path.join(SCRIPTS_DIR, "detect_faces.py"), ...frames.map((f) => f.file)], {
    env: { ...process.env, PYTHONIOENCODING: "utf-8" },
  });
  for (const f of frames) fs.rmSync(f.file, { force: true });
  const res = JSON.parse(stdout.slice(stdout.indexOf("{"))) as { frames: { faces: number[][] }[] };

  // Greedy clustering: same person = face centre within ~9% of the frame of the track's last position
  const tracks: FaceTrack[] = [];
  res.frames.forEach((fr, i) => {
    for (const [x, y, w, h] of fr.faces) {
      const cx = x + w / 2;
      const cy = y + h / 2;
      let best: FaceTrack | null = null;
      let bestD = 0.09 + w;
      for (const tr of tracks) {
        const last = tr.samples[tr.samples.length - 1];
        if (last.t === frames[i].t) continue;
        const d = Math.hypot(last.cx - cx, (last.cy - cy) * 0.56);
        if (d < bestD) {
          bestD = d;
          best = tr;
        }
      }
      const s = { t: frames[i].t, cx, cy, w, h };
      if (best) best.samples.push(s);
      else tracks.push({ samples: [s], presence: 0, size: 0 });
    }
  });
  for (const tr of tracks) {
    tr.presence = tr.samples.length / frames.length;
    const ws = tr.samples.map((s) => s.w).sort((a, b) => a - b);
    tr.size = ws[Math.floor(ws.length / 2)];
  }
  return tracks.filter((t) => t.presence >= 0.4).sort((a, b) => b.presence * b.size - a.presence * a.size);
}

const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const spread = (v: number[]) => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2)));

/**
 * A streamer facecam sits in a fixed overlay spot near the edge of the screen and is there
 * most of the time. Game characters (NPCs, cutscenes) move around the middle — never stack those.
 */
function isFacecam(t: FaceTrack) {
  const cx = mean(t.samples.map((s) => s.cx));
  const cy = mean(t.samples.map((s) => s.cy));
  const steady = spread(t.samples.map((s) => s.cx)) < 0.06 && spread(t.samples.map((s) => s.cy)) < 0.1;
  const nearEdge = cx < 0.33 || cx > 0.67 || cy > 0.72;
  return t.presence >= 0.6 && steady && nearEdge;
}

/** Decide the layout like a human editor would. */
export function planLayout(tracks: FaceTrack[]): LayoutPlan {
  if (!tracks.length) return { layout: "fill", faces: [], reason: "no face found — centre crop" };
  const [a] = tracks;
  if (a.size >= BIG_FACE) return { layout: "fill", faces: [a], reason: "talking-head shot — crop follows the face" };
  const cams = tracks.filter((t) => t.size < BIG_FACE && isFacecam(t));
  if (cams.length >= 2) {
    const pair = cams.slice(0, 2).sort((p, q) => p.samples[0].cx - q.samples[0].cx);
    return { layout: "duo", faces: pair, reason: "two facecams — both faces on top, gameplay below" };
  }
  if (cams.length === 1) return { layout: "stack", faces: [cams[0]], reason: "facecam found — face on top, gameplay below" };
  return { layout: "fill", faces: [], reason: "only in-game faces — gameplay crop" };
}

/**
 * ffmpeg expression for a value that follows the face over time (piecewise-linear
 * between samples, eased with a moving average so the camera doesn't jitter).
 * `toOut` maps source-clip time → output time (jump cuts shift the timeline).
 */
export function trackExpr(
  track: FaceTrack,
  pick: (s: FaceTrack["samples"][number]) => number,
  toOut: (t: number) => number,
  scale: number,
  min: number,
  max: number,
) {
  const raw = track.samples.map((s) => ({ t: toOut(s.t), v: pick(s) }));
  // smooth: average with neighbours
  const pts = raw.map((p, i) => ({
    t: p.t,
    v: (raw[Math.max(0, i - 1)].v + p.v * 2 + raw[Math.min(raw.length - 1, i + 1)].v) / 4,
  }));
  const clamp = (v: number) => Math.round(Math.max(min, Math.min(max, v * scale)));
  if (pts.length === 1) return String(clamp(pts[0].v));
  // nested if(): before first → first value; between i and i+1 → lerp; after last → last value
  let expr = String(clamp(pts[pts.length - 1].v));
  for (let i = pts.length - 2; i >= 0; i--) {
    const a = pts[i];
    const b = pts[i + 1];
    const va = clamp(a.v);
    const vb = clamp(b.v);
    const span = Math.max(0.01, b.t - a.t);
    expr = `if(lt(t\\,${b.t.toFixed(2)})\\,${va}+(${vb - va})*max(0\\,(t-${a.t.toFixed(2)}))/${span.toFixed(2)}\\,${expr})`;
  }
  return expr;
}
