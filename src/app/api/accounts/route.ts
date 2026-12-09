import { all } from "@/lib/db";
import { ok } from "@/lib/http";
import { redirectUri } from "@/lib/platforms/common";
import { accountDto } from "@/lib/serialize";
import { getSetting } from "@/lib/settings";
import type { AccountRow } from "@/lib/types";

export async function GET() {
  return ok({
    accounts: all<AccountRow>("SELECT * FROM accounts ORDER BY platform, display_name").map(accountDto),
    configured: {
      youtube: !!(getSetting("google_client_id") && getSetting("google_client_secret")),
      tiktok: !!(getSetting("tiktok_client_key") && getSetting("tiktok_client_secret")),
      meta: !!(getSetting("meta_app_id") && getSetting("meta_app_secret")),
    },
    redirectUris: {
      youtube: redirectUri("youtube"),
      tiktok: redirectUri("tiktok"),
      meta: redirectUri("meta"),
    },
  });
}
