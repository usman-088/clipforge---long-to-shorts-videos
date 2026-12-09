import { all } from "@/lib/db";
import { ok } from "@/lib/http";
import { clipDto } from "@/lib/serialize";
import type { ClipRow } from "@/lib/types";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const status = u.searchParams.get("status");
  const rows = all<ClipRow & { project_title: string }>(
    `SELECT c.*, p.title project_title FROM clips c JOIN projects p ON p.id = c.project_id
     ${status ? "WHERE c.status = ?" : ""} ORDER BY c.created_at DESC LIMIT 300`,
    ...(status ? [status] : []),
  );
  return ok(rows.map((r) => ({ ...clipDto(r), projectTitle: r.project_title })));
}
