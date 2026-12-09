import type { AccountRow, Platform } from "../types";
import type { Logger, UploadInput, UploadResult } from "./common";
import { facebookUpload, instagramUpload, metaAuthUrl, metaCallback } from "./meta";
import { tiktokAuthUrl, tiktokCallback, tiktokUpload } from "./tiktok";
import { youtubeAuthUrl, youtubeCallback, youtubeUpload } from "./youtube";

/** OAuth providers (Meta covers Facebook + Instagram in one login). */
export type Provider = "youtube" | "tiktok" | "meta";

export const PROVIDERS: Record<
  Provider,
  {
    authUrl: (state: string, redirect: string) => string;
    callback: (code: string, redirect: string) => Promise<string[]>;
  }
> = {
  youtube: { authUrl: youtubeAuthUrl, callback: youtubeCallback },
  tiktok: { authUrl: tiktokAuthUrl, callback: tiktokCallback },
  meta: { authUrl: metaAuthUrl, callback: metaCallback },
};

export function providerFor(p: string): Provider | null {
  if (p === "youtube" || p === "tiktok" || p === "meta") return p;
  if (p === "facebook" || p === "instagram") return "meta";
  return null;
}

export const UPLOADERS: Record<Platform, (acc: AccountRow, input: UploadInput, log: Logger) => Promise<UploadResult>> = {
  youtube: youtubeUpload,
  tiktok: tiktokUpload,
  facebook: facebookUpload,
  instagram: instagramUpload,
};
