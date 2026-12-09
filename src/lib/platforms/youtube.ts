import fs from "node:fs";
import { patch } from "../db";
import { getSetting } from "../settings";
import type { AccountRow } from "../types";
import { jsonOrThrow, upsertAccount, type Logger, type UploadInput, type UploadResult } from "./common";

const SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
];

export function youtubeAuthUrl(state: string, redirect: string) {
  const clientId = getSetting("google_client_id");
  if (!clientId) throw new Error("Add your Google OAuth Client ID in Settings first.");
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

interface TokenRes {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
}

export async function youtubeCallback(code: string, redirect: string) {
  const tok = await jsonOrThrow<TokenRes>(
    await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: getSetting("google_client_id"),
        client_secret: getSetting("google_client_secret"),
        redirect_uri: redirect,
        grant_type: "authorization_code",
      }),
    }),
    "Google token exchange",
  );
  const ch = await jsonOrThrow<{
    items?: { id: string; snippet: { title: string; thumbnails?: { default?: { url: string } } } }[];
  }>(
    await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    }),
    "YouTube channel lookup",
  );
  const channel = ch.items?.[0];
  if (!channel) throw new Error("This Google account has no YouTube channel.");
  return [
    upsertAccount({
      platform: "youtube",
      external_id: channel.id,
      display_name: channel.snippet.title,
      avatar_url: channel.snippet.thumbnails?.default?.url,
      access_token: tok.access_token,
      refresh_token: tok.refresh_token,
      expires_in: tok.expires_in,
      scopes: tok.scope,
    }),
  ];
}

async function freshToken(acc: AccountRow) {
  if (acc.expires_at && new Date(acc.expires_at).getTime() - Date.now() > 120_000) return acc.access_token;
  if (!acc.refresh_token) return acc.access_token;
  const tok = await jsonOrThrow<TokenRes>(
    await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: getSetting("google_client_id"),
        client_secret: getSetting("google_client_secret"),
        refresh_token: acc.refresh_token,
        grant_type: "refresh_token",
      }),
    }),
    "Google token refresh",
  );
  patch("accounts", acc.id, {
    access_token: tok.access_token,
    expires_at: new Date(Date.now() + tok.expires_in * 1000).toISOString(),
  });
  return tok.access_token;
}

/** Resumable upload to YouTube; vertical ≤3 min videos are classified as Shorts. */
export async function youtubeUpload(acc: AccountRow, input: UploadInput, log: Logger): Promise<UploadResult> {
  const token = await freshToken(acc);
  const size = fs.statSync(input.file).size;
  // Keep the SEO title clean (#Shorts lives in the description); YouTube caps titles at 100 chars.
  const title = input.title.slice(0, 100);
  // Keyword tags from the SEO step + caption hashtags; YouTube allows ~500 chars of tags in total.
  const tags: string[] = [];
  let len = 0;
  for (const t of [...(input.tags ?? []), ...Array.from(input.caption.matchAll(/#(\w+)/g)).map((m) => m[1])]) {
    if (tags.includes(t) || len + t.length + 2 > 480) continue;
    tags.push(t);
    len += t.length + 2;
  }

  log("Starting YouTube resumable upload");
  const init = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(size),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: { title, description: input.caption.slice(0, 4900), tags, categoryId: "22" },
        status: {
          privacyStatus: ["public", "unlisted", "private"].includes(input.privacy) ? input.privacy : "public",
          selfDeclaredMadeForKids: false,
        },
      }),
    },
  );
  if (!init.ok) await jsonOrThrow(init, "YouTube upload init");
  const location = init.headers.get("location");
  if (!location) throw new Error("YouTube did not return an upload URL");

  log(`Uploading ${(size / 1e6).toFixed(1)} MB`);
  const up = await fetch(location, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(size) },
    body: fs.readFileSync(input.file),
  });
  const video = await jsonOrThrow<{ id: string }>(up, "YouTube upload");
  return { remoteId: video.id, remoteUrl: `https://youtube.com/shorts/${video.id}` };
}
