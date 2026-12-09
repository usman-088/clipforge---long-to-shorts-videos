import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { all, get, newId, now, parseJson, patch, run } from "../src/lib/db";
import { enqueue } from "../src/lib/jobs";
import { BIN, dirs } from "../src/lib/paths";
import { killTree } from "../src/lib/proc";
import { ytdlpCommonArgs } from "../src/lib/ytdlp";
import { DEFAULT_PROJECT_OPTIONS, type LiveSessionRow, type ProjectOptions } from "../src/lib/types";

/**
 * Live-stream clipper: yt-dlp pipes the stream into ffmpeg's segment muxer.
 * Every finished segment becomes a project that flows through the normal
 * transcribe → Claude → render (→ auto-publish) pipeline.
 */
interface Recorder {
  ytdlp: ChildProcess;
  ffmpeg: ChildProcess;
  ended: boolean;
}
const recorders = new Map<string, Recorder>();

function start(s: LiveSessionRow) {
  const dir = dirs.live(s.id);
  console.log(`[live] starting ${s.url}`);
  const ytdlp = spawn(BIN.ytdlp, [...ytdlpCommonArgs(), "--no-part", "--newline", "--no-playlist", "-f", "best[height<=1080]/best", "-o", "-", s.url], {
    windowsHide: true,
  });
  const ffmpeg = spawn(
    BIN.ffmpeg,
    [
      "-hide_banner", "-loglevel", "error",
      "-i", "pipe:0",
      "-c", "copy",
      "-f", "segment",
      "-segment_time", String(s.segment_seconds),
      "-reset_timestamps", "1",
      "seg_%04d.ts",
    ],
    { cwd: dir, windowsHide: true },
  );
  ytdlp.stdout.pipe(ffmpeg.stdin);
  ffmpeg.stdin.on("error", () => null);
  let errTail = "";
  ytdlp.stderr.on("data", (d: Buffer) => {
    errTail = (errTail + d.toString()).slice(-1500);
  });
  const rec: Recorder = { ytdlp, ffmpeg, ended: false };
  recorders.set(s.id, rec);
  patch("live_sessions", s.id, { status: "recording", error: null });

  ffmpeg.on("close", () => {
    rec.ended = true;
    const cur = get<LiveSessionRow>("SELECT * FROM live_sessions WHERE id = ?", s.id);
    collect(s.id, true);
    recorders.delete(s.id);
    if (!cur) return;
    const segs = fs.readdirSync(dir).filter((f) => f.endsWith(".ts")).length;
    const failed = cur.status === "recording" && segs === 0 && cur.segments === 0;
    patch("live_sessions", s.id, {
      status: failed ? "failed" : "stopped",
      stopped_at: now(),
      error: failed ? errTail.split("\n").filter(Boolean).slice(-3).join(" ") || "Stream could not be opened" : null,
    });
  });
}

/** Turn completed segments into projects. `final` includes the last (still open) one. */
function collect(sessionId: string, final = false) {
  const s = get<LiveSessionRow>("SELECT * FROM live_sessions WHERE id = ?", sessionId);
  if (!s) return;
  const dir = dirs.live(s.id);
  const segs = fs
    .readdirSync(dir)
    .filter((f) => /^seg_\d+\.ts$/.test(f))
    .sort();
  const ready = final ? segs : segs.slice(0, -1);
  const done = new Set(
    all<{ source_url: string }>("SELECT source_url FROM projects WHERE live_session_id = ?", s.id).map((r) => r.source_url),
  );
  const opts: ProjectOptions = { ...DEFAULT_PROJECT_OPTIONS, ...parseJson<Partial<ProjectOptions>>(s.options, {}) };
  let count = s.segments;
  for (const f of ready) {
    if (done.has(f)) continue;
    const full = path.join(dir, f);
    if (fs.statSync(full).size < 300_000) continue; // a few seconds at most — skip
    const id = newId();
    count++;
    run(
      `INSERT INTO projects(id, title, source_type, source_url, live_session_id, file_path, status, options, created_at)
       VALUES(?, ?, 'live', ?, ?, ?, 'queued', ?, ?)`,
      id,
      `${s.title} · Part ${count}`,
      f,
      s.id,
      full,
      JSON.stringify({ ...opts, minLen: Math.min(opts.minLen, 15) }),
      now(),
    );
    enqueue("ingest", { projectId: id }, { projectId: id });
    console.log(`[live] segment ${f} → project ${id}`);
  }
  if (count !== s.segments) patch("live_sessions", s.id, { segments: count });
}

export function liveTick() {
  for (const s of all<LiveSessionRow>("SELECT * FROM live_sessions WHERE status IN ('starting', 'recording', 'stopping')")) {
    const rec = recorders.get(s.id);
    if (s.status === "starting" && !rec) start(s);
    else if (s.status === "stopping") {
      if (rec) {
        killTree(rec.ytdlp);
        // give ffmpeg a moment to flush the last segment
        setTimeout(() => rec.ffmpeg.exitCode === null && killTree(rec.ffmpeg), 4000);
      } else {
        collect(s.id, true);
        patch("live_sessions", s.id, { status: "stopped", stopped_at: now() });
      }
    } else if (rec && !rec.ended) collect(s.id);
    else if (!rec && s.status === "recording") {
      // worker restarted while recording — resume capture
      start(s);
    }
  }
}

export function stopAllRecorders() {
  for (const r of recorders.values()) {
    killTree(r.ytdlp);
    killTree(r.ffmpeg);
  }
}
