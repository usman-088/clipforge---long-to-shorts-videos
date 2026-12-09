import { get, newId, now, patch, run } from "../db";
import { getSetting } from "../settings";
import type { AccountRow, Platform } from "../types";

export interface AccountInput {
  platform: Platform;
  external_id: string;
  display_name: string;
  avatar_url?: string | null;
  access_token: string;
  refresh_token?: string | null;
  expires_in?: number | null; // seconds
  scopes?: string | null;
  meta?: Record<string, unknown>;
}

export function upsertAccount(a: AccountInput) {
  const existing = get<AccountRow>(
    "SELECT * FROM accounts WHERE platform = ? AND external_id = ?",
    a.platform,
    a.external_id,
  );
  const expires_at = a.expires_in ? new Date(Date.now() + a.expires_in * 1000).toISOString() : null;
  if (existing) {
    patch("accounts", existing.id, {
      display_name: a.display_name,
      avatar_url: a.avatar_url ?? null,
      access_token: a.access_token,
      refresh_token: a.refresh_token ?? existing.refresh_token,
      expires_at,
      scopes: a.scopes ?? existing.scopes,
      meta: JSON.stringify(a.meta ?? {}),
    });
    return existing.id;
  }
  const id = newId();
  run(
    `INSERT INTO accounts(id, platform, external_id, display_name, avatar_url, access_token, refresh_token, expires_at, scopes, meta, created_at)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    a.platform,
    a.external_id,
    a.display_name,
    a.avatar_url ?? null,
    a.access_token,
    a.refresh_token ?? null,
    expires_at,
    a.scopes ?? null,
    JSON.stringify(a.meta ?? {}),
    now(),
  );
  return id;
}

export function redirectUri(provider: string) {
  return `${getSetting("public_base_url").replace(/\/$/, "")}/api/connect/${provider}/callback`;
}

export async function jsonOrThrow<T>(res: Response, what: string): Promise<T> {
  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  if (!res.ok) {
    const msg =
      typeof body === "object" && body
        ? JSON.stringify((body as { error?: unknown }).error ?? body).slice(0, 500)
        : String(body).slice(0, 500);
    throw new Error(`${what} failed (${res.status}): ${msg}`);
  }
  return body as T;
}

export interface UploadInput {
  file: string;
  title: string;
  caption: string;
  privacy: string; // public | unlisted | private
  tags?: string[]; // YouTube keyword tags
}
export interface UploadResult {
  remoteId: string;
  remoteUrl?: string;
}
export type Logger = (line: string) => void;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
