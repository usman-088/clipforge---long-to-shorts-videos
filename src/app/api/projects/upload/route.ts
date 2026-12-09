import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebStream } from "node:stream/web";
import { newId, now, run } from "@/lib/db";
import { bad, ok } from "@/lib/http";
import { enqueue } from "@/lib/jobs";
import { dirs } from "@/lib/paths";
import { DEFAULT_PROJECT_OPTIONS, type ProjectOptions } from "@/lib/types";

/**
 * Raw streaming upload (no multipart) so multi-GB files never sit in memory.
 * Headers: x-filename, x-options (JSON, url-encoded)
 */
export async function POST(req: Request) {
  const filename = decodeURIComponent(req.headers.get("x-filename") || "video.mp4");
  const ext = (path.extname(filename) || ".mp4").toLowerCase();
  if (![".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v", ".ts", ".flv"].includes(ext)) return bad("Unsupported file type");
  if (!req.body) return bad("Empty upload");

  let options: ProjectOptions = DEFAULT_PROJECT_OPTIONS;
  try {
    const raw = req.headers.get("x-options");
    if (raw) options = { ...DEFAULT_PROJECT_OPTIONS, ...JSON.parse(decodeURIComponent(raw)) };
  } catch {
    /* defaults */
  }

  const id = newId();
  const dest = path.join(dirs.project(id), "source" + ext);
  await pipeline(Readable.fromWeb(req.body as unknown as NodeWebStream), fs.createWriteStream(dest));

  run(
    `INSERT INTO projects(id, title, source_type, file_path, status, options, created_at)
     VALUES(?, ?, 'upload', ?, 'queued', ?, ?)`,
    id,
    filename.replace(/\.[^.]+$/, ""),
    dest,
    JSON.stringify(options),
    now(),
  );
  enqueue("ingest", { projectId: id }, { projectId: id });
  return ok({ id });
}
