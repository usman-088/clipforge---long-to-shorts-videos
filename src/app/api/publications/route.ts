import { all } from "@/lib/db";
import { ok } from "@/lib/http";
import { publicationDto } from "@/lib/serialize";
import type { PublicationRow } from "@/lib/types";

export async function GET() {
  const rows = all<PublicationRow & { platform: string; account_name: string; clip_title: string; clip_thumb: string | null }>(
    `SELECT pu.*, a.platform, a.display_name account_name, c.title clip_title, c.thumb_path clip_thumb
     FROM publications pu
     JOIN accounts a ON a.id = pu.account_id
     JOIN clips c ON c.id = pu.clip_id
     ORDER BY pu.scheduled_at DESC LIMIT 300`,
  );
  return ok(rows.map(publicationDto));
}
