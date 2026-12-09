import { execFile } from "node:child_process";

export interface GpuInfo {
  available: boolean;
  name?: string;
  utilization?: number;
  memoryUsed?: number;
  memoryTotal?: number;
  temperature?: number;
  encoderUtil?: number;
  driver?: string;
}

let cache: { at: number; info: GpuInfo } | null = null;
// Laptop GPUs sleep when idle; a single slow/failed nvidia-smi call shouldn't flip the UI to "not found".
let lastGood: { at: number; info: GpuInfo } | null = null;

/** Laptop on battery? Windows then caps the CPU and CPU renders get ~3-4x slower (measured). */
let powerCache: { at: number; onBattery: boolean } | null = null;
export function powerStatus(): Promise<{ onBattery: boolean }> {
  if (powerCache && Date.now() - powerCache.at < 60_000) return Promise.resolve(powerCache);
  if (process.platform !== "win32") return Promise.resolve({ onBattery: false });
  return new Promise((resolve) => {
    execFile(
      "powershell",
      ["-NoProfile", "-Command", "(Get-CimInstance Win32_Battery | Select-Object -First 1).BatteryStatus"],
      { windowsHide: true, timeout: 8000 },
      (err, stdout) => {
        // BatteryStatus 1 = discharging; 2+ = on AC / charging; empty = desktop (no battery)
        powerCache = { at: Date.now(), onBattery: !err && stdout.trim() === "1" };
        resolve(powerCache);
      },
    );
  });
}

/** Can FFmpeg actually open the NVENC encoder? (driver/FFmpeg version mismatch is common) */
let nvencCache: { at: number; ok: boolean; error?: string } | null = null;
export function nvencStatus(): Promise<{ ok: boolean; error?: string }> {
  if (nvencCache && Date.now() - nvencCache.at < 10 * 60_000) return Promise.resolve(nvencCache);
  return new Promise((resolve) => {
    execFile(
      process.env.FFMPEG_BIN || "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=black:s=256x256:d=0.2", "-c:v", "h264_nvenc", "-f", "null", "-"],
      { windowsHide: true, timeout: 15000 },
      (err, _stdout, stderr) => {
        const lines = String(stderr).split(/\r?\n/).filter(Boolean);
        const hint = lines.find((l) => /minimum required|driver/i.test(l));
        nvencCache = {
          at: Date.now(),
          ok: !err,
          error: err ? (hint ?? lines[0] ?? err.message).replace(/^\[[^\]]+\]\s*/, "") : undefined,
        };
        resolve(nvencCache);
      },
    );
  });
}

export function gpuInfo(): Promise<GpuInfo> {
  if (cache && Date.now() - cache.at < 1500) return Promise.resolve(cache.info);
  return new Promise((resolve) => {
    execFile(
      "nvidia-smi",
      [
        "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu,utilization.encoder,driver_version",
        "--format=csv,noheader,nounits",
      ],
      { windowsHide: true, timeout: 8000 },
      (err, stdout) => {
        let info: GpuInfo = lastGood && Date.now() - lastGood.at < 60_000 ? lastGood.info : { available: false };
        if (!err && stdout.trim()) {
          const [name, util, used, total, temp, enc, driver] = stdout.trim().split("\n")[0].split(",").map((s) => s.trim());
          info = {
            available: true,
            name,
            utilization: Number(util),
            memoryUsed: Number(used),
            memoryTotal: Number(total),
            temperature: Number(temp),
            encoderUtil: Number(enc),
            driver,
          };
          lastGood = { at: Date.now(), info };
        }
        cache = { at: Date.now(), info };
        resolve(info);
      },
    );
  });
}
