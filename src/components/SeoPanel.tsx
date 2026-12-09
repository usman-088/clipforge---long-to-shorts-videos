"use client";

import { Check, Copy, ExternalLink, Search, TrendingUp } from "lucide-react";
import { useState } from "react";
import { PlatformIcon } from "@/components/Platform";
import { Button, Card, Field, Input, Textarea, cn } from "@/components/ui";
import { api } from "@/lib/client";
import type { PlatformSeo, Research } from "@/lib/seo/research";

type Tab = "youtube" | "tiktok" | "instagram" | "facebook";
const TABS: { id: Tab; label: string }[] = [
  { id: "youtube", label: "YouTube" },
  { id: "tiktok", label: "TikTok" },
  { id: "instagram", label: "Instagram" },
  { id: "facebook", label: "Facebook" },
];

const tagsToText = (t: string[]) => t.map((x) => "#" + x).join(" ");
const textToTags = (s: string) => s.split(/[\s,]+/).map((x) => x.replace(/^#+/, "")).filter(Boolean);

function CopyBtn({ text }: { text: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      title="Copy"
      onClick={() => {
        navigator.clipboard.writeText(text);
        setOk(true);
        setTimeout(() => setOk(false), 1200);
      }}
      className="rounded-md p-1 text-muted hover:bg-panel-2 hover:text-fg cursor-pointer"
    >
      {ok ? <Check className="size-3.5 text-green-300" /> : <Copy className="size-3.5" />}
    </button>
  );
}

/** Per-platform SEO packaging for one clip: editable, with copy buttons and live limits. */
export function SeoPanel({ clipId, seo, onSaved }: { clipId: string; seo: PlatformSeo; onSaved: () => void }) {
  const [tab, setTab] = useState<Tab>("youtube");
  const [v, setV] = useState<PlatformSeo>(seo);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(seo);

  const full: Record<Tab, string> = {
    youtube: `${v.youtube.title}\n\n${v.youtube.description}`,
    tiktok: `${v.tiktok.caption}\n\n${tagsToText(v.tiktok.hashtags)}`,
    instagram: `${v.instagram.caption}\n\n${tagsToText(v.instagram.hashtags)}`,
    facebook: `${v.facebook.title}\n\n${v.facebook.caption}\n\n${tagsToText(v.facebook.hashtags)}`,
  };

  async function save() {
    setBusy(true);
    await api(`/api/clips/${clipId}`, "PATCH", { seo: v, title: v.youtube.title, caption: v.tiktok.caption, hashtags: v.tiktok.hashtags });
    setBusy(false);
    onSaved();
  }

  return (
    <div className="rounded-xl border border-line bg-panel-2">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <p className="flex items-center gap-1.5 text-xs font-medium">
          <Search className="size-3.5 text-violet-300" /> SEO per platform
        </p>
        <CopyBtn text={full[tab]} />
      </div>
      <div className="flex gap-1 border-b border-line px-2 pt-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "flex items-center gap-1.5 rounded-t-lg px-2.5 py-1.5 text-xs transition cursor-pointer",
              tab === t.id ? "bg-bg text-fg" : "text-muted hover:text-fg",
            )}
          >
            <PlatformIcon platform={t.id} size="sm" /> {t.label}
          </button>
        ))}
      </div>
      <div className="space-y-3 p-3">
        {tab === "youtube" && (
          <>
            <Field label={`Title · ${v.youtube.title.length}/70`} hint="Search phrase first — that's what ranks in YouTube search">
              <Input value={v.youtube.title} onChange={(e) => setV({ ...v, youtube: { ...v.youtube, title: e.target.value } })} />
            </Field>
            <Field label="Description">
              <Textarea rows={4} value={v.youtube.description} onChange={(e) => setV({ ...v, youtube: { ...v.youtube, description: e.target.value } })} />
            </Field>
            <Field label={`Tags (search keywords) · ${v.youtube.tags.join(",").length}/480 chars`}>
              <Textarea
                rows={2}
                value={v.youtube.tags.join(", ")}
                onChange={(e) => setV({ ...v, youtube: { ...v.youtube, tags: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) } })}
              />
            </Field>
          </>
        )}
        {tab === "tiktok" && (
          <>
            <Field label={`Caption · ${v.tiktok.caption.length}/150`} hint="TikTok search reads the caption — keywords here matter">
              <Textarea rows={3} value={v.tiktok.caption} onChange={(e) => setV({ ...v, tiktok: { ...v.tiktok, caption: e.target.value } })} />
            </Field>
            <Field label={`Hashtags · ${v.tiktok.hashtags.length} (3–5 best: broad + mid + niche)`}>
              <Input value={tagsToText(v.tiktok.hashtags)} onChange={(e) => setV({ ...v, tiktok: { ...v.tiktok, hashtags: textToTags(e.target.value) } })} />
            </Field>
          </>
        )}
        {tab === "instagram" && (
          <>
            <Field label="Caption">
              <Textarea rows={3} value={v.instagram.caption} onChange={(e) => setV({ ...v, instagram: { ...v.instagram, caption: e.target.value } })} />
            </Field>
            <Field label={`Hashtags · ${v.instagram.hashtags.length}/5`} hint={v.instagram.hashtags.length > 5 ? "Instagram allows max 5" : undefined}>
              <Input value={tagsToText(v.instagram.hashtags)} onChange={(e) => setV({ ...v, instagram: { ...v.instagram, hashtags: textToTags(e.target.value) } })} />
            </Field>
          </>
        )}
        {tab === "facebook" && (
          <>
            <Field label="Title">
              <Input value={v.facebook.title} onChange={(e) => setV({ ...v, facebook: { ...v.facebook, title: e.target.value } })} />
            </Field>
            <Field label="Caption">
              <Textarea rows={3} value={v.facebook.caption} onChange={(e) => setV({ ...v, facebook: { ...v.facebook, caption: e.target.value } })} />
            </Field>
            <Field label="Hashtags">
              <Input value={tagsToText(v.facebook.hashtags)} onChange={(e) => setV({ ...v, facebook: { ...v.facebook, hashtags: textToTags(e.target.value) } })} />
            </Field>
          </>
        )}
        {!!v.keywords?.length && (
          <div className="flex flex-wrap gap-1">
            <span className="mr-1 text-[11px] text-muted">Targets:</span>
            {v.keywords.map((k) => (
              <span key={k} className="rounded-full bg-bg px-2 py-0.5 text-[11px] text-fg/80">
                {k}
              </span>
            ))}
          </div>
        )}
        {dirty && (
          <Button size="sm" variant="primary" loading={busy} onClick={save}>
            Save SEO text
          </Button>
        )}
      </div>
    </div>
  );
}

