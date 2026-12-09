"use client";

import { Check, Copy, ExternalLink, Link2, Unplug } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PLATFORM_META, PlatformIcon } from "@/components/Platform";
import { Alert, Button, Card, PageHeader } from "@/components/ui";
import { api, timeAgo, usePoll } from "@/lib/client";
import type { AccountDto } from "@/lib/serialize";

interface Res {
  accounts: AccountDto[];
  configured: Record<"youtube" | "tiktok" | "meta", boolean>;
  redirectUris: Record<"youtube" | "tiktok" | "meta", string>;
}

const PROVIDERS = [
  {
    id: "tiktok" as const,
    platforms: ["tiktok"],
    title: "TikTok",
    portal: "https://developers.tiktok.com/apps",
    steps: [
      "Create an app at developers.tiktok.com and add the Login Kit + Content Posting API products.",
      "Enable Direct Post and request scopes user.info.basic, video.upload, video.publish.",
      "Add the redirect URI below (TikTok requires HTTPS — set Public base URL to an https tunnel such as Cloudflare Tunnel or ngrok).",
      "Paste the Client Key and Client Secret in Settings.",
    ],
    note: "Until TikTok audits your app, every post is forced to private (only you can see it).",
  },
  {
    id: "youtube" as const,
    platforms: ["youtube"],
    title: "YouTube Shorts",
    portal: "https://console.cloud.google.com/apis/credentials",
    steps: [
      "In Google Cloud Console enable “YouTube Data API v3”.",
      "Configure the OAuth consent screen and add yourself as a test user.",
      "Create an OAuth Client ID of type “Web application” with the redirect URI below.",
      "Paste the Client ID and Client Secret in Settings.",
    ],
    note: "Unverified Google projects upload as private until the app passes YouTube's API audit.",
  },
  {
    id: "meta" as const,
    platforms: ["instagram", "facebook"],
    title: "Instagram + Facebook",
    portal: "https://developers.facebook.com/apps",
    steps: [
      "Create a Business app at developers.facebook.com and add “Facebook Login for Business” and “Instagram”.",
      "Your Instagram must be a Professional (Business/Creator) account linked to a Facebook Page.",
      "Add the redirect URI below under Valid OAuth Redirect URIs.",
      "Paste the App ID and App Secret in Settings. One login connects every Page and its Instagram account.",
    ],
    note: "In development mode only app admins/testers can connect; submit for App Review to go public.",
  },
];

export default function AccountsPage() {
  const { data, reload } = usePoll<Res>("/api/accounts", 5000);
  const [flash] = useState<{ kind: "success" | "error"; text: string } | null>(() => {
    if (typeof window === "undefined") return null;
    const q = new URLSearchParams(window.location.search);
    if (q.get("error")) return { kind: "error", text: q.get("error")! };
    if (q.get("connected")) return { kind: "success", text: `Connected ${q.get("connected")} account(s).` };
    return null;
  });
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", "/accounts");
  }, []);

  async function disconnect(a: AccountDto) {
    if (!confirm(`Disconnect ${a.name}? Its tokens are deleted from this computer.`)) return;
    await api(`/api/accounts/${a.id}`, "DELETE");
    reload();
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Accounts" subtitle="Connect your social accounts once — ClipForge stores the tokens locally and posts for you." />
      {data && flash && (
        <div className="mb-5">
          <Alert kind={flash.kind}>{flash.text}</Alert>
        </div>
      )}

      <Card title="Connected accounts" className="mb-6" pad={false}>
        {!data?.accounts.length ? (
          <p className="p-5 text-sm text-muted">No accounts yet. Pick a platform below.</p>
        ) : (
          <ul className="divide-y divide-line">
            {data.accounts.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-5 py-3">
                <div className="relative">
                  {a.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.avatarUrl} alt="" className="size-10 rounded-full object-cover" />
                  ) : (
                    <span className="flex size-10 items-center justify-center rounded-full bg-panel-2 text-sm">{a.name.slice(0, 1)}</span>
                  )}
                  <span className="absolute -bottom-1 -right-1">
                    <PlatformIcon platform={a.platform} size="sm" />
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{a.name}</p>
                  <p className="text-xs text-muted">
                    {PLATFORM_META[a.platform]?.name} · connected {timeAgo(a.createdAt)}
                  </p>
                </div>
                <Button size="sm" variant="ghost" icon={<Unplug className="size-3.5" />} onClick={() => disconnect(a)}>
                  Disconnect
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        {PROVIDERS.map((p) => {
          const configured = data?.configured[p.id];
          const count = data?.accounts.filter((a) => p.platforms.includes(a.platform)).length ?? 0;
          const uri = data?.redirectUris[p.id] ?? "";
          return (
            <Card key={p.id} className="flex flex-col">
              <div className="mb-4 flex items-center gap-3">
                <div className="flex -space-x-2">
                  {p.platforms.map((pl) => (
                    <PlatformIcon key={pl} platform={pl} size="lg" />
                  ))}
                </div>
                <div>
                  <p className="font-semibold">{p.title}</p>
                  <p className="text-xs text-muted">{count ? `${count} connected` : configured ? "Ready to connect" : "Needs app credentials"}</p>
                </div>
              </div>

              <ol className="mb-4 space-y-2 text-xs leading-relaxed text-muted">
                {p.steps.map((s, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-px flex size-4 shrink-0 items-center justify-center rounded-full bg-panel-2 text-[10px] text-fg">{i + 1}</span>
                    {s}
                  </li>
                ))}
              </ol>

              <div className="mb-4">
                <p className="mb-1 text-[11px] font-medium text-muted">Redirect URI</p>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(uri);
                    setCopied(p.id);
                    setTimeout(() => setCopied(null), 1500);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg border border-line bg-bg px-2.5 py-2 text-left font-mono text-[11px] hover:border-brand/50 cursor-pointer"
                >
                  <span className="min-w-0 flex-1 truncate">{uri}</span>
                  {copied === p.id ? <Check className="size-3.5 text-green-300" /> : <Copy className="size-3.5 text-muted" />}
                </button>
              </div>

              <p className="mb-4 rounded-lg bg-warn/10 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">{p.note}</p>

              <div className="mt-auto flex gap-2">
                {configured ? (
                  <a href={`/api/connect/${p.id}`} className="flex-1">
                    <Button variant="primary" className="w-full" icon={<Link2 className="size-4" />}>
                      {count ? "Connect another" : "Connect"}
                    </Button>
                  </a>
                ) : (
                  <Link href="/settings#platforms" className="flex-1">
                    <Button className="w-full">Add credentials</Button>
                  </Link>
                )}
                <a href={p.portal} target="_blank" rel="noreferrer">
                  <Button icon={<ExternalLink className="size-4" />} title="Developer portal" />
                </a>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
