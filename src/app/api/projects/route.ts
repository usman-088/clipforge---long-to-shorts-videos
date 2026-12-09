import { all, newId, now, run } from "@/lib/db";
import { bad, body, ok } from "@/lib/http";
import { enqueue } from "@/lib/jobs";
import { probeUrl } from "@/lib/pipeline/probeUrl";
import { projectDto } from "@/lib/serialize";
import { DEFAULT_PROJECT_OPTIONS, type ProjectOptions, type ProjectRow } from "@/lib/types";

export async function GET() {
  const rows = all<ProjectRow & { clip_count: number; ready_count: number }>(
    `SELECT p.*, (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id) clip_count,
            (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id AND c.status = 'ready') ready_count
     FROM projects p ORDER BY p.created_at DESC LIMIT 200`,
  );
  return ok(rows.map((r) => ({ ...projectDto(r), clipCount: r.clip_count, readyCount: r.ready_count })));
}

/** Create a project from a video URL (YouTube, Twitch VOD, Kick, X, TikTok, Vimeo, ...). */
export async function POST(req: Request) {
  const b = await body<{ url?: string; title?: string; options?: Partial<ProjectOptions> }>(req);
  const url = b.url?.trim();
  if (!url) return bad("Paste the link of a video");

  // Check the link really is a downloadable video before creating anything.
  let info;
  try {
    info = await probeUrl(url);
  } catch (e) {
    return bad((e as Error).message, 422);
  }
  if (info.isLive) {
    return bad("This is a live stream that's still running. Use the Live Clipper page to clip it while it's live.", 422);
  }

  const id = newId();
  const options = { ...DEFAULT_PROJECT_OPTIONS, ...b.options };
  run(
    `INSERT INTO projects(id, title, source_type, source_url, duration, status, options, created_at)
     VALUES(?, ?, 'url', ?, ?, 'queued', ?, ?)`,
    id,
    (b.title?.trim() || info.title || new URL(url).hostname).slice(0, 200),
    url,
    info.duration,
    JSON.stringify(options),
    now(),
  );
  enqueue("ingest", { projectId: id }, { projectId: id });
  return ok({ id });
}
