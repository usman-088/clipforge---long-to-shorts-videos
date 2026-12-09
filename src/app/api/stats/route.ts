import { all, get } from "@/lib/db";
import { ok } from "@/lib/http";
import { clipDto, jobDto, projectDto } from "@/lib/serialize";
import type { ClipRow, JobRow, ProjectRow } from "@/lib/types";

export async function GET() {
  const count = (sql: string) => get<{ n: number }>(sql)?.n ?? 0;
  const hb = get<{ value: string }>("SELECT value FROM settings WHERE key = 'worker_heartbeat'")?.value;
  return ok({
    worker: { online: !!hb && Date.now() - new Date(hb).getTime() < 10_000, lastSeen: hb ?? null },
    counts: {
      projects: count("SELECT COUNT(*) n FROM projects"),
      clips: count("SELECT COUNT(*) n FROM clips WHERE status = 'ready'"),
      suggested: count("SELECT COUNT(*) n FROM clips"),
      published: count("SELECT COUNT(*) n FROM publications WHERE status = 'published'"),
      scheduled: count("SELECT COUNT(*) n FROM publications WHERE status IN ('scheduled','queued','uploading')"),
      accounts: count("SELECT COUNT(*) n FROM accounts"),
      liveActive: count("SELECT COUNT(*) n FROM live_sessions WHERE status IN ('starting','recording')"),
      jobsActive: count("SELECT COUNT(*) n FROM jobs WHERE status IN ('queued','running')"),
      hoursProcessed: (get<{ s: number }>("SELECT COALESCE(SUM(duration),0) s FROM projects WHERE status = 'ready'")?.s ?? 0) / 3600,
    },
    activeJobs: all<JobRow>("SELECT * FROM jobs WHERE status IN ('queued','running') ORDER BY created_at LIMIT 8").map((j) => jobDto(j)),
    recentProjects: all<ProjectRow>("SELECT * FROM projects ORDER BY created_at DESC LIMIT 5").map(projectDto),
    topClips: all<ClipRow>("SELECT * FROM clips WHERE status = 'ready' ORDER BY created_at DESC LIMIT 8").map(clipDto),
    publishedByDay: all<{ day: string; n: number }>(
      "SELECT substr(created_at,1,10) day, COUNT(*) n FROM publications WHERE status='published' AND created_at >= date('now','-13 day') GROUP BY day",
    ),
  });
}
