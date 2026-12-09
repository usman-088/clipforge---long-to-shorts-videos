import { spawn } from "node:child_process";
import { BIN } from "../paths";
import { ytdlpCommonArgs } from "../ytdlp";
import { killTree } from "../proc";

export interface UrlInfo {
  title: string;
  duration: number | null;
  isLive: boolean;
  extractor: string;
}

// Pages that are never videos — usually a leftover clipboard link.
const NOT_VIDEO_HOSTS = [
  /(^|\.)claude\.ai$/,
  /(^|\.)anthropic\.com$/,
  /^accounts\.google\.com$/,
  /^login\./,
  /(^|\.)localhost$/,
  /^127\.0\.0\.1$/,
];

/** Turn yt-dlp's error text into something a creator can act on. */
export function friendlyDownloadError(raw: string): string {
  const msg = raw.replace(/^[\s\S]*?ERROR:\s*/, "").trim();
  if (/confirm you.?re not a bot/i.test(msg))
    return "YouTube is asking this network to “confirm you're not a bot”. Fix: Settings → Downloads → add your YouTube cookies (cookies.txt file), then try again. Or download the video yourself and use Upload.";
  if (/could not (find|copy|decrypt).*cookie|failed to decrypt|cookie database/i.test(msg))
    return "Couldn't read cookies from that browser (Chrome/Edge lock and encrypt them). Use the cookies.txt file option in Settings → Downloads instead.";
  if (/cloudflare|anti-bot|HTTP Error 403/i.test(msg))
    return "This site blocked the download (HTTP 403 / anti-bot check). Make sure the link opens a public video page — not a login or home page. For sites that need it, sign-in isn't supported; download the file and use Upload instead.";
  if (/Unsupported URL/i.test(msg)) return "No video was found at this link. Paste the link of the video page itself (e.g. youtube.com/watch?v=…).";
  if (/not currently live|is offline|not live/i.test(msg)) return "That channel isn't live right now. Start the Live Clipper when the stream is on.";
  if (/only works when logged.?in|use --cookies|--username/i.test(msg) && !/not a bot/i.test(msg))
    return "This site only allows downloads when you're signed in. Add a cookies.txt for that site in Settings → Downloads, or download the video yourself and use Upload.";
  if (/private video|members[- ]only|login required|requires authentication|age[- ]restricted|confirm your age/i.test(msg))
    return "This video is private, members-only or age-restricted, so it can't be downloaded without signing in. Download it yourself and use Upload instead.";
  if (/HTTP Error 404|not found|unavailable|removed/i.test(msg)) return "This video is unavailable — it may have been deleted or the link is wrong.";
  if (/timed? ?out|getaddrinfo|network|connection/i.test(msg)) return "Network problem while reaching the site. Check your internet connection and try again.";
  return msg.split("\n")[0].slice(0, 300);
}

/** Ask yt-dlp (without downloading) whether a link really points to a video. */
export function probeUrl(url: string, timeoutMs = 45_000): Promise<UrlInfo> {
  let host = "";
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) throw new Error();
    host = u.hostname.toLowerCase();
  } catch {
    return Promise.reject(new Error("That doesn't look like a valid link. Paste a full URL starting with https://"));
  }
  if (NOT_VIDEO_HOSTS.some((r) => r.test(host)) || /\/(login|signin|sign-in|oauth|authorize)\b/i.test(url)) {
    return Promise.reject(
      new Error(`This is a sign-in page (${host}), not a video. Copy the link of the video you want to clip and paste that instead.`),
    );
  }

  return new Promise((resolve, reject) => {
    const child = spawn(
      BIN.ytdlp,
      [
        "--no-playlist",
        "--skip-download",
        ...ytdlpCommonArgs(),
        "--no-warnings",
        "--print", "%(title)s\t%(duration)s\t%(is_live)s\t%(extractor_key)s",
        url,
      ],
      { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } },
    );
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      killTree(child);
      reject(new Error("The site took too long to respond. Check the link and try again."));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not run yt-dlp: ${e.message}. Run npm run setup.`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const line = out.trim().split(/\r?\n/)[0];
      if (code !== 0 || !line) return reject(new Error(friendlyDownloadError(err || "No video was found at this link.")));
      const [title, duration, isLive, extractor] = line.split("\t");
      resolve({
        title: title && title !== "NA" ? title : "",
        duration: duration && duration !== "NA" ? Number(duration) : null,
        isLive: isLive === "True",
        extractor: extractor || "",
      });
    });
  });
}
