import fs from "node:fs";
import path from "node:path";
import { nvencStatus } from "../gpu";
import { BIN } from "../paths";
import { runProc } from "../proc";
import { AUDIO_FORMAT, VIDEO_FORMAT, ytdlpCommonArgs } from "../ytdlp";
import type { JobContext } from "./context";
import { friendlyDownloadError } from "./probeUrl";

interface DlOpts {
  url: string;
  format: string;
  outTemplate: string;
  extra?: string[];
  ctx: JobContext;
  /** maps 0..1 download progress into the job's progress range */
  progress?: (p: number) => void;
  label?: string;
}

async function ytdlp({ url, format, outTemplate, extra = [], ctx, progress, label = "Downloading" }: DlOpts) {
  let title = "";
  await runProc(
    BIN.ytdlp,
    [
      "--newline",
      "--no-playlist",
      "--no-simulate",
      "--no-part",
      ...ytdlpCommonArgs(),
      "--print", "before_dl:TITLE=%(title)s",
      "-f", format,
      "-o", outTemplate,
      ...extra,
      url,
    ],
    {
      onSpawn: ctx.track,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      onStdout: (l) => {
        if (l.startsWith("TITLE=")) title = l.slice(6);
        const m = /\[download\]\s+([\d.]+)%(?:.*?at\s+(\S+))?(?:.*?ETA\s+(\S+))?/.exec(l);
        if (m) {
          progress?.(Number(m[1]) / 100);
          ctx.progress(-1, `${label} ${Number(m[1]).toFixed(0)}%${m[2] ? ` · ${m[2]}` : ""}${m[3] && m[3] !== "Unknown" ? ` · ETA ${m[3]}` : ""}`);
        } else if (!l.startsWith("[download]")) ctx.log(l);
      },
      onStderr: (l) => ctx.log(l),
    },
  ).catch((e: Error) => {
    if (ctx.isCanceled()) throw e;
    throw new Error(friendlyDownloadError(e.message));
  });
  return title;
}

function findOutput(dir: string, prefix: string) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(prefix + ".") && !/\.(part|ytdl|jpg|webp|png)$/.test(f))
    .map((f) => path.join(dir, f))[0];
}

/** Audio only (≈ 1/15th the size of the video) so transcription can start right away. */
export async function downloadAudio(ctx: JobContext, url: string, dir: string, progress: (p: number) => void) {
  const title = await ytdlp({
    url,
    format: AUDIO_FORMAT,
    outTemplate: path.join(dir, "audio_src.%(ext)s"),
    extra: ["--write-thumbnail", "--convert-thumbnails", "jpg", "-o", `thumbnail:${path.join(dir, "thumb.%(ext)s")}`],
    ctx,
    progress,
    label: "Downloading audio",
  });
  const file = findOutput(dir, "audio_src");
  if (!file) throw new Error("Audio download finished but no file was found");
  return { file, title };
}

/** Full video for preview/editing — runs in the background while transcription + Claude work. */
export async function downloadVideo(ctx: JobContext, url: string, dir: string) {
  await ytdlp({
    url,
    format: VIDEO_FORMAT,
    outTemplate: path.join(dir, "source.%(ext)s"),
    extra: ["--merge-output-format", "mp4"],
    ctx,
    progress: (p) => ctx.progress(p * 0.95),
    label: "Downloading video",
  });
  let file = findOutput(dir, "source");
  if (!file) throw new Error("Video download finished but no file was found");
  if (path.extname(file).toLowerCase() !== ".mp4") file = await toMp4(ctx, file, path.join(dir, "source.mp4"));
  return file;
}

/** Exactly [start, end] of the remote video (frame-accurate) — used to render before the full download finishes. */
export async function downloadSection(ctx: JobContext, url: string, dir: string, start: number, end: number) {
  for (const f of fs.readdirSync(dir)) if (f.startsWith("section.")) fs.rmSync(path.join(dir, f), { force: true });
  await ytdlp({
    url,
    format: VIDEO_FORMAT,
    outTemplate: path.join(dir, "section.%(ext)s"),
    extra: ["--download-sections", `*${start.toFixed(2)}-${end.toFixed(2)}`, "--merge-output-format", "mp4"],
    ctx,
    progress: (p) => ctx.progress(p * 0.4),
    label: "Fetching clip section",
  });
  const file = findOutput(dir, "section");
  if (!file) throw new Error("Section download finished but no file was found");
  return file;
}

/** Remux to MP4 (fast); re-encode only if the codecs can't live in MP4. */
export async function toMp4(ctx: JobContext, input: string, out: string) {
  ctx.log("Converting to MP4");
  try {
    await runProc(BIN.ffmpeg, ["-y", "-i", input, "-c", "copy", "-movflags", "+faststart", out], { onSpawn: ctx.track });
  } catch {
    const nv = await nvencStatus();
    ctx.log(`Stream copy failed, re-encoding (${nv.ok ? "NVENC" : "CPU"})`);
    const venc = nv.ok ? ["-c:v", "h264_nvenc", "-preset", "p4", "-cq", "21"] : ["-c:v", "libx264", "-preset", "superfast", "-crf", "20"];
    await runProc(BIN.ffmpeg, ["-y", "-i", input, ...venc, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out], {
      onSpawn: ctx.track,
    });
  }
  if (input !== out) fs.rmSync(input, { force: true });
  return out;
}
