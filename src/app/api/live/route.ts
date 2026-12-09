import { all, get, newId, now, run } from "@/lib/db";
import { probeUrl } from "@/lib/pipeline/probeUrl";
import { bad, body, ok } from "@/lib/http";
import { liveDto } from "@/lib/serialize";
import { DEFAULT_PROJECT_OPTIONS, type LiveSessionRow, type ProjectOptions } from "@/lib/types";

export async function GET() {
  const sessions = all<LiveSessionRow>("SELECT * FROM live_sessions ORDER BY started_at DESC LIMIT 50");
  return ok(
    sessions.map((s) => ({
      ...liveDto(s),
      clips: get<{ n: number }>(
        "SELECT COUNT(*) n FROM clips c JOIN projects p ON p.id = c.project_id WHERE p.live_session_id = ? AND c.status = 'ready'",
        s.id,
      )?.n,
    })),
  );
}

/** Start recording a live stream (YouTube Live, Twitch, Kick, TikTok Live, ...). */
export async function POST(req: Request) {
  const b = await body<{ url?: string; title?: string; segmentMinutes?: number; options?: Partial<ProjectOptions> }>(req);
  const url = b.url?.trim();
  if (!url) return bad("Paste the live stream link");
  let info;
  try {
    info = await probeUrl(url);
  } catch (e) {
    return bad((e as Error).message, 422);
  }
  if (!info.isLive) {
    return bad("This link isn't live right now. For a finished video or VOD, use the Videos page instead.", 422);
  }
  const id = newId();
  const seg = Math.max(2, Math.min(30, Number(b.segmentMinutes) || 5)) * 60;
  run(
    `INSERT INTO live_sessions(id, url, title, status, segment_seconds, options, started_at)
     VALUES(?, ?, ?, 'starting', ?, ?, ?)`,
    id,
    url,
    (b.title?.trim() || info.title || new URL(url).hostname + " live").slice(0, 200),
    seg,
    JSON.stringify({ ...DEFAULT_PROJECT_OPTIONS, maxClips: 3, autoRenderTop: 3, ...b.options }),
    now(),
  );
  return ok({ id });
}
