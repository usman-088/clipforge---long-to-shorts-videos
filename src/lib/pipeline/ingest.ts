import fs from "node:fs";
import path from "node:path";
import { get, patch } from "../db";
import { enqueue } from "../jobs";
import { BIN, dirs } from "../paths";
import { runProc } from "../proc";
import type { ProjectRow } from "../types";
import type { JobContext } from "./context";
import { downloadAudio, downloadVideo, toMp4 } from "./download";
import { probe, progressSeconds } from "./media";

async function extractWav(ctx: JobContext, input: string, out: string, duration: number, from: number, span: number) {
  await runProc(
    BIN.ffmpeg,
    ["-y", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-progress", "pipe:1", "-nostats", out],
    {
      onSpawn: ctx.track,
      onStdout: (l) => {
        const s = progressSeconds(l);
        if (s != null && duration) ctx.progress(from + span * Math.min(1, s / duration), "Extracting audio");
      },
    },
  );
}

/**
 * Links: download AUDIO ONLY first (≈15x smaller) so GPU transcription starts within
 * a minute, and fetch the full video in a parallel background job.
 * Uploads / live segments: the file is already local.
 */
export async function ingest(ctx: JobContext) {
  const projectId = String(ctx.payload.projectId);
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", projectId);
  if (!p) throw new Error("Project not found");
  const dir = dirs.project(p.id);
  const audio = path.join(dir, "audio.wav");

  if (p.source_type === "url" && !(p.file_path && fs.existsSync(p.file_path))) {
    patch("projects", p.id, { status: "downloading", error: null });
    ctx.log(`Fetching audio first: ${p.source_url}`);
    const { file: audioSrc, title } = await downloadAudio(ctx, p.source_url!, dir, (x) => ctx.progress(x * 0.7));
    if (title && (!p.title || p.title === p.source_url)) patch("projects", p.id, { title: title.slice(0, 200) });

    const info = await probe(audioSrc);
    ctx.log(`Audio ${(fs.statSync(audioSrc).size / 1e6).toFixed(1)} MB, ${info.duration.toFixed(0)}s`);
    await extractWav(ctx, audioSrc, audio, info.duration, 0.7, 0.28);
    fs.rmSync(audioSrc, { force: true });

    const thumb = path.join(dir, "thumb.jpg");
    patch("projects", p.id, {
      audio_path: audio,
      thumb_path: fs.existsSync(thumb) ? thumb : null,
      duration: info.duration || p.duration,
      status: "transcribing",
    });
    enqueue("transcribe", { projectId: p.id }, { projectId: p.id });
    enqueue("fetchvideo", { projectId: p.id }, { projectId: p.id });
    ctx.log("Transcription started; full video is downloading in the background");
    return;
  }

  // Local file (upload or live segment)
  let file = p.file_path;
  if (!file || !fs.existsSync(file)) throw new Error("Source video file missing");
  if (path.extname(file).toLowerCase() !== ".mp4") {
    ctx.progress(0.1, "Converting to MP4");
    file = await toMp4(ctx, file, path.join(dir, "source.mp4"));
  }
  const info = await probe(file);
  ctx.log(`Video ${info.width}x${info.height}, ${info.duration.toFixed(1)}s, codec ${info.vcodec}`);
  if (!info.hasAudio) throw new Error("Video has no audio track — nothing to transcribe");

  ctx.progress(0.3, "Extracting audio");
  await extractWav(ctx, file, audio, info.duration, 0.3, 0.65);

  const thumb = path.join(dir, "thumb.jpg");
  await runProc(BIN.ffmpeg, [
    "-y", "-ss", String(Math.min(info.duration * 0.1, 30)), "-i", file, "-frames:v", "1", "-vf", "scale=640:-2", thumb,
  ]).catch(() => ctx.log("Thumbnail failed (non-fatal)"));

  patch("projects", p.id, {
    file_path: file,
    audio_path: audio,
    thumb_path: fs.existsSync(thumb) ? thumb : null,
    duration: info.duration,
    width: info.width,
    height: info.height,
    status: "transcribing",
  });
  enqueue("transcribe", { projectId: p.id }, { projectId: p.id });
}

/** Background job: full video for the editor's player and fastest re-renders. */
export async function fetchVideo(ctx: JobContext) {
  const projectId = String(ctx.payload.projectId);
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", projectId);
  if (!p?.source_url) throw new Error("Project not found");
  if (p.file_path && fs.existsSync(p.file_path)) return;
  const file = await downloadVideo(ctx, p.source_url, dirs.project(p.id));
  const info = await probe(file);
  ctx.log(`Video ${info.width}x${info.height}, ${(fs.statSync(file).size / 1e6).toFixed(0)} MB`);
  patch("projects", p.id, { file_path: file, width: info.width, height: info.height });
}
