export type Platform = "youtube" | "tiktok" | "facebook" | "instagram";

export type JobType = "ingest" | "fetchvideo" | "transcribe" | "analyze" | "seo" | "render" | "publish";
export type JobStatus = "queued" | "running" | "done" | "failed" | "canceled";

/** auto = detect: facecam over gameplay ("stack"), two facecams ("duo"), or face-centred crop ("fill") */
export type Layout = "auto" | "stack" | "duo" | "fill" | "fit-blur";
export type CaptionPreset = "viral" | "clean" | "neon";

export interface CaptionStyle {
  enabled: boolean;
  font: string;
  size: number;
  color: string; // hex #RRGGBB
  highlight: string; // hex
  uppercase: boolean;
  wordsPerLine: number;
  position: number; // 0 (top) .. 1 (bottom); stacked layouts place captions on the seam
  preset?: CaptionPreset;
}

export interface ClipStyle {
  layout: Layout;
  cropX: number; // 0..1 horizontal focus for "fill"
  captions: CaptionStyle;
  hookTitle: boolean;
  /** pro edit: remove quiet pauses */
  jumpCuts?: boolean;
  /** pro edit: punch-in zooms on the loudest reactions */
  zooms?: boolean;
  /** pro edit: thin progress bar at the bottom */
  progressBar?: boolean;
  /** 2 = created with the pro-edit engine */
  version?: number;
}

export interface ProjectOptions {
  maxClips: number;
  minLen: number;
  maxLen: number;
  instructions?: string;
  autoRender: boolean;
  autoRenderTop: number;
  autoPublishAccountIds: string[];
  style: ClipStyle;
}

export interface ProjectRow {
  id: string;
  title: string;
  source_type: "upload" | "url" | "live";
  source_url: string | null;
  live_session_id: string | null;
  file_path: string | null;
  audio_path: string | null;
  transcript_path: string | null;
  thumb_path: string | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  language: string | null;
  status: string;
  error: string | null;
  options: string;
  research: string | null;
  created_at: string;
}

export interface ClipRow {
  id: string;
  project_id: string;
  title: string;
  hook: string | null;
  reason: string | null;
  caption: string | null;
  hashtags: string;
  start: number;
  end: number;
  score: number;
  status: string;
  style: string;
  seo: string | null;
  output_path: string | null;
  thumb_path: string | null;
  error: string | null;
  created_at: string;
}

export interface AccountRow {
  id: string;
  platform: Platform;
  external_id: string;
  display_name: string;
  avatar_url: string | null;
  access_token: string;
  refresh_token: string | null;
  expires_at: string | null;
  scopes: string | null;
  meta: string;
  created_at: string;
}

export interface PublicationRow {
  id: string;
  clip_id: string;
  account_id: string;
  caption: string | null;
  privacy: string | null;
  status: string;
  scheduled_at: string;
  remote_id: string | null;
  remote_url: string | null;
  error: string | null;
  created_at: string;
}

export interface LiveSessionRow {
  id: string;
  url: string;
  title: string;
  status: string;
  segment_seconds: number;
  options: string;
  segments: number;
  error: string | null;
  started_at: string;
  stopped_at: string | null;
}

export interface JobRow {
  id: string;
  type: JobType;
  payload: string;
  status: JobStatus;
  progress: number;
  message: string | null;
  log: string;
  project_id: string | null;
  clip_id: string | null;
  attempts: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface Word {
  start: number;
  end: number;
  word: string;
}
export interface Segment {
  start: number;
  end: number;
  text: string;
  words: Word[];
}
export interface Transcript {
  language: string;
  duration: number;
  segments: Segment[];
}

export const DEFAULT_CAPTIONS: CaptionStyle = {
  enabled: true,
  font: "Arial Black",
  size: 82,
  color: "#FFFFFF",
  highlight: "#FFE600",
  uppercase: true,
  wordsPerLine: 3,
  position: 0.72,
  preset: "viral",
};

export const DEFAULT_STYLE: ClipStyle = {
  layout: "auto",
  cropX: 0.5,
  captions: DEFAULT_CAPTIONS,
  hookTitle: true,
  jumpCuts: true,
  zooms: true,
  progressBar: true,
  version: 2,
};

export const DEFAULT_PROJECT_OPTIONS: ProjectOptions = {
  maxClips: 8,
  minLen: 20,
  maxLen: 60,
  autoRender: true,
  autoRenderTop: 5,
  autoPublishAccountIds: [],
  style: DEFAULT_STYLE,
};
