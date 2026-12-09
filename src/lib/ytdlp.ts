import fs from "node:fs";
import { getSetting } from "./settings";

/**
 * Arguments shared by every yt-dlp call:
 * - Node as the JavaScript runtime (YouTube needs one to solve its player challenges)
 * - optional cookies, which YouTube requires on networks it flags with "confirm you're not a bot"
 */
export function ytdlpCommonArgs(): string[] {
  const args = [
    "--js-runtimes", "node",
    "--extractor-args", "generic:impersonate",
    // YouTube throttles some streams to ~60 KB/s. When speed drops below this,
    // yt-dlp fetches a fresh stream URL — measured: 33 MB audio 409s → 11s.
    "--throttled-rate", "300K",
    "--retries", "10",
    "--fragment-retries", "10",
  ];
  const browser = getSetting("ytdlp_cookies_browser");
  const file = getSetting("ytdlp_cookies_file");
  if (file && fs.existsSync(file)) args.push("--cookies", file);
  else if (browser && browser !== "none") args.push("--cookies-from-browser", browser);
  return args;
}

/**
 * Always prefer the ORIGINAL audio track. YouTube now adds AI-dubbed tracks and
 * sometimes marks a dub as the default — transcribing that would be wrong.
 * Each alternative falls back to plain "best" for sites without that metadata.
 */
const ORIGINAL = "[format_note*=original]";
export const AUDIO_FORMAT = `ba${ORIGINAL}/ba/b`;
export const VIDEO_FORMAT = [
  `bv*[height<=1080][ext=mp4]+ba${ORIGINAL}[ext=m4a]`,
  `bv*[height<=1080]+ba${ORIGINAL}`,
  "bv*[height<=1080][ext=mp4]+ba[ext=m4a]",
  "bv*[height<=1080]+ba",
  "b[height<=1080]",
  "b",
].join("/");
