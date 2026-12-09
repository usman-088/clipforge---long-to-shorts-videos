import type { ChildProcess } from "node:child_process";
import Anthropic from "@anthropic-ai/sdk";
import { getSetting } from "../settings";
import { claudeCliJson } from "./claudeCli";

export function claudeClient() {
  const apiKey = getSetting("anthropic_api_key");
  // Pin the endpoint: an ANTHROPIC_BASE_URL inherited from some other tool's shell
  // must never redirect the user's key. Override only via CLIPFORGE_ANTHROPIC_BASE_URL.
  const baseURL = process.env.CLIPFORGE_ANTHROPIC_BASE_URL || "https://api.anthropic.com";
  if (!apiKey) {
    throw new Error("No Claude API key configured — open Settings, paste your Anthropic API key, click Save changes, then retry this job.");
  }
  return new Anthropic({ apiKey, baseURL });
}

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * Ask Claude for JSON that matches `schema` (structured outputs).
 * Streams to avoid HTTP timeouts on long transcripts, and opts into
 * server-side refusal fallbacks so a classifier decline is re-run automatically.
 */
export async function claudeJson<T>(opts: {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
  onText?: (chars: number) => void;
  onWait?: (seconds: number) => void;
  onSpawn?: (child: ChildProcess) => void;
  /** allow live web search (trends, hashtags, keywords) */
  webSearch?: boolean;
}): Promise<T> {
  const model = getSetting("claude_model");
  const effort = getSetting("claude_effort") as Effort;

  if (getSetting("claude_backend") !== "api") {
    return claudeCliJson<T>({
      system: opts.system,
      prompt: opts.prompt,
      schema: opts.schema,
      model,
      effort,
      webSearch: opts.webSearch,
      onProgress: opts.onWait,
      onSpawn: opts.onSpawn,
    });
  }

  const client = claudeClient();

  const stream = client.beta.messages.stream({
    model,
    max_tokens: opts.maxTokens ?? 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: {
      effort,
      format: { type: "json_schema", schema: opts.schema },
    },
    system: opts.system,
    messages: [{ role: "user", content: opts.prompt }],
    ...(opts.webSearch ? { tools: [{ type: "web_search_20260209" as const, name: "web_search" as const, max_uses: 8 }] } : {}),
  });

  let chars = 0;
  stream.on("text", (t) => {
    chars += t.length;
    opts.onText?.(chars);
  });

  let msg;
  try {
    msg = await stream.finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) {
      throw new Error("Claude API key is missing or invalid — add it in Settings.");
    }
    if (e instanceof Anthropic.RateLimitError) throw new Error("Claude rate limit hit — retry the job in a minute.");
    if (e instanceof Anthropic.APIError) throw new Error(`Claude API error ${e.status}: ${e.message}`);
    throw e;
  }

  if (msg.stop_reason === "refusal") {
    throw new Error(`Claude declined this request${msg.stop_details?.explanation ? `: ${msg.stop_details.explanation}` : ""}`);
  }
  if (msg.stop_reason === "max_tokens") throw new Error("Claude response was cut off (max_tokens). Try fewer clips.");

  // With web search the reply interleaves text and tool blocks; the JSON is the final text block.
  const texts = msg.content.filter((b) => b.type === "text").map((b) => (b.type === "text" ? b.text : ""));
  const text = (opts.webSearch ? (texts[texts.length - 1] ?? "") : texts.join("")).trim();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Claude returned invalid JSON: " + text.slice(0, 300));
  }
}
