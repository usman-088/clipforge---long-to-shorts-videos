import fs from "node:fs";
import { patch } from "../db";
import { getSetting } from "../settings";
import type { AccountRow } from "../types";
import { jsonOrThrow, sleep, upsertAccount, type Logger, type UploadInput, type UploadResult } from "./common";

const API = "https://open.tiktokapis.com/v2";
const SCOPES = "user.info.basic,video.publish,video.upload";

export function tiktokAuthUrl(state: string, redirect: string) {
  const key = getSetting("tiktok_client_key");
  if (!key) throw new Error("Add your TikTok Client Key in Settings first.");
  const q = new URLSearchParams({
    client_key: key,
    scope: SCOPES,
    response_type: "code",
    redirect_uri: redirect,
    state,
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
}

interface TokenRes {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  open_id: string;
  scope: string;
  error?: string;
  error_description?: string;
}

async function token(body: Record<string, string>) {
  const res = await jsonOrThrow<TokenRes>(
    await fetch(`${API}/oauth/token/`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key: getSetting("tiktok_client_key"),
        client_secret: getSetting("tiktok_client_secret"),
        ...body,
      }),
    }),
    "TikTok token",
  );
  if (res.error) throw new Error(`TikTok: ${res.error_description || res.error}`);
  return res;
}

export async function tiktokCallback(code: string, redirect: string) {
  const tok = await token({ code, grant_type: "authorization_code", redirect_uri: redirect });
  const info = await jsonOrThrow<{ data: { user: { open_id: string; display_name: string; avatar_url?: string } } }>(
    await fetch(`${API}/user/info/?fields=open_id,display_name,avatar_url`, {
      headers: { Authorization: `Bearer ${tok.access_token}` },
    }),
    "TikTok user info",
  );
  const u = info.data.user;
  return [
    upsertAccount({
      platform: "tiktok",
      external_id: tok.open_id || u.open_id,
      display_name: u.display_name || "TikTok account",
      avatar_url: u.avatar_url,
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
  const tok = await token({ grant_type: "refresh_token", refresh_token: acc.refresh_token });
  patch("accounts", acc.id, {
    access_token: tok.access_token,
    refresh_token: tok.refresh_token,
    expires_at: new Date(Date.now() + tok.expires_in * 1000).toISOString(),
  });
  return tok.access_token;
}

async function api<T>(path: string, accessToken: string, body: unknown, what: string) {
  const res = await jsonOrThrow<{ data: T; error: { code: string; message: string } }>(
    await fetch(`${API}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify(body),
    }),
    what,
  );
  if (res.error && res.error.code !== "ok") throw new Error(`${what}: ${res.error.message || res.error.code}`);
  return res.data;
}

/**
 * TikTok Content Posting API — Direct Post with FILE_UPLOAD.
 * Note: until your TikTok app passes audit, posts are forced to private (SELF_ONLY).
 */
export async function tiktokUpload(acc: AccountRow, input: UploadInput, log: Logger): Promise<UploadResult> {
  const at = await freshToken(acc);
  const creator = await api<{ privacy_level_options: string[]; max_video_post_duration_sec: number }>(
    "/post/publish/creator_info/query/",
    at,
    {},
    "TikTok creator info",
  );
  const wanted = input.privacy === "private" ? "SELF_ONLY" : input.privacy === "unlisted" ? "FOLLOWER_OF_CREATOR" : "PUBLIC_TO_EVERYONE";
  const privacy = creator.privacy_level_options.includes(wanted)
    ? wanted
    : creator.privacy_level_options.includes("SELF_ONLY")
      ? "SELF_ONLY"
      : creator.privacy_level_options[0];
  if (privacy !== wanted) log(`TikTok allowed privacy: ${creator.privacy_level_options.join(", ")} → using ${privacy}`);

  const size = fs.statSync(input.file).size;
  const MAX_SINGLE = 64 * 1024 * 1024;
  const chunkSize = size <= MAX_SINGLE ? size : 10 * 1024 * 1024;
  const chunks = size <= MAX_SINGLE ? 1 : Math.floor(size / chunkSize);

  const init = await api<{ publish_id: string; upload_url: string }>(
    "/post/publish/video/init/",
    at,
    {
      post_info: {
        title: input.caption.slice(0, 2200),
        privacy_level: privacy,
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
      },
      source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: chunkSize, total_chunk_count: chunks },
    },
    "TikTok publish init",
  );

  const buf = fs.readFileSync(input.file);
  for (let i = 0; i < chunks; i++) {
    const start = i * chunkSize;
    const end = i === chunks - 1 ? size - 1 : start + chunkSize - 1;
    log(`Uploading chunk ${i + 1}/${chunks}`);
    const res = await fetch(init.upload_url, {
      method: "PUT",
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(end - start + 1),
        "Content-Range": `bytes ${start}-${end}/${size}`,
      },
      body: buf.subarray(start, end + 1),
    });
    if (!res.ok && res.status !== 206) throw new Error(`TikTok chunk upload failed (${res.status}): ${await res.text()}`);
  }

  for (let i = 0; i < 60; i++) {
    await sleep(5000);
    const st = await api<{ status: string; fail_reason?: string; publicaly_available_post_id?: string[] }>(
      "/post/publish/status/fetch/",
      at,
      { publish_id: init.publish_id },
      "TikTok status",
    );
    log(`TikTok status: ${st.status}`);
    if (st.status === "PUBLISH_COMPLETE") {
      const postId = st.publicaly_available_post_id?.[0];
      return { remoteId: postId || init.publish_id, remoteUrl: postId ? `https://www.tiktok.com/video/${postId}` : undefined };
    }
    if (st.status === "FAILED") throw new Error(`TikTok rejected the video: ${st.fail_reason}`);
  }
  return { remoteId: init.publish_id };
}
