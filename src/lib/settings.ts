import { all, get, run } from "./db";

/**
 * App settings live in SQLite so they can be edited from the dashboard.
 * Environment variables (.env.local) act as fallbacks.
 */
export const SETTING_DEFS = {
  claude_backend: { env: "CLIPFORGE_CLAUDE_BACKEND", secret: false, def: "subscription" }, // subscription | api
  claude_cli_path: { env: "CLIPFORGE_CLAUDE_CLI", secret: false, def: "" }, // empty = auto-detect
  anthropic_api_key: { env: "ANTHROPIC_API_KEY", secret: true, def: "" },
  claude_model: { env: "CLIPFORGE_CLAUDE_MODEL", secret: false, def: "claude-opus-5-5" },
  claude_effort: { env: "CLIPFORGE_CLAUDE_EFFORT", secret: false, def: "high" },
  seo_research: { env: "CLIPFORGE_SEO_RESEARCH", secret: false, def: "on" }, // on | off — live web trend research

  whisper_model: { env: "CLIPFORGE_WHISPER_MODEL", secret: false, def: "large-v3-turbo" },
  whisper_device: { env: "CLIPFORGE_WHISPER_DEVICE", secret: false, def: "cuda" }, // cuda | cpu
  transcribe_mode: { env: "CLIPFORGE_TRANSCRIBE_MODE", secret: false, def: "accurate" }, // accurate | fast | classic
  encoder: { env: "CLIPFORGE_VIDEO_ENCODER", secret: false, def: "h264_nvenc" }, // h264_nvenc | hevc_nvenc | libx264
  gpu_decode: { env: "CLIPFORGE_GPU_DECODE", secret: false, def: "1" },

  ytdlp_cookies_browser: { env: "CLIPFORGE_COOKIES_BROWSER", secret: false, def: "none" }, // none|firefox|chrome|edge|brave
  ytdlp_cookies_file: { env: "CLIPFORGE_COOKIES_FILE", secret: false, def: "" },

  public_base_url: { env: "CLIPFORGE_PUBLIC_BASE_URL", secret: false, def: "http://localhost:3000" },

  google_client_id: { env: "CLIPFORGE_GOOGLE_CLIENT_ID", secret: false, def: "" },
  google_client_secret: { env: "CLIPFORGE_GOOGLE_CLIENT_SECRET", secret: true, def: "" },
  tiktok_client_key: { env: "CLIPFORGE_TIKTOK_CLIENT_KEY", secret: false, def: "" },
  tiktok_client_secret: { env: "CLIPFORGE_TIKTOK_CLIENT_SECRET", secret: true, def: "" },
  meta_app_id: { env: "CLIPFORGE_META_APP_ID", secret: false, def: "" },
  meta_app_secret: { env: "CLIPFORGE_META_APP_SECRET", secret: true, def: "" },
  meta_graph_version: { env: "CLIPFORGE_META_GRAPH_VERSION", secret: false, def: "v24.0" },
} as const;

export type SettingKey = keyof typeof SETTING_DEFS;

export function getSetting(key: SettingKey): string {
  const row = get<{ value: string }>("SELECT value FROM settings WHERE key = ?", key);
  if (row && row.value !== "") return row.value;
  const def = SETTING_DEFS[key];
  return process.env[def.env] || def.def;
}

export function setSetting(key: SettingKey, value: string) {
  run(
    "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    value,
  );
}

/** Settings for the UI: secrets are masked, never sent to the browser. */
export function publicSettings() {
  const stored = new Map(
    all<{ key: string; value: string }>("SELECT key, value FROM settings").map((r) => [r.key, r.value]),
  );
  const out: Record<string, { value: string; secret: boolean; isSet: boolean; fromEnv: boolean }> = {};
  for (const [key, def] of Object.entries(SETTING_DEFS)) {
    const dbVal = stored.get(key) || "";
    const envVal = process.env[def.env] || "";
    const val = dbVal || envVal || def.def;
    out[key] = {
      value: def.secret ? (val ? "••••••••" + val.slice(-4) : "") : val,
      secret: def.secret,
      isSet: !!val,
      fromEnv: !dbVal && !!envVal,
    };
  }
  return out;
}

// One-off key/value storage (OAuth state etc.)
export function putTemp(key: string, value: unknown) {
  run(
    "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    "tmp:" + key,
    JSON.stringify(value),
  );
}
export function takeTemp<T>(key: string): T | null {
  const row = get<{ value: string }>("SELECT value FROM settings WHERE key = ?", "tmp:" + key);
  if (!row) return null;
  run("DELETE FROM settings WHERE key = ?", "tmp:" + key);
  return JSON.parse(row.value) as T;
}
