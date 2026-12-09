import fs from "node:fs";
import path from "node:path";
import type { Segment } from "../types";

/**
 * Audio energy (loudness) per half second, straight from the 16 kHz mono WAV.
 * Gaming/stream highlights are often LOUD (screaming, hype, laughter) — the
 * transcript alone can't see that, so we mark energy spikes for Claude.
 * A 5.75 h stream scans in a couple of seconds (no ffmpeg needed).
 */
const WINDOW = 0.5; // seconds
const RATE = 16000;

export function loadEnergy(wavPath: string): number[] {
  const cache = path.join(path.dirname(wavPath), "energy.json");
  if (fs.existsSync(cache) && fs.statSync(cache).mtimeMs >= fs.statSync(wavPath).mtimeMs) {
    return JSON.parse(fs.readFileSync(cache, "utf8")) as number[];
  }
  const fd = fs.openSync(wavPath, "r");
  const out: number[] = [];
  try {
    // find the "data" chunk (skip RIFF header + any extra chunks)
    const head = Buffer.alloc(4096);
    fs.readSync(fd, head, 0, 4096, 0);
    let pos = 12;
    let dataStart = 44;
    while (pos < 4088) {
      const id = head.toString("ascii", pos, pos + 4);
      const size = head.readUInt32LE(pos + 4);
      if (id === "data") {
        dataStart = pos + 8;
        break;
      }
      pos += 8 + size;
    }
    const samplesPerWin = RATE * WINDOW;
    const buf = Buffer.alloc(samplesPerWin * 2 * 240); // 2 minutes per read
    let offset = dataStart;
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, offset);
      if (n <= 0) break;
      offset += n;
      const samples = Math.floor(n / 2);
      for (let w = 0; w < samples; w += samplesPerWin) {
        const end = Math.min(samples, w + samplesPerWin);
        let sum = 0;
        for (let i = w; i < end; i++) {
          const v = buf.readInt16LE(i * 2) / 32768;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / Math.max(1, end - w));
        out.push(Math.round(20 * Math.log10(rms + 1e-9) * 10) / 10);
      }
      if (n < buf.length) break;
    }
  } finally {
    fs.closeSync(fd);
  }
  fs.writeFileSync(cache, JSON.stringify(out));
  return out;
}

function percentile(sorted: number[], p: number) {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

/**
 * Per-segment marker: "⚡⚡" very loud peak (top 2%), "⚡" loud (top 8%), "" otherwise.
 * Relative to this video's own loudness, so quiet podcasts and loud streams both work.
 */
export function energyMarkers(segments: Segment[], energy: number[]): string[] {
  const audible = energy.filter((d) => d > -60).sort((a, b) => a - b);
  if (audible.length < 20) return segments.map(() => "");
  const median = percentile(audible, 0.5);
  const p92 = Math.max(percentile(audible, 0.92), median + 6);
  const p98 = Math.max(percentile(audible, 0.98), median + 10);
  return segments.map((s) => {
    const a = Math.floor(s.start / WINDOW);
    const b = Math.max(a + 1, Math.ceil(s.end / WINDOW));
    let peak = -120;
    for (let i = a; i < b && i < energy.length; i++) peak = Math.max(peak, energy[i]);
    return peak >= p98 ? "⚡⚡" : peak >= p92 ? "⚡" : "";
  });
}
