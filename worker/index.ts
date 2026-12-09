/**
 * ClipForge worker — runs next to `next dev` and executes the job queue:
 *   ingest (download/convert) → transcribe (GPU Whisper) → analyze (Claude)
 *   → render (GPU NVENC) → publish (TikTok / YouTube / Instagram / Facebook)
 * plus live-stream recorders.
 */
import type { ChildProcess } from "node:child_process";
import { all, get, now, patch, run } from "../src/lib/db";
import { appendLog, enqueue, setProgress } from "../src/lib/jobs";
import { analyze } from "../src/lib/pipeline/analyze";
import { CanceledError, type JobContext } from "../src/lib/pipeline/context";
import { fetchVideo, ingest } from "../src/lib/pipeline/ingest";
import { publish } from "../src/lib/pipeline/publishJob";
import { refreshSeo } from "../src/lib/pipeline/seo";
import { render } from "../src/lib/pipeline/render";
import { transcribe } from "../src/lib/pipeline/transcribe";
import { killTree } from "../src/lib/proc";
import type { JobRow, JobType } from "../src/lib/types";
import { liveTick, stopAllRecorders } from "./live";

const HANDLERS: Record<JobType, (ctx: JobContext) => Promise<void>> = {
  ingest,
  fetchvideo: fetchVideo,
  transcribe,
  analyze,
  seo: refreshSeo,
  render,
  publish,
};

// Separate lanes so stages overlap: one video can render while the next transcribes,
// and big background video downloads never block audio downloads or uploads.
//   whisper  – GPU transcription, one at a time (6 GB VRAM)
//   render   – encoding (+ section fetches); 2 so a download overlaps an encode
//   video    – full-video background downloads, one at a time (bandwidth)
//   io       – audio downloads + publishing
//   ai       – Claude calls
const LANE: Record<JobType, "io" | "video" | "whisper" | "render" | "ai"> = {
  ingest: "io",
  publish: "io",
  fetchvideo: "video",
  transcribe: "whisper",
  render: "render",
  analyze: "ai",
  seo: "ai",
};
const LIMIT = { io: 3, video: 1, whisper: 1, render: 2, ai: 2 };

interface Running {
  lane: keyof typeof LIMIT;
  children: Set<ChildProcess>;
  canceled: boolean;
}
const running = new Map<string, Running>();

function claim(job: JobRow) {
  const res = run(
    "UPDATE jobs SET status = 'running', started_at = ?, attempts = attempts + 1, message = 'Starting' WHERE id = ? AND status = 'queued'",
    now(),
    job.id,
  );
  return Number(res.changes) === 1;
}

function markFailure(job: JobRow, msg: string) {
  const payload = JSON.parse(job.payload) as Record<string, string>;
  // The background video download is optional: clips still render from exact sections.
  if (job.type === "fetchvideo" || job.type === "seo") return;
  if (job.type === "render" && payload.clipId) patch("clips", payload.clipId, { status: "failed", error: msg });
  else if (job.type === "publish" && payload.publicationId)
    patch("publications", payload.publicationId, { status: "failed", error: msg });
  else if (payload.projectId) patch("projects", payload.projectId, { status: "failed", error: msg });
}

async function execute(job: JobRow) {
  const state: Running = { lane: LANE[job.type], children: new Set(), canceled: false };
  running.set(job.id, state);
  const ctx: JobContext = {
    job,
    payload: JSON.parse(job.payload),
    log: (l) => appendLog(job.id, l),
    progress: (p, m) => setProgress(job.id, p, m),
    track: (c) => {
      state.children.add(c);
      c.on("close", () => state.children.delete(c));
    },
    isCanceled: () => state.canceled,
  };
  const t0 = Date.now();
  console.log(`[job] ▶ ${job.type} ${job.id}`);
  try {
    await HANDLERS[job.type](ctx);
    if (state.canceled) throw new CanceledError();
    patch("jobs", job.id, { status: "done", progress: 1, message: "Done", finished_at: now() });
    console.log(`[job] ✓ ${job.type} ${job.id} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (e) {
    const msg = state.canceled ? "Canceled" : (e as Error).message || String(e);
    appendLog(job.id, `ERROR: ${msg}`);
    patch("jobs", job.id, {
      status: state.canceled ? "canceled" : "failed",
      message: msg.slice(0, 300),
      finished_at: now(),
    });
    markFailure(job, msg.slice(0, 500));
    console.error(`[job] ✗ ${job.type} ${job.id}: ${msg.split("\n")[0]}`);
  } finally {
    running.delete(job.id);
  }
}

function tick() {
  // heartbeat for the dashboard
  run(
    "INSERT INTO settings(key, value) VALUES('worker_heartbeat', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    now(),
  );

  // cancellations
  for (const [id, st] of running) {
    const j = get<{ status: string }>("SELECT status FROM jobs WHERE id = ?", id);
    if (j?.status === "canceled" && !st.canceled) {
      st.canceled = true;
      st.children.forEach(killTree);
    }
  }

  // due scheduled publications → publish jobs
  for (const p of all<{ id: string; clip_id: string }>(
    "SELECT id, clip_id FROM publications WHERE status = 'scheduled' AND scheduled_at <= ?",
    now(),
  )) {
    const clip = get<{ status: string }>("SELECT status FROM clips WHERE id = ?", p.clip_id);
    if (clip?.status !== "ready") continue; // wait for render to finish
    patch("publications", p.id, { status: "queued" });
    enqueue("publish", { publicationId: p.id }, { clipId: p.clip_id });
  }

  // fill lanes
  const queued = all<JobRow>("SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at LIMIT 50");
  for (const job of queued) {
    const lane = LANE[job.type];
    if (!lane) continue;
    const inLane = [...running.values()].filter((r) => r.lane === lane).length;
    if (inLane >= LIMIT[lane]) continue;
    if (claim(job)) void execute(job);
  }

  try {
    liveTick();
  } catch (e) {
    console.error("[live]", (e as Error).message);
  }
}

// crash recovery: anything left "running" by a previous worker goes back to the queue
const recovered = run("UPDATE jobs SET status = 'queued', message = 'Recovered after restart' WHERE status = 'running'");
if (Number(recovered.changes)) console.log(`[worker] re-queued ${recovered.changes} interrupted job(s)`);

console.log("[worker] ClipForge worker online — polling job queue");
setInterval(tick, 1500);
tick();

const shutdown = () => {
  console.log("[worker] shutting down");
  for (const st of running.values()) st.children.forEach(killTree);
  stopAllRecorders();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
