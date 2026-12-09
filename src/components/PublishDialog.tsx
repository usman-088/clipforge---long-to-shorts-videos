"use client";

import { CalendarClock, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PLATFORM_META, PlatformIcon } from "@/components/Platform";
import { Alert, Button, Field, Input, Modal, Select, Textarea, cn } from "@/components/ui";
import { api } from "@/lib/client";
import type { AccountDto, ClipDto } from "@/lib/serialize";

const LIMITS: Record<string, number> = { tiktok: 2200, instagram: 2200, facebook: 2200, youtube: 5000 };

export function PublishDialog({ clip, open, onClose, onDone }: { clip: ClipDto | null; open: boolean; onClose: () => void; onDone?: () => void }) {
  if (!open || !clip) return null;
  return <PublishForm key={clip.id} clip={clip} onClose={onClose} onDone={onDone} />;
}

/** Same rules as the server's platformText(), for the preview. */
function previewText(clip: ClipDto, platform: string): { title: string; caption: string } {
  const s = clip.seo!;
  const h = (t: string[]) => t.map((x) => "#" + x).join(" ");
  switch (platform) {
    case "youtube":
      return { title: s.youtube.title, caption: /#shorts/i.test(s.youtube.description) ? s.youtube.description : `${s.youtube.description}\n#Shorts` };
    case "tiktok":
      return { title: "", caption: `${s.tiktok.caption}\n\n${h(s.tiktok.hashtags)}` };
    case "instagram":
      return { title: "", caption: `${s.instagram.caption}\n\n${h(s.instagram.hashtags)}` };
    default:
      return { title: s.facebook.title, caption: `${s.facebook.caption}\n\n${h(s.facebook.hashtags)}` };
  }
}

function defaultScheduleTime() {
  const d = new Date(Date.now() + 3600_000);
  d.setMinutes(0, 0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function PublishForm({ clip, onClose, onDone }: { clip: ClipDto; onClose: () => void; onDone?: () => void }) {
  const open = true;
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState(clip.title);
  const [caption, setCaption] = useState(() =>
    [clip.caption, clip.hashtags.map((h) => "#" + h).join(" ")].filter(Boolean).join("\n\n"),
  );
  const [smart, setSmart] = useState(!!clip.seo);
  const [privacy, setPrivacy] = useState("public");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState(defaultScheduleTime);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  useEffect(() => {
    api<{ accounts: AccountDto[] }>("/api/accounts").then((r) => {
      setAccounts(r.accounts);
      setSelected(r.accounts.map((a) => a.id));
    });
  }, []);

  async function submit() {
    if (!clip) return;
    setBusy(true);
    setErr(null);
    try {
      await api("/api/publish", "POST", {
        clipId: clip.id,
        accountIds: selected,
        // optimized mode: the server picks each platform's own title/caption/hashtags
        ...(smart && clip.seo ? {} : { title, caption }),
        privacy,
        scheduledAt: when === "later" ? new Date(at).toISOString() : null,
      });
      setOk(true);
      onDone?.();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const tooLong = accounts.filter((a) => selected.includes(a.id) && caption.length > (LIMITS[a.platform] ?? 2200));

  return (
    <Modal open={open} onClose={onClose} title="Publish short" wide>
      {!clip ? null : ok ? (
        <div className="space-y-4">
          <Alert kind="success">
            {when === "now" ? "Upload queued — the worker is publishing now." : `Scheduled for ${new Date(at).toLocaleString()}.`} Track it on the{" "}
            <Link href="/publish" className="underline">
              Publishing
            </Link>{" "}
            page.
          </Alert>
          <div className="flex justify-end">
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-[220px_1fr]">
          <div>
            <div className="aspect-[9/16] overflow-hidden rounded-xl border border-line bg-bg">
              {clip.videoUrl ? <video src={clip.videoUrl} controls className="h-full w-full object-cover" /> : null}
            </div>
          </div>
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-medium text-muted">Post to</p>
              {!accounts.length ? (
                <Alert kind="warn">
                  No accounts connected.{" "}
                  <Link href="/accounts" className="underline">
                    Connect TikTok, YouTube, Instagram or Facebook
                  </Link>
                  .
                </Alert>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {accounts.map((a) => {
                    const on = selected.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        onClick={() => setSelected(on ? selected.filter((x) => x !== a.id) : [...selected, a.id])}
                        className={cn(
                          "flex items-center gap-3 rounded-xl border p-2.5 text-left transition cursor-pointer",
                          on ? "border-brand/60 bg-brand/10" : "border-line bg-panel-2 opacity-70 hover:opacity-100",
                        )}
                      >
                        <PlatformIcon platform={a.platform} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm">{a.name}</span>
                          <span className="block text-[11px] text-muted">{PLATFORM_META[a.platform]?.name}</span>
                        </span>
                        <span className={cn("ml-auto size-4 rounded border", on ? "brand-gradient border-transparent" : "border-line")} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            {clip.seo && (
              <div className="flex rounded-lg border border-line bg-bg p-0.5 text-xs">
                {(
                  [
                    [true, "Optimized per platform (recommended)"],
                    [false, "Same custom text everywhere"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={label}
                    onClick={() => setSmart(v)}
                    className={cn("flex-1 rounded-md px-3 py-1.5 transition cursor-pointer", smart === v ? "bg-panel-2 text-fg" : "text-muted hover:text-fg")}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {smart && clip.seo ? (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {[...new Set(accounts.filter((a) => selected.includes(a.id)).map((a) => a.platform))].map((pl) => {
                  const t = previewText(clip, pl);
                  return (
                    <div key={pl} className="rounded-xl border border-line bg-panel-2 p-3">
                      <p className="mb-1.5 flex items-center gap-2 text-xs font-medium">
                        <PlatformIcon platform={pl} size="sm" /> {PLATFORM_META[pl]?.name}
                      </p>
                      {t.title && <p className="text-sm font-medium">{t.title}</p>}
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">{t.caption}</p>
                    </div>
                  );
                })}
                {!selected.length && <p className="text-xs text-muted">Pick an account to preview its text.</p>}
                <p className="text-[11px] text-muted">Edit these texts in the clip editor&apos;s “SEO per platform” panel.</p>
              </div>
            ) : (
              <>
                <Field label="Title (YouTube / Facebook)">
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
                </Field>
                <Field
                  label={`Caption & hashtags · ${caption.length} chars`}
                  hint={tooLong.length ? `Too long for ${tooLong.map((a) => a.platform).join(", ")}` : undefined}
                >
                  <Textarea rows={5} value={caption} onChange={(e) => setCaption(e.target.value)} />
                </Field>
              </>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Visibility">
                <Select value={privacy} onChange={(e) => setPrivacy(e.target.value)}>
                  <option value="public">Public</option>
                  <option value="unlisted">Unlisted / followers</option>
                  <option value="private">Private / draft</option>
                </Select>
              </Field>
              <Field label="When">
                <Select value={when} onChange={(e) => setWhen(e.target.value as "now" | "later")}>
                  <option value="now">Publish now</option>
                  <option value="later">Schedule</option>
                </Select>
              </Field>
              {when === "later" && (
                <Field label="Date & time">
                  <Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
                </Field>
              )}
            </div>
            {err && <Alert kind="error">{err}</Alert>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={busy}
                disabled={!selected.length}
                onClick={submit}
                icon={when === "now" ? <Send className="size-4" /> : <CalendarClock className="size-4" />}
              >
                {when === "now" ? `Publish to ${selected.length} account${selected.length === 1 ? "" : "s"}` : "Schedule"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
