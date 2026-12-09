import path from "node:path";
import { get, patch } from "../db";
import { enqueue } from "../jobs";
import { BIN, dirs, SCRIPTS_DIR } from "../paths";
import { runProc } from "../proc";
import { getSetting } from "../settings";
import type { ProjectRow } from "../types";
import type { JobContext } from "./context";

/** Word-level transcription on the GPU via faster-whisper. */
export async function transcribe(ctx: JobContext) {
  const projectId = String(ctx.payload.projectId);
  const p = get<ProjectRow>("SELECT * FROM projects WHERE id = ?", projectId);
  if (!p?.audio_path) throw new Error("Audio not extracted yet");
  patch("projects", p.id, { status: "transcribing", error: null });

  const out = path.join(dirs.project(p.id), "transcript.json");
  const model = getSetting("whisper_model");
  const device = getSetting("whisper_device");
  ctx.log(`Transcribing with faster-whisper ${model} on ${device}`);
  ctx.progress(0.01, "Loading Whisper model (first run downloads it)");

  let language = "";
  await runProc(BIN.python, [path.join(SCRIPTS_DIR, "transcribe.py"), p.audio_path, out, "--model", model, "--device", device, "--mode", getSetting("transcribe_mode")], {
    onSpawn: ctx.track,
    env: { ...process.env, PYTHONIOENCODING: "utf-8", HF_HUB_DISABLE_SYMLINKS_WARNING: "1" },
    onStdout: (l) => {
      try {
        const msg = JSON.parse(l) as { progress?: number; info?: string; done?: boolean; language?: string };
        if (msg.progress != null) ctx.progress(msg.progress, `Transcribing ${Math.round(msg.progress * 100)}%`);
        if (msg.info) ctx.log(msg.info);
        if (msg.language) language = msg.language;
      } catch {
        ctx.log(l);
      }
    },
    onStderr: (l) => {
      if (!/it\/s|%\|/.test(l)) ctx.log(l);
    },
  });

  patch("projects", p.id, { transcript_path: out, language, status: "analyzing" });
  enqueue("analyze", { projectId: p.id }, { projectId: p.id });
}
