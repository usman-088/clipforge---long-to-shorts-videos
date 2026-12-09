# ClipForge — AI Shorts Studio (local)

Turn long videos and live streams into vertical shorts and publish them to **TikTok, YouTube Shorts, Instagram Reels and Facebook Reels**. Everything runs on your PC: transcription and rendering use your NVIDIA GPU, and Claude picks the clips.

```
Upload / link / live stream
   → ingest     yt-dlp download, convert to MP4, extract 16 kHz audio
   → transcribe faster-whisper large-v3-turbo on CUDA, word timestamps
   → analyze    Claude reads the transcript and returns scored clips, hooks, captions and hashtags
   → render     FFmpeg + NVENC, 9:16 crop or blurred fit, animated word-by-word captions
   → publish    TikTok Content Posting API / YouTube Data API / IG + FB Reels (now or scheduled)
```

## Requirements (already present on this machine)

- Node 22+, Python 3.11+, FFmpeg with NVENC (`ffmpeg -encoders | findstr nvenc`)
- NVIDIA GPU + driver (tested on an RTX 4050 Laptop, 6 GB)

## Run

```powershell
cd D:\Projects\clipforge
npm install          # first time only
npm run setup        # first time only: creates .venv with yt-dlp + faster-whisper + CUDA libraries
npm run dev          # starts the dashboard (http://localhost:3000) and the worker
```

**Claude:** by default ClipForge uses your **Claude Pro/Max subscription** through Claude Code's headless mode, so no API key is needed. One-time setup: open a terminal, run `claude`, type `/login` and sign in. Then click **Settings → Test connection**. Clip analysis counts toward your plan's usage limits. To use pay-per-use API billing instead, switch *Connect Claude with* to "API key" in Settings.

The first transcription downloads the Whisper model, about 1.6 GB.

## Pro editing (how viral clip channels cut shorts)

- **Auto layout:** finds faces in each clip (OpenCV YuNet). It picks facecam over gameplay, two facecams side by side over gameplay for collabs, or a full crop that follows a talking head. Face panels track the streamer as they move.
- **Jump cuts:** removes quiet pauses between words. Loud moments such as screams or explosions are never cut.
- **Punch-in zooms** on the loudest reactions.
- **Caption styles:** Viral (bold, word pop, money in green, hype words in red), Clean, or Neon. Hook title pops in.
- **Polish:** progress bar, accent divider, audio normalised to -14 LUFS (the TikTok/YouTube target).
- **Re-render all** (on the video page) upgrades existing shorts to the current edit.

## Getting views: trend research + SEO

- **Picking clips for retention:** Claude scores each clip on hook strength (first 1.5 s), retention, payoff and shareability. ⚡ loudness markers point it at hype and reaction moments the transcript can't show.
- **Live trend research:** for every video, Claude searches the web for what's trending in the niche this week, which hashtags are active (labelled broad / mid / niche), title formats that are working, and tags to avoid (spam, stale or misleading). It lists its sources.
- **Real search demand:** YouTube's own search suggestions show the phrases people actually type, and titles start with them.
- **Separate text for each platform:** YouTube gets a search-phrase title, description and keyword tags. TikTok gets a keyword caption plus 3–5 mixed-size hashtags. Instagram gets max 5 hashtags and a call to action. Facebook gets a conversational caption. Publishing uses each platform's own text automatically.
- **Refresh SEO** (on the video page): re-research and rewrite the text for existing clips without re-cutting them.

## Performance (long videos)

- **Audio first:** for links, only the audio (about 1/15 of the size) is downloaded before work starts. Transcription and Claude run while the full video downloads in the background.
- **Exact sections:** if a clip is ready before the full video is, only that clip's time range is fetched (frame-accurate). If the full video is nearly finished, the renderer waits for it instead.
- **Throttle bypass:** when YouTube slows a stream, yt-dlp re-requests a fresh URL (`--throttled-rate`). In testing this cut a 33 MB audio download from 409 s to 11 s.
- **Original audio:** the original audio track is always used, never an AI-dubbed one.
- **Batched GPU transcription:** about 2× faster in Accurate mode, about 3.5× in Fast (Settings → Transcription speed).
- **Parallel Claude parts:** videos over 45 minutes are analysed in 30-minute parts, 3 at a time, and the best clips are merged.
- **Separate worker lanes:** transcription, rendering (2 at a time), background downloads and Claude all overlap.

Measured on an RTX 4050 laptop: 38-minute video, first short in 3.2 min (was about 6.5); 2-hour lecture, done in 7.3 min.
For best speed, keep the laptop plugged in (battery mode slows CPU rendering 3–4×) and update the NVIDIA driver to 610+ for NVENC.

## Connecting social accounts

Each platform requires your own developer app. The **Accounts** page lists the exact steps and the redirect URI to copy.

| Platform | Where | Notes |
|---|---|---|
| YouTube | Google Cloud Console → OAuth client (Web) + YouTube Data API v3 | `http://localhost:3000/...` redirect works. Videos from unverified apps stay private until Google audits the app. |
| TikTok | developers.tiktok.com → Login Kit + Content Posting API (Direct Post) | Needs an **https** redirect: run `cloudflared tunnel --url http://localhost:3000` and set *Public base URL* to that URL. Until TikTok audits the app, posts are private (SELF_ONLY). |
| Instagram + Facebook | developers.facebook.com → Business app | One login connects every Page plus its linked Instagram professional account. Uses resumable upload, so no public video URL is needed. |

Tokens are stored only in `clipforge-storage/clipforge.db` on this PC.

## Project layout

```
src/app/            dashboard pages + API routes (Next.js 16 App Router)
src/lib/pipeline/   ingest, transcribe, analyze (Claude), render (NVENC), captions (ASS), publish
src/lib/platforms/  YouTube, TikTok, Meta (IG + FB) OAuth and uploaders
worker/             job queue runner + live-stream recorder
scripts/transcribe.py   faster-whisper GPU transcription
../clipforge-storage/  database, source videos, rendered clips (kept outside the code folder so the dev server never reloads on data changes; override with STORAGE_DIR)
```

Only clip and publish content you own or have the rights to.
