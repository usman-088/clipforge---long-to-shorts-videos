import { PROVIDERS, providerFor } from "@/lib/platforms";
import { redirectUri } from "@/lib/platforms/common";
import { getSetting, takeTemp } from "@/lib/settings";

/** OAuth redirect target: exchange the code, store tokens, return to /accounts. */
export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider: raw } = await ctx.params;
  const provider = providerFor(raw);
  const url = new URL(req.url);
  const back = new URL("/accounts", getSetting("public_base_url").startsWith("http://localhost") ? req.url : getSetting("public_base_url"));

  const fail = (msg: string) => {
    back.searchParams.set("error", msg);
    return Response.redirect(back);
  };
  if (!provider) return fail("Unknown platform");
  const err = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (err) return fail(err);

  const state = url.searchParams.get("state") || "";
  const saved = takeTemp<{ provider: string; at: number }>("oauth:" + state);
  if (!saved || saved.provider !== provider || Date.now() - saved.at > 15 * 60_000) {
    return fail("Login session expired or invalid — please try connecting again.");
  }
  const code = url.searchParams.get("code");
  if (!code) return fail("No authorization code returned");

  try {
    const ids = await PROVIDERS[provider].callback(code, redirectUri(provider));
    back.searchParams.set("connected", String(ids.length));
    return Response.redirect(back);
  } catch (e) {
    return fail((e as Error).message);
  }
}
