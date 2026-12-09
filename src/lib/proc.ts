import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";

export interface RunOpts extends SpawnOptions {
  onStdout?: (line: string) => void;
  onStderr?: (line: string) => void;
  /** Register the child so it can be killed on cancel. */
  onSpawn?: (child: ChildProcess) => void;
}

/** Spawn a process, stream lines to callbacks, resolve on exit 0. */
export function runProc(cmd: string, args: string[], opts: RunOpts = {}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const { onStdout, onStderr, onSpawn, ...spawnOpts } = opts;
    const child = spawn(cmd, args, { windowsHide: true, ...spawnOpts });
    onSpawn?.(child);
    let stdout = "";
    let stderr = "";
    const lineSplitter = (cb?: (l: string) => void) => {
      let buf = "";
      return (chunk: Buffer) => {
        buf += chunk.toString();
        const lines = buf.split(/\r?\n|\r/);
        buf = lines.pop() ?? "";
        for (const l of lines) if (l.trim()) cb?.(l);
      };
    };
    const so = lineSplitter(onStdout);
    const se = lineSplitter(onStderr);
    child.stdout?.on("data", (c: Buffer) => {
      stdout += c.toString();
      if (stdout.length > 2_000_000) stdout = stdout.slice(-1_000_000);
      so(c);
    });
    child.stderr?.on("data", (c: Buffer) => {
      stderr += c.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
      se(c);
    });
    child.on("error", (e) => reject(new Error(`${cmd}: ${e.message}`)));
    child.on("close", (code, signal) => {
      if (code === 0) resolve({ stdout, stderr });
      else {
        // Prefer the lines that actually explain the failure over trailing stats noise.
        const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const useful = lines.filter((l) => /error|not support|required|invalid|failed|no such|denied|unable|exception/i.test(l));
        const detail = (useful.length ? useful.slice(0, 4) : lines.slice(-6)).join("\n");
        reject(new Error(`${cmd.split(/[\\/]/).pop()} exited with ${signal ?? code}: ${detail}`));
      }
    });
  });
}

export function killTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  } else {
    child.kill("SIGTERM");
  }
}
