import { claudeJson } from "@/lib/ai/claude";
import { findClaudeCli } from "@/lib/ai/claudeCli";
import { ok } from "@/lib/http";
import { getSetting } from "@/lib/settings";

/** Tiny round-trip to check the configured Claude backend works. */
export async function POST() {
  const backend = getSetting("claude_backend") === "api" ? "api" : "subscription";
  const t0 = Date.now();
  try {
    const r = await claudeJson<{ reply: string }>({
      system: "You are a connectivity check. Reply with the word OK.",
      prompt: "Say OK.",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["reply"],
        properties: { reply: { type: "string" } },
      },
      maxTokens: 2000,
    });
    return ok({ ok: true, backend, reply: r.reply, ms: Date.now() - t0, cli: backend === "subscription" ? findClaudeCli() : null });
  } catch (e) {
    return ok({ ok: false, backend, error: (e as Error).message, cli: backend === "subscription" ? findClaudeCli() : null });
  }
}
