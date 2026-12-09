import { BIN } from "../paths";
import { runProc } from "../proc";

export interface ProbeResult {
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  vcodec: string;
}

export async function probe(file: string): Promise<ProbeResult> {
  const { stdout } = await runProc(BIN.ffprobe, [
    "-v", "error",
    "-print_format", "json",
    "-show_format",
    "-show_streams",
    file,
  ]);
  const j = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: { codec_type: string; codec_name: string; width?: number; height?: number; duration?: string }[];
  };
  const v = j.streams?.find((s) => s.codec_type === "video");
  return {
    duration: Number(j.format?.duration ?? v?.duration ?? 0),
    width: v?.width ?? 0,
    height: v?.height ?? 0,
    hasAudio: !!j.streams?.some((s) => s.codec_type === "audio"),
    vcodec: v?.codec_name ?? "",
  };
}

/** Parse ffmpeg `-progress pipe:1` lines into seconds processed. */
export function progressSeconds(line: string): number | null {
  const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
  if (m) return Number(m[1]) / 1_000_000;
  return null;
}

export function fmtTime(s: number) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(sec).padStart(2, "0")}`;
}
