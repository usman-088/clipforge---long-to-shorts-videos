import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { DB_PATH, ensureDir, STORAGE_DIR } from "./paths";

/**
 * Single SQLite file shared by the Next.js server and the worker process.
 * WAL mode + busy timeout lets both processes read/write safely.
 */
const g = globalThis as unknown as { __clipforgeDb?: DatabaseSync };

function open(): DatabaseSync {
  ensureDir(STORAGE_DIR);
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
  migrate(db);
  return db;
}

export function db(): DatabaseSync {
  if (!g.__clipforgeDb) g.__clipforgeDb = open();
  return g.__clipforgeDb;
}

export const newId = () => randomUUID().replace(/-/g, "").slice(0, 12);
export const now = () => new Date().toISOString();

function migrate(d: DatabaseSync) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      source_type TEXT NOT NULL,          -- upload | url | live
      source_url TEXT,
      live_session_id TEXT,
      file_path TEXT,
      audio_path TEXT,
      transcript_path TEXT,
      thumb_path TEXT,
      duration REAL,
      width INTEGER,
      height INTEGER,
      language TEXT,
      status TEXT NOT NULL DEFAULT 'queued', -- queued|downloading|transcribing|analyzing|ready|failed
      error TEXT,
      options TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clips (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      hook TEXT,
      reason TEXT,
      caption TEXT,
      hashtags TEXT NOT NULL DEFAULT '[]',
      start REAL NOT NULL,
      end REAL NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'suggested', -- suggested|queued|rendering|ready|failed
      style TEXT NOT NULL DEFAULT '{}',
      output_path TEXT,
      thumb_path TEXT,
      error TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,             -- youtube|tiktok|facebook|instagram
      external_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      access_token TEXT NOT NULL,
      refresh_token TEXT,
      expires_at TEXT,
      scopes TEXT,
      meta TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      UNIQUE(platform, external_id)
    );

    CREATE TABLE IF NOT EXISTS publications (
      id TEXT PRIMARY KEY,
      clip_id TEXT NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      caption TEXT,
      privacy TEXT,
      status TEXT NOT NULL DEFAULT 'scheduled', -- scheduled|queued|uploading|processing|published|failed
      scheduled_at TEXT NOT NULL,
      remote_id TEXT,
      remote_url TEXT,
      error TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS live_sessions (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'starting', -- starting|recording|stopping|stopped|failed
      segment_seconds INTEGER NOT NULL DEFAULT 300,
      options TEXT NOT NULL DEFAULT '{}',
      segments INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      started_at TEXT NOT NULL,
      stopped_at TEXT
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,                 -- ingest|transcribe|analyze|render|publish
      payload TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'queued', -- queued|running|done|failed|canceled
      progress REAL NOT NULL DEFAULT 0,
      message TEXT,
      log TEXT NOT NULL DEFAULT '',
      project_id TEXT,
      clip_id TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_clips_project ON clips(project_id);
    CREATE INDEX IF NOT EXISTS idx_pub_status ON publications(status, scheduled_at);
  `);

  // additive migrations for existing databases
  const addColumn = (table: string, col: string, def: string) => {
    const cols = d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === col)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  addColumn("projects", "research", "TEXT"); // live trend/keyword research (JSON)
  addColumn("clips", "seo", "TEXT"); // per-platform titles/captions/hashtags (JSON)
}

// ---------- tiny query helpers ----------
type Param = string | number | bigint | null | Uint8Array;

export function all<T>(sql: string, ...params: Param[]): T[] {
  return db().prepare(sql).all(...params) as T[];
}
export function get<T>(sql: string, ...params: Param[]): T | undefined {
  return db().prepare(sql).get(...params) as T | undefined;
}
export function run(sql: string, ...params: Param[]) {
  return db().prepare(sql).run(...params);
}

/** UPDATE helper: patch(table, id, {col: value}) */
export function patch(table: string, id: string, fields: Record<string, Param | undefined>) {
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
  if (!keys.length) return;
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`;
  run(sql, ...keys.map((k) => fields[k] as Param), id);
}

export function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
