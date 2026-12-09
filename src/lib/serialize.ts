import { parseJson } from "./db";
import type { PlatformSeo, Research } from "./seo/research";
import { mediaUrl } from "./paths";
import type { AccountRow, ClipRow, JobRow, LiveSessionRow, ProjectRow, PublicationRow } from "./types";

export const projectDto = (p: ProjectRow) => ({
  id: p.id,
  title: p.title,
  sourceType: p.source_type,
  sourceUrl: p.source_url,
  liveSessionId: p.live_session_id,
  videoUrl: mediaUrl(p.file_path?.endsWith(".mp4") ? p.file_path : null),
  thumbUrl: mediaUrl(p.thumb_path),
  duration: p.duration,
  width: p.width,
  height: p.height,
  language: p.language,
  status: p.status,
  error: p.error,
  options: parseJson(p.options, {}),
  research: parseJson<Research | null>(p.research, null),
  createdAt: p.created_at,
});

export const clipDto = (c: ClipRow) => ({
  id: c.id,
  projectId: c.project_id,
  title: c.title,
  hook: c.hook,
  reason: c.reason,
  caption: c.caption,
  hashtags: parseJson<string[]>(c.hashtags, []),
  start: c.start,
  end: c.end,
  score: c.score,
  status: c.status,
  style: parseJson(c.style, {}),
  seo: parseJson<PlatformSeo | null>(c.seo, null),
  videoUrl: mediaUrl(c.output_path),
  thumbUrl: mediaUrl(c.thumb_path),
  error: c.error,
  createdAt: c.created_at,
});

export const accountDto = (a: AccountRow) => ({
  id: a.id,
  platform: a.platform,
  externalId: a.external_id,
  name: a.display_name,
  avatarUrl: a.avatar_url,
  expiresAt: a.expires_at,
  createdAt: a.created_at,
});

export const publicationDto = (p: PublicationRow & { platform?: string; account_name?: string; clip_title?: string; clip_thumb?: string | null }) => ({
  id: p.id,
  clipId: p.clip_id,
  accountId: p.account_id,
  platform: p.platform,
  accountName: p.account_name,
  clipTitle: p.clip_title,
  clipThumbUrl: mediaUrl(p.clip_thumb),
  text: parseJson<{ caption: string; title: string }>(p.caption, { caption: "", title: "" }),
  privacy: p.privacy,
  status: p.status,
  scheduledAt: p.scheduled_at,
  remoteUrl: p.remote_url,
  error: p.error,
  createdAt: p.created_at,
});

export const jobDto = (j: JobRow, withLog = false) => ({
  id: j.id,
  type: j.type,
  status: j.status,
  progress: j.progress,
  message: j.message,
  projectId: j.project_id,
  clipId: j.clip_id,
  attempts: j.attempts,
  createdAt: j.created_at,
  startedAt: j.started_at,
  finishedAt: j.finished_at,
  ...(withLog ? { log: j.log } : {}),
});

export const liveDto = (s: LiveSessionRow) => ({
  id: s.id,
  url: s.url,
  title: s.title,
  status: s.status,
  segmentSeconds: s.segment_seconds,
  options: parseJson(s.options, {}),
  segments: s.segments,
  error: s.error,
  startedAt: s.started_at,
  stoppedAt: s.stopped_at,
});

export type ProjectDto = ReturnType<typeof projectDto>;
export type ClipDto = ReturnType<typeof clipDto>;
export type AccountDto = ReturnType<typeof accountDto>;
export type PublicationDto = ReturnType<typeof publicationDto>;
export type JobDto = ReturnType<typeof jobDto>;
export type LiveDto = ReturnType<typeof liveDto>;
