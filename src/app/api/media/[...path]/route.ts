import fs from "node:fs";
import path from "node:path";
import { STORAGE_DIR } from "@/lib/paths";

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".json": "application/json",
  ".ass": "text/plain; charset=utf-8",
};

/**
 * File → web stream that tolerates the browser aborting the request (video seeking):
 * stops reading on cancel instead of writing into a closed stream.
 */
function fileStream(abs: string, range?: { start: number; end: number }) {
  const node = fs.createReadStream(abs, range);
  let closed = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      node.on("data", (chunk) => {
        if (closed) return;
        try {
          controller.enqueue(new Uint8Array(chunk as Buffer));
          if ((controller.desiredSize ?? 1) <= 0) node.pause();
        } catch {
          closed = true;
          node.destroy();
        }
      });
      node.on("end", () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      });
      node.on("error", (e) => {
        if (closed) return;
        closed = true;
        try {
          controller.error(e);
        } catch {
          /* already closed */
        }
      });
    },
    pull() {
      node.resume();
    },
    cancel() {
      closed = true;
      node.destroy();
    },
  });
}

/** Serves files from ./storage with HTTP Range support (video seeking). */
export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path: parts } = await ctx.params;
  const abs = path.resolve(STORAGE_DIR, ...parts.map(decodeURIComponent));
  if (!abs.startsWith(STORAGE_DIR + path.sep) || !fs.existsSync(abs)) return new Response("Not found", { status: 404 });

  const stat = fs.statSync(abs);
  const type = TYPES[path.extname(abs).toLowerCase()] || "application/octet-stream";
  const url = new URL(req.url);
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  };
  if (url.searchParams.has("download")) headers["Content-Disposition"] = `attachment; filename="${path.basename(abs)}"`;

  const range = req.headers.get("range");
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    const start = m?.[1] ? Number(m[1]) : 0;
    const end = m?.[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1;
    if (start >= stat.size || start > end) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${stat.size}` } });
    }
    const stream = fileStream(abs, { start, end });
    return new Response(stream, {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": String(end - start + 1) },
    });
  }
  const stream = fileStream(abs);
  return new Response(stream, { headers: { ...headers, "Content-Length": String(stat.size) } });
}
