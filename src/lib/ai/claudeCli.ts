import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { ensureDir, STORAGE_DIR } from "../paths";
import { getSetting } from "../settings";

/**
 * "Subscription" backend: runs Claude Code in headless mode (`claude -p`) so
 * ClipForge uses the Claude Pro/Max login on this PC instead of an API key.
 * Usage counts against your plan's limits. Personal, local use only.
 */

export function findClaudeCli(): string | null {
  const configured = getSetting("claude_cli_path");
  if (configured) return fs.existsSync(configured) ? configured : null;
  const home = os.homedir();
  const candidates =
    process.platform === "win32"
      ? [
          path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "npm", "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe"),
          path.join(home, ".local", "bin", "claude.exe"),
          path.join(home, ".claude", "local", "claude.exe"),
        ]
      : [path.join(home, ".local", "bin", "claude"), path.join(home, ".claude", "local", "claude"), "/usr/local/bin/claude", "/opt/homebrew/bin/claude"];
  return candidates.find((c) => fs.existsSync(c)) ?? null;
}

/** Environment for the child: drop CLAUDE_* / ANTHROPIC_* inherited from other tools (e.g. a parent Claude session). */
function cleanEnv() {
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(CLAUDE|ANTHROPIC)/.test(k)) continue;
    env[k] = v;
  }
  return env;
}

interface CliResult {
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  terminal_reason?: string;
  api_error_status?: number | null;
}

export async function claudeCliJson<T>(opts: {
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  model: string;
  effort: string;
  /** let Claude search/read the web (Claude Code's WebSearch/WebFetch tools) */
  webSearch?: boolean;
  onProgress?: (seconds: number) => void;
  onSpawn?: (child: ReturnType<typeof spawn>) => void;
}): Promise<T> {
  const exe = findClaudeCli();
  if (!exe) {
    throw new Error(
      "Claude Code CLI not found. Install it (npm i -g @anthropic-ai/claude-code) and run `claude` once to log in — or switch Settings → Claude to “API key”.",
    );
  }

  // Run in an empty folder so no project CLAUDE.md / settings leak into the prompt.
  const cwd = ensureDir(path.join(STORAGE_DIR, "claude-cli"));
  const args = [
    "-p",
    "--output-format", "json",
    ...(opts.webSearch
      ? ["--tools", "WebSearch,WebFetch", "--allowedTools", "WebSearch", "WebFetch"]
      : ["--tools", ""]),
    "--no-session-persistence",
    "--strict-mcp-config",
    "--model", opts.model,
    "--effort", opts.effort,
    "--system-prompt", opts.system,
    "--json-schema", JSON.stringify(opts.schema),
  ];

  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn(exe, args, { cwd, env: cleanEnv() as NodeJS.ProcessEnv, windowsHide: true });
    opts.onSpawn?.(child);
    let stdout = "";
    let stderr = "";
    const t0 = Date.now();
    const tick = setInterval(() => opts.onProgress?.((Date.now() - t0) / 1000), 2000);
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString()));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
    child.on("error", (e) => {
      clearInterval(tick);
      reject(new Error(`Could not start Claude Code: ${e.message}`));
    });
    child.on("close", (code) => {
      clearInterval(tick);
      if (stdout.trim()) resolve(stdout);
      else reject(new Error(`Claude Code exited with ${code}: ${stderr.trim().split("\n").slice(-3).join(" ") || "no output"}`));
    });
    child.stdin.end(opts.prompt, "utf8");
  });

  let res: CliResult;
  try {
    res = JSON.parse(out.trim().split("\n").filter(Boolean).pop() ?? "{}") as CliResult;
  } catch {
    throw new Error("Unexpected output from Claude Code: " + out.slice(0, 300));
  }

  if (res.is_error) {
    const msg = res.result || res.terminal_reason || "unknown error";
    if (/not logged in|\/login/i.test(msg)) {
      throw new Error(
        "Claude Code isn't logged in on this PC. Open a terminal, run `claude`, type /login and sign in with your Claude account, then retry this job.",
      );
    }
    if (/limit|usage/i.test(msg)) throw new Error(`Claude subscription limit reached: ${msg}. Retry later or switch to an API key in Settings.`);
    throw new Error(`Claude Code error: ${msg}`);
  }

  if (res.structured_output && typeof res.structured_output === "object") return res.structured_output as T;
  const text = (res.result ?? "").trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("Claude returned invalid JSON: " + text.slice(0, 300));
  }
}
