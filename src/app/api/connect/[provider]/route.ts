import { randomBytes } from "node:crypto";
import { PROVIDERS, providerFor } from "@/lib/platforms";
import { redirectUri } from "@/lib/platforms/common";
import { putTemp } from "@/lib/settings";

/** Start OAuth: redirect the browser to the platform's consent screen. */
export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider: raw } = await ctx.params;
  const provider = providerFor(raw);
  const back = new URL("/accounts", req.url);
  if (!provider) {
    back.searchParams.set("error", "Unknown platform");
    return Response.redirect(back);
  }
  try {
    const state = randomBytes(16).toString("hex");
    putTemp("oauth:" + state, { provider, at: Date.now() });
    return Response.redirect(PROVIDERS[provider].authUrl(state, redirectUri(provider)));
  } catch (e) {
    back.searchParams.set("error", (e as Error).message);
    return Response.redirect(back);
  }
}
