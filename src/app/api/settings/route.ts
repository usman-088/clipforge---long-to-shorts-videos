import { bad, body, ok } from "@/lib/http";
import { publicSettings, SETTING_DEFS, setSetting, type SettingKey } from "@/lib/settings";

export async function GET() {
  return ok(publicSettings());
}

export async function PUT(req: Request) {
  const b = await body<Record<string, string>>(req);
  for (const [k, v] of Object.entries(b)) {
    if (!(k in SETTING_DEFS)) return bad(`Unknown setting ${k}`);
    if (typeof v !== "string") continue;
    // masked secrets coming back unchanged are ignored
    if (SETTING_DEFS[k as SettingKey].secret && v.startsWith("••••")) continue;
    setSetting(k as SettingKey, v.trim());
  }
  return ok(publicSettings());
}
