"use client";

import { useEffect, useState } from "react";
import { PlatformIcon } from "@/components/Platform";
import { Field, Input, Select, Textarea, Toggle, cn } from "@/components/ui";
import { api } from "@/lib/client";
import type { AccountDto } from "@/lib/serialize";
import { DEFAULT_PROJECT_OPTIONS, type ProjectOptions } from "@/lib/types";

export function useDefaultOptions() {
  return useState<ProjectOptions>(() => structuredClone(DEFAULT_PROJECT_OPTIONS));
}

/** Clip-generation options shared by "new video" and "live clipper". */
export function OptionsForm({ value, onChange, compact }: { value: ProjectOptions; onChange: (v: ProjectOptions) => void; compact?: boolean }) {
  const [accounts, setAccounts] = useState<AccountDto[]>([]);
  useEffect(() => {
    api<{ accounts: AccountDto[] }>("/api/accounts").then((r) => setAccounts(r.accounts)).catch(() => null);
  }, []);
  const set = (p: Partial<ProjectOptions>) => onChange({ ...value, ...p });
  const setStyle = (p: Partial<ProjectOptions["style"]>) => set({ style: { ...value.style, ...p } });

  return (
    <div className="space-y-4">
      <div className={cn("grid gap-3", compact ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-4")}>
        <Field label="Max clips">
          <Input type="number" min={1} max={30} value={value.maxClips} onChange={(e) => set({ maxClips: Number(e.target.value) })} />
        </Field>
        <Field label="Min length (s)">
          <Input type="number" min={5} max={170} value={value.minLen} onChange={(e) => set({ minLen: Number(e.target.value) })} />
        </Field>
        <Field label="Max length (s)">
          <Input type="number" min={10} max={180} value={value.maxLen} onChange={(e) => set({ maxLen: Number(e.target.value) })} />
        </Field>
        {!compact && (
          <Field label="Layout">
            <Select value={value.style.layout} onChange={(e) => setStyle({ layout: e.target.value as ProjectOptions["style"]["layout"] })}>
              <option value="auto">Auto — detect facecam</option>
              <option value="stack">Facecam on top + gameplay</option>
              <option value="duo">Two facecams + gameplay</option>
              <option value="fill">Full crop (follows the face)</option>
              <option value="fit-blur">Fit + blurred background</option>
            </Select>
          </Field>
        )}
      </div>

      <Field label="Instructions for Claude (optional)" hint="e.g. “Only funny moments”, “Focus on business advice”, “Write captions in Urdu”">
        <Textarea rows={2} value={value.instructions ?? ""} onChange={(e) => set({ instructions: e.target.value })} placeholder="What kind of moments should be clipped?" />
      </Field>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Toggle checked={value.autoRender} onChange={(v) => set({ autoRender: v })} label="Auto-render best clips" />
        {value.autoRender && (
          <label className="flex items-center gap-2 text-sm text-muted">
            Top
            <Input type="number" min={1} max={30} value={value.autoRenderTop} onChange={(e) => set({ autoRenderTop: Number(e.target.value) })} className="h-8 w-16" />
          </label>
        )}
        <Toggle checked={value.style.captions.enabled} onChange={(v) => setStyle({ captions: { ...value.style.captions, enabled: v } })} label="Animated captions" />
        <Toggle checked={value.style.hookTitle} onChange={(v) => setStyle({ hookTitle: v })} label="Hook title" />
        <Toggle
          checked={value.style.jumpCuts !== false && value.style.zooms !== false}
          onChange={(v) => setStyle({ jumpCuts: v, zooms: v, progressBar: v })}
          label="Pro edit (jump cuts, zooms, progress bar)"
        />
      </div>

      {value.autoRender && (
        <div>
          <p className="mb-2 text-xs font-medium text-muted">Auto-publish rendered clips to</p>
          {!accounts.length ? (
            <p className="text-xs text-[#646a82]">No accounts connected yet — connect them on the Accounts page.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {accounts.map((a) => {
                const on = value.autoPublishAccountIds.includes(a.id);
                return (
                  <button
                    type="button"
                    key={a.id}
                    onClick={() =>
                      set({
                        autoPublishAccountIds: on ? value.autoPublishAccountIds.filter((x) => x !== a.id) : [...value.autoPublishAccountIds, a.id],
                      })
                    }
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition cursor-pointer",
                      on ? "border-brand/60 bg-brand/15" : "border-line bg-panel-2 text-muted hover:text-fg",
                    )}
                  >
                    <PlatformIcon platform={a.platform} size="sm" />
                    {a.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