const TIER: Record<string, string> = {
  broad: "bg-sky-500/15 text-sky-200",
  mid: "bg-violet-500/15 text-violet-200",
  niche: "bg-emerald-500/15 text-emerald-200",
};

/** What the live research found for this video's niche. */
export function ResearchCard({ research }: { research: Research }) {
  const [open, setOpen] = useState(false);
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <TrendingUp className="size-4 text-violet-300" /> Trend research · {research.niche}
        </span>
      }
      action={
        <span className="text-[11px] text-muted">
          {new Date(research.researchedAt).toLocaleDateString()} · {research.sources.length} sources
        </span>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="leading-relaxed text-fg/85">{research.trendNotes}</p>
        {!!research.searchDemand.length && (
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">What people search on YouTube (most searched first)</p>
            <div className="flex flex-wrap gap-1.5">
              {research.searchDemand.slice(0, open ? 30 : 12).map((s) => (
                <span key={s.phrase} className="rounded-full border border-line bg-bg px-2 py-0.5 text-xs">
                  {s.phrase}
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          {(["tiktok", "instagram", "youtube"] as const).map((pl) => (
            <div key={pl}>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                <PlatformIcon platform={pl} size="sm" /> Trending hashtags
              </p>
              <div className="flex flex-wrap gap-1">
                {research.hashtags[pl].map((h) => (
                  <span key={h.tag} title={h.tier} className={cn("rounded-md px-1.5 py-0.5 text-[11px]", TIER[h.tier])}>
                    #{h.tag}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="flex flex-wrap gap-3 text-[11px] text-muted">
          <span className={cn("rounded px-1.5", TIER.broad)}>broad = huge reach, high competition</span>
          <span className={cn("rounded px-1.5", TIER.mid)}>mid = active topic</span>
          <span className={cn("rounded px-1.5", TIER.niche)}>niche = easy to rank</span>
        </p>
        {open && (
          <div className="space-y-3 border-t border-line pt-3 text-xs">
            {!!research.titlePatterns.length && (
              <div>
                <p className="mb-1 font-medium text-muted">Title formats working now</p>
                <ul className="list-inside list-disc space-y-0.5 text-fg/80">
                  {research.titlePatterns.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            {!!research.avoid.length && (
              <p>
                <span className="font-medium text-muted">Avoided: </span>
                {research.avoid.join(", ")}
              </p>
            )}
            <div>
              <p className="mb-1 font-medium text-muted">Sources</p>
              <ul className="space-y-0.5">
                {research.sources.map((s) => (
                  <li key={s}>
                    <a href={s} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-violet-300 hover:underline">
                      {s.replace(/^https?:\/\/(www\.)?/, "").slice(0, 80)} <ExternalLink className="size-3" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        <button onClick={() => setOpen(!open)} className="text-xs text-violet-300 hover:underline cursor-pointer">
          {open ? "Show less" : "Show title formats, sources & more"}
        </button>
      </div>
    </Card>
  );
}
