"use client";

import { Bot, Cpu, Download, Globe, KeyRound, Save, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { api } from "@/lib/client";

type S = Record<string, { value: string; secret: boolean; isSet: boolean; fromEnv: boolean }>;

export default function SettingsPage() {
  const [s, setS] = useState<S | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    api<S>("/api/settings").then((r) => {
      setS(r);
      setForm(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.value])));
    });
  }, []);

  const dirty = !!s && Object.entries(form).some(([k, v]) => v !== s[k]?.value);
  const [cookies, setCookies] = useState<{ hasFile: boolean; updatedAt?: string | null } | null>(null);
  const [cookieMsg, setCookieMsg] = useState<string | null>(null);
  useEffect(() => {
    api<{ hasFile: boolean; updatedAt: string | null }>("/api/settings/cookies").then(setCookies).catch(() => null);
  }, []);
  async function uploadCookies(file: File) {
    setCookieMsg(null);
    const res = await fetch("/api/settings/cookies", { method: "POST", body: await file.text() });
    const j = await res.json();
    if (!res.ok) setCookieMsg(j.error);
    else setCookies({ hasFile: true, updatedAt: new Date().toISOString() });
  }
  async function removeCookies() {
    await api("/api/settings/cookies", "DELETE");
    setCookies({ hasFile: false });
  }
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; backend: string; reply?: string; ms?: number; error?: string } | null>(null);

  async function testClaude() {
    setTesting(true);
    setTest(null);
    try {
      setTest(await api("/api/claude/test", "POST"));
    } catch (e) {
      setTest({ ok: false, backend: "", error: (e as Error).message });
    } finally {
      setTesting(false);
    }
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!s) return <p className="text-muted">Loading…</p>;

  const f = (key: string) => ({
    value: form[key] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [key]: e.target.value }),
    onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) => {
      if (s[key]?.secret && form[key]?.startsWith("••••")) {
        setForm({ ...form, [key]: "" });
        if (e.currentTarget instanceof HTMLInputElement) e.currentTarget.type = "password";
      }
    },
  });
  const hint = (key: string) => (s[key]?.fromEnv ? "Loaded from .env.local" : s[key]?.secret && s[key]?.isSet ? "Saved — focus to replace" : undefined);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const changed = Object.fromEntries(Object.entries(form).filter(([k, v]) => v !== s![k]?.value));
      const r = await api<S>("/api/settings", "PUT", changed);
      setS(r);
      setForm(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.value])));
      setMsg({ kind: "success", text: "Settings saved." });
    } catch (e) {
      setMsg({ kind: "error", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Settings"
        subtitle="Everything is stored locally in storage/clipforge.db on this computer."
        actions={
          <Button variant="primary" loading={busy} onClick={save} icon={<Save className="size-4" />}>
            Save changes
          </Button>
        }
      />
      {msg && !dirty && (
        <div className="mb-5">
          <Alert kind={msg.kind}>{msg.text}</Alert>
        </div>
      )}
      {dirty && (
        <div className="sticky top-3 z-20 mb-5 flex items-center justify-between gap-3 rounded-xl border border-warn/30 bg-[#2a2111] px-4 py-3 text-sm text-amber-200 shadow-lg">
          <span>You have unsaved changes.</span>
          <Button variant="primary" size="sm" loading={busy} onClick={save} icon={<Save className="size-3.5" />}>
            Save changes
          </Button>
        </div>
      )}

      <div className="space-y-5">
        <Card title={<span className="flex items-center gap-2"><Bot className="size-4 text-violet-300" /> Claude (AI clip selection)</span>}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Connect Claude with" className="sm:col-span-3">
              <Select {...f("claude_backend")}>
                <option value="subscription">My Claude subscription (Pro / Max) via Claude Code — no API key</option>
                <option value="api">Anthropic API key (pay per use)</option>
              </Select>
            </Field>
            {form.claude_backend === "api" ? (
              <Field label="Anthropic API key" hint={hint("anthropic_api_key") ?? "console.anthropic.com → API keys"} className="sm:col-span-3">
                <Input {...f("anthropic_api_key")} placeholder="sk-ant-…" autoComplete="off" />
              </Field>
            ) : (
              <div className="rounded-lg bg-panel-2 px-3 py-2.5 text-xs leading-relaxed text-muted sm:col-span-3">
                Uses the Claude Code app on this PC with your Claude login. One-time setup: open a terminal, run{" "}
                <code className="rounded bg-bg px-1 font-mono text-fg">claude</code>, type{" "}
                <code className="rounded bg-bg px-1 font-mono text-fg">/login</code> and sign in. Clip analysis then counts toward your plan&apos;s usage
                limits. For personal use on your own videos.
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
              <Button size="sm" loading={testing} onClick={testClaude} disabled={dirty}>
                Test connection
              </Button>
              {dirty && <span className="text-xs text-muted">Save first, then test.</span>}
              {test && (
                <span className={`text-xs ${test.ok ? "text-green-300" : "text-red-300"}`}>
                  {test.ok ? `✓ Claude replied “${test.reply}” in ${((test.ms ?? 0) / 1000).toFixed(1)}s (${test.backend})` : `✗ ${test.error}`}
                </span>
              )}
            </div>
            <Field label="Model">
              <Select {...f("claude_model")}>
                <option value="claude-opus-5-5">Claude Opus 5.5 (best)</option>
                <option value="claude-sonnet-5-5">Claude Sonnet 5.5 (faster, cheaper)</option>
                <option value="claude-haiku-5-5">Claude Haiku 5.5 (cheapest)</option>
              </Select>
            </Field>
            <Field label="Trend & SEO research" hint="Claude searches the web for this week's trends, hashtags and search phrases (adds ~30-60s per video)">
              <Select {...f("seo_research")}>
                <option value="on">On — research trends for every video (recommended)</option>
                <option value="off">Off — titles from the video content only</option>
              </Select>
            </Field>
            <Field label="Effort" hint="Higher = more thorough moment picking">
              <Select {...f("claude_effort")}>
                {["low", "medium", "high", "xhigh"].map((e) => (
                  <option key={e}>{e}</option>
                ))}
              </Select>
            </Field>
          </div>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Cpu className="size-4 text-violet-300" /> GPU & processing</span>}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Whisper model" hint="large-v3-turbo ≈ 1.6 GB VRAM — best speed/accuracy on 6 GB cards">
              <Select {...f("whisper_model")}>
                {["large-v3-turbo", "large-v3", "medium", "small", "base"].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
            </Field>
            <Field label="Transcription speed" hint="Measured on a 38-min video: Accurate 72s · Fast 39s · Classic 135s">
              <Select {...f("transcribe_mode")}>
                <option value="accurate">Accurate — batched GPU, best for games/noisy audio (default)</option>
                <option value="fast">Fast — batched GPU, great for podcasts & talks</option>
                <option value="classic">Classic — one segment at a time (slowest)</option>
              </Select>
            </Field>
            <Field label="Transcription device">
              <Select {...f("whisper_device")}>
                <option value="cuda">NVIDIA GPU (CUDA)</option>
                <option value="cpu">CPU</option>
              </Select>
            </Field>
            <Field label="Video encoder" hint="Falls back to CPU automatically if NVENC fails">
              <Select {...f("encoder")}>
                <option value="h264_nvenc">H.264 NVENC (GPU) — best compatibility</option>
                <option value="hevc_nvenc">HEVC NVENC (GPU) — smaller files</option>
                <option value="libx264">x264 (CPU)</option>
              </Select>
            </Field>
            <Field label="GPU decoding (CUDA)">
              <Select {...f("gpu_decode")}>
                <option value="1">On</option>
                <option value="0">Off</option>
              </Select>
            </Field>
          </div>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Download className="size-4 text-violet-300" /> Downloads (YouTube &amp; other sites)</span>}>
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-muted">
              If YouTube says “confirm you&apos;re not a bot”, yt-dlp needs your YouTube cookies. While signed in on youtube.com, export them with a
              “Get cookies.txt LOCALLY” browser extension and upload the file here. It&apos;s stored only on this PC. Use an account you don&apos;t mind
              using for downloads.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="cursor-pointer">
                <span className="inline-flex h-8 items-center gap-2 rounded-lg border border-line bg-panel-2 px-3 text-xs font-medium hover:bg-[#1b1f2b]">
                  <Upload className="size-3.5" /> {cookies?.hasFile ? "Replace cookies.txt" : "Upload cookies.txt"}
                </span>
                <input type="file" accept=".txt,text/plain" hidden onChange={(e) => e.target.files?.[0] && uploadCookies(e.target.files[0])} />
              </label>
              {cookies?.hasFile && (
                <>
                  <span className="text-xs text-green-300">✓ Cookies saved {cookies.updatedAt ? new Date(cookies.updatedAt).toLocaleDateString() : ""}</span>
                  <Button size="sm" variant="ghost" onClick={removeCookies}>
                    Remove
                  </Button>
                </>
              )}
              {cookieMsg && <span className="text-xs text-red-300">{cookieMsg}</span>}
            </div>
            <Field label="Or read cookies from a browser" hint="Firefox works best. Chrome and Edge on Windows usually block this — use the file option instead.">
              <Select {...f("ytdlp_cookies_browser")}>
                <option value="none">Don&apos;t use browser cookies</option>
                <option value="firefox">Firefox</option>
                <option value="chrome">Chrome</option>
                <option value="edge">Edge</option>
                <option value="brave">Brave</option>
              </Select>
            </Field>
          </div>
        </Card>

        <Card title={<span id="platforms" className="flex items-center gap-2"><KeyRound className="size-4 text-violet-300" /> Platform app credentials</span>}>
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="TikTok Client Key">
                <Input {...f("tiktok_client_key")} />
              </Field>
              <Field label="TikTok Client Secret" hint={hint("tiktok_client_secret")}>
                <Input {...f("tiktok_client_secret")} autoComplete="off" />
              </Field>
              <Field label="Google OAuth Client ID (YouTube)">
                <Input {...f("google_client_id")} />
              </Field>
              <Field label="Google OAuth Client Secret" hint={hint("google_client_secret")}>
                <Input {...f("google_client_secret")} autoComplete="off" />
              </Field>
              <Field label="Meta App ID (Instagram + Facebook)">
                <Input {...f("meta_app_id")} />
              </Field>
              <Field label="Meta App Secret" hint={hint("meta_app_secret")}>
                <Input {...f("meta_app_secret")} autoComplete="off" />
              </Field>
              <Field label="Meta Graph API version">
                <Input {...f("meta_graph_version")} placeholder="v24.0" />
              </Field>
            </div>
          </div>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Globe className="size-4 text-violet-300" /> Network</span>}>
          <Field
            label="Public base URL"
            hint="Used to build OAuth redirect URIs. Keep http://localhost:3000 for Google & Meta. TikTok needs HTTPS — run a tunnel (e.g. cloudflared tunnel --url http://localhost:3000) and paste its https URL here."
          >
            <Input {...f("public_base_url")} />
          </Field>
        </Card>
      </div>
    </div>
  );
}
