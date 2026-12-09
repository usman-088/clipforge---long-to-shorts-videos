import fs from "node:fs";
import path from "node:path";
import { bad, ok } from "@/lib/http";
import { STORAGE_DIR } from "@/lib/paths";
import { getSetting, setSetting } from "@/lib/settings";

const FILE = path.join(STORAGE_DIR, "cookies.txt");

export async function GET() {
  const p = getSetting("ytdlp_cookies_file");
  const exists = !!p && fs.existsSync(p);
  return ok({ hasFile: exists, updatedAt: exists ? fs.statSync(p).mtime.toISOString() : null });
}

/** Save a Netscape-format cookies.txt (exported from your browser) for yt-dlp. Stays on this PC. */
export async function POST(req: Request) {
  const text = await req.text();
  if (!text.trim()) return bad("The file is empty");
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  const valid = lines.filter((l) => l.split("\t").length >= 7);
  if (!valid.length) return bad("That isn't a Netscape cookies.txt file. Export it with a “cookies.txt” browser extension.");
  if (!valid.some((l) => /youtube\.com|google\.com/.test(l.split("\t")[0])))
    return bad("No YouTube cookies found in this file — export it while you're on youtube.com and signed in.");
  const content = text.startsWith("# Netscape HTTP Cookie File") || text.startsWith("# HTTP Cookie File") ? text : "# Netscape HTTP Cookie File\n" + text;
  fs.writeFileSync(FILE, content, "utf8");
  setSetting("ytdlp_cookies_file", FILE);
  return ok({ hasFile: true, cookies: valid.length });
}

export async function DELETE() {
  fs.rmSync(FILE, { force: true });
  setSetting("ytdlp_cookies_file", "");
  return ok({ hasFile: false });
}
