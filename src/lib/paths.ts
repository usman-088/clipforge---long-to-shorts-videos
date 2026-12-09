import fs from "node:fs";
import path from "node:path";

/**
 * Project root (both `next dev` and the worker run from here).
 * `turbopackIgnore` stops the bundler from tracing these paths as file dependencies.
 */
export const ROOT = path.resolve(/* turbopackIgnore: true */ process.cwd());

/**
 * Data (database, videos, renders) lives NEXT TO the project, not inside it:
 * the dev server watches the project folder, so the worker's database heartbeat and
 * render output inside it made open pages reload every ~1.5 s.
 * Default: <parent>/clipforge-storage. Older installs that still have ./storage keep using it.
 */
const LEGACY_STORAGE = path.join(/* turbopackIgnore: true */ ROOT, "storage");
const DEFAULT_STORAGE = path.resolve(/* turbopackIgnore: true */ ROOT, "..", `${path.basename(ROOT)}-storage`);
export const STORAGE_DIR = path.resolve(
  process.env.STORAGE_DIR ||
    (fs.existsSync(path.join(LEGACY_STORAGE, "clipforge.db")) && !fs.existsSync(DEFAULT_STORAGE) ? LEGACY_STORAGE : DEFAULT_STORAGE),
);
export const DB_PATH = path.join(STORAGE_DIR, "clipforge.db");

const isWin = process.platform === "win32";
const venvBin = path.join(ROOT, ".venv", isWin ? "Scripts" : "bin");

export const BIN = {
  python: process.env.PYTHON_BIN || path.join(venvBin, isWin ? "python.exe" : "python"),
  ytdlp: process.env.YTDLP_BIN || (fs.existsSync(path.join(venvBin, isWin ? "yt-dlp.exe" : "yt-dlp"))
    ? path.join(venvBin, isWin ? "yt-dlp.exe" : "yt-dlp")
    : "yt-dlp"),
  ffmpeg: process.env.FFMPEG_BIN || "ffmpeg",
  ffprobe: process.env.FFPROBE_BIN || "ffprobe",
};

export const SCRIPTS_DIR = path.join(ROOT, "scripts");

export function ensureDir(p: string) {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

export const dirs = {
  project: (id: string) => ensureDir(path.join(STORAGE_DIR, "projects", id)),
  clip: (id: string) => ensureDir(path.join(STORAGE_DIR, "clips", id)),
  live: (id: string) => ensureDir(path.join(STORAGE_DIR, "live", id)),
  uploads: () => ensureDir(path.join(STORAGE_DIR, "uploads")),
};

/** Convert an absolute storage path into a URL served by /api/media. */
export function mediaUrl(abs: string | null | undefined): string | null {
  if (!abs) return null;
  const rel = path.relative(STORAGE_DIR, abs);
  if (rel.startsWith("..")) return null;
  return "/api/media/" + rel.split(path.sep).map(encodeURIComponent).join("/");
}
