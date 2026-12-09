import fs from "node:fs";
import { getSetting } from "../settings";
import type { AccountRow } from "../types";
import { jsonOrThrow, sleep, upsertAccount, type Logger, type UploadInput, type UploadResult } from "./common";

/** One Meta app covers both Facebook Pages and Instagram professional accounts. */
const SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "publish_video",
  "business_management",
  "instagram_basic",
  "instagram_content_publish",
];

const ver = () => getSetting("meta_graph_version");
const graph = (p: string) => `https://graph.facebook.com/${ver()}${p}`;

export function metaAuthUrl(state: string, redirect: string) {
  const appId = getSetting("meta_app_id");
  if (!appId) throw new Error("Add your Meta App ID in Settings first.");
  const q = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirect,
    state,
    response_type: "code",
    scope: SCOPES.join(","),
  });
  return `https://www.facebook.com/${ver()}/dialog/oauth?${q}`;
}

export async function metaCallback(code: string, redirect: string) {
  const appId = getSetting("meta_app_id");
  const secret = getSetting("meta_app_secret");
  const short = await jsonOrThrow<{ access_token: string }>(
    await fetch(
      graph(`/oauth/access_token?${new URLSearchParams({ client_id: appId, client_secret: secret, redirect_uri: redirect, code })}`),
    ),
    "Meta token exchange",
  );
  // Long-lived user token → page tokens that don't expire.
  const long = await jsonOrThrow<{ access_token: string }>(
    await fetch(
      graph(
        `/oauth/access_token?${new URLSearchParams({
          grant_type: "fb_exchange_token",
          client_id: appId,
          client_secret: secret,
          fb_exchange_token: short.access_token,
        })}`,
      ),
    ),
    "Meta long-lived token",
  );
  const pages = await jsonOrThrow<{
    data: {
      id: string;
      name: string;
      access_token: string;
      picture?: { data?: { url?: string } };
      instagram_business_account?: { id: string; username?: string; profile_picture_url?: string };
    }[];
  }>(
    await fetch(
      graph(
        `/me/accounts?fields=id,name,access_token,picture,instagram_business_account{id,username,profile_picture_url}&limit=100&access_token=${encodeURIComponent(long.access_token)}`,
      ),
    ),
    "Meta pages lookup",
  );
  if (!pages.data.length) throw new Error("No Facebook Pages found. Instagram publishing needs a Page linked to a professional IG account.");

  const ids: string[] = [];
  for (const pg of pages.data) {
    ids.push(
      upsertAccount({
        platform: "facebook",
        external_id: pg.id,
        display_name: pg.name,
        avatar_url: pg.picture?.data?.url,
        access_token: pg.access_token,
        scopes: SCOPES.join(","),
      }),
    );
    const ig = pg.instagram_business_account;
    if (ig) {
      ids.push(
        upsertAccount({
          platform: "instagram",
          external_id: ig.id,
          display_name: ig.username ? `@${ig.username}` : `${pg.name} (Instagram)`,
          avatar_url: ig.profile_picture_url,
          access_token: pg.access_token,
          scopes: SCOPES.join(","),
          meta: { pageId: pg.id },
        }),
      );
    }
  }
  return ids;
}

async function rupload(url: string, token: string, file: string) {
  const size = fs.statSync(file).size;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${token}`,
      offset: "0",
      file_size: String(size),
      "Content-Type": "application/octet-stream",
    },
    body: fs.readFileSync(file),
  });
  return jsonOrThrow<{ success?: boolean }>(res, "Meta video upload");
}

/** Facebook Page Reels: start → binary upload → finish/publish. */
export async function facebookUpload(acc: AccountRow, input: UploadInput, log: Logger): Promise<UploadResult> {
  const pageId = acc.external_id;
  const token = acc.access_token;
  const start = await jsonOrThrow<{ video_id: string; upload_url: string }>(
    await fetch(graph(`/${pageId}/video_reels`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ upload_phase: "start", access_token: token }),
    }),
    "Facebook Reel start",
  );
  log(`Uploading Reel to Facebook Page (video ${start.video_id})`);
  await rupload(start.upload_url, token, input.file);
  await jsonOrThrow(
    await fetch(graph(`/${pageId}/video_reels`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        upload_phase: "finish",
        video_id: start.video_id,
        video_state: input.privacy === "private" ? "DRAFT" : "PUBLISHED",
        description: input.caption.slice(0, 2200),
        title: input.title.slice(0, 250),
        access_token: token,
      }),
    }),
    "Facebook Reel publish",
  );
  return { remoteId: start.video_id, remoteUrl: `https://www.facebook.com/reel/${start.video_id}` };
}

/** Instagram Reels via resumable upload (no public URL needed — works from localhost). */
export async function instagramUpload(acc: AccountRow, input: UploadInput, log: Logger): Promise<UploadResult> {
  const igId = acc.external_id;
  const token = acc.access_token;
  const container = await jsonOrThrow<{ id: string; uri: string }>(
    await fetch(graph(`/${igId}/media`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        media_type: "REELS",
        upload_type: "resumable",
        caption: input.caption.slice(0, 2200),
        share_to_feed: true,
        access_token: token,
      }),
    }),
    "Instagram container",
  );
  log(`Uploading Reel to Instagram (container ${container.id})`);
  await rupload(container.uri || `https://rupload.facebook.com/ig-api-upload/${ver()}/${container.id}`, token, input.file);

  for (let i = 0; i < 60; i++) {
    await sleep(5000);
    const st = await jsonOrThrow<{ status_code: string; status?: string }>(
      await fetch(graph(`/${container.id}?fields=status_code,status&access_token=${encodeURIComponent(token)}`)),
      "Instagram status",
    );
    log(`Instagram processing: ${st.status_code}`);
    if (st.status_code === "FINISHED") break;
    if (st.status_code === "ERROR" || st.status_code === "EXPIRED") throw new Error(`Instagram processing failed: ${st.status}`);
  }

  const pub = await jsonOrThrow<{ id: string }>(
    await fetch(graph(`/${igId}/media_publish`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creation_id: container.id, access_token: token }),
    }),
    "Instagram publish",
  );
  const link = await fetch(graph(`/${pub.id}?fields=permalink&access_token=${encodeURIComponent(token)}`))
    .then((r) => r.json() as Promise<{ permalink?: string }>)
    .catch(() => ({}) as { permalink?: string });
  return { remoteId: pub.id, remoteUrl: link.permalink };
}
