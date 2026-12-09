import type { CaptionStyle, Word } from "../types";

/** #RRGGBB → ASS &H00BBGGRR */
function assColor(hex: string) {
  const h = hex.replace("#", "").padEnd(6, "0");
  return `&H00${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
}

function ts(sec: number) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = (s % 60).toFixed(2).padStart(5, "0");
  return `${h}:${String(m).padStart(2, "0")}:${ss}`;
}

// libass can't draw colour emoji (they render as "?"), so strip them from burned-in text.
const esc = (t: string) =>
  t
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/[{}\\]/g, "")
    .replace(/\n/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

/** Look of each caption preset (what viral clip channels use). */
const PRESETS = {
  // big bold white, thick black outline, active word yellow + pop, money/numbers green
  viral: { outline: 8, shadow: 4, blur: 0, pop: 118, popMs: 90, money: "#3DFF6E", hype: "#FF4D4D", back: "&H96000000" },
  // calmer: sentence case, thinner outline, no pop — podcasts / talks
  clean: { outline: 5, shadow: 2, blur: 0, pop: 100, popMs: 0, money: "", hype: "", back: "&H80000000" },
  // glowing cyan highlight
  neon: { outline: 6, shadow: 0, blur: 4, pop: 112, popMs: 80, money: "#7CFFB2", hype: "#FF5CF0", back: "&H00000000" },
} as const;

const HYPE = /^(no+|yes+|bro+|what+|wait|crazy|insane|oh+|w|l|gg|clutch|lets?|go+|run|stop|why|how|huh)[!?.]*$/i;
const MONEY = /[$€£]|\d/;

/**
 * Build an .ass file: animated word-by-word captions (active word coloured + pop),
 * keyword colouring, and a hook title that pops in. Word times are OUTPUT times
 * (after jump cuts).
 */
export function buildAss(opts: {
  words: Word[]; // output-timeline seconds
  dur: number;
  style: CaptionStyle;
  hook?: string | null;
  /** override vertical position 0..1 (e.g. the seam of a stacked layout) */
  position?: number;
  /** distance of the hook title from the top (px of 1920) */
  hookMarginV?: number;
}) {
  const { style, dur } = opts;
  const preset = PRESETS[style.preset ?? "viral"] ?? PRESETS.viral;
  const pos = opts.position ?? style.position;
  const marginV = Math.round((1 - pos) * 1920);
  const primary = assColor(style.color);
  const hi = assColor(style.highlight);
  const upper = style.preset === "clean" ? false : style.uppercase;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,${style.font},${style.preset === "clean" ? Math.round(style.size * 0.8) : style.size},${primary},${primary},&H00000000,${preset.back},-1,0,0,0,100,100,1,0,1,${preset.outline},${preset.shadow},2,60,60,${marginV},1
Style: Hook,${style.font},64,&H00111111,&H00111111,&H00FFFFFF,&H00FFFFFF,-1,0,0,0,100,100,0,0,3,24,0,8,80,80,${opts.hookMarginV ?? 150},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const lines: string[] = [];

  if (opts.hook) {
    // pop in (scale 70→105→100), hold, fade out
    lines.push(
      `Dialogue: 2,${ts(0)},${ts(Math.min(3.2, dur))},Hook,,0,0,0,,{\\fad(0,250)\\fscx70\\fscy70\\t(0,140,\\fscx105\\fscy105)\\t(140,220,\\fscx100\\fscy100)}${esc(opts.hook)}`,
    );
  }

  if (style.enabled) {
    const words = opts.words
      .filter((w) => w.end > 0 && w.start < dur)
      .map((w) => ({ start: Math.max(0, w.start), end: Math.min(dur, w.end), word: upper ? w.word.toUpperCase() : w.word }));

    const chunks: (typeof words)[] = [];
    let cur: typeof words = [];
    for (const w of words) {
      const prev = cur[cur.length - 1];
      const gap = prev ? w.start - prev.end : 0;
      if (cur.length && (cur.length >= style.wordsPerLine || gap > 0.6)) {
        chunks.push(cur);
        cur = [];
      }
      cur.push(w);
      if (/[.?!]$/.test(w.word)) {
        chunks.push(cur);
        cur = [];
      }
    }
    if (cur.length) chunks.push(cur);

    const colorOf = (word: string) => {
      if (preset.money && MONEY.test(word)) return assColor(preset.money);
      if (preset.hype && HYPE.test(word.replace(/[^\w!?.]/g, ""))) return assColor(preset.hype);
      return null;
    };
    const blur = preset.blur ? `\\blur${preset.blur}` : "";

    chunks.forEach((chunk, ci) => {
      const nextStart = chunks[ci + 1]?.[0].start ?? dur;
      chunk.forEach((w, i) => {
        const s = w.start;
        const e = i < chunk.length - 1 ? chunk[i + 1].start : Math.min(nextStart, w.end + 0.3);
        if (e <= s) return;
        const text = chunk
          .map((x, j) => {
            const kw = colorOf(x.word);
            if (j === i) {
              const c = kw ?? hi;
              const pop = preset.popMs
                ? `\\fscx${preset.pop}\\fscy${preset.pop}\\t(0,${preset.popMs},\\fscx${Math.round(preset.pop * 0.93)}\\fscy${Math.round(preset.pop * 0.93)})`
                : "";
              return `{\\c${c}${pop}${blur}}${esc(x.word)}{\\r}`;
            }
            return kw ? `{\\c${kw}}${esc(x.word)}{\\r}` : esc(x.word);
          })
          .join(" ");
        const enter = i === 0 && preset.popMs ? "{\\fscx88\\fscy88\\t(0,70,\\fscx100\\fscy100)}" : "";
        lines.push(`Dialogue: 0,${ts(s)},${ts(e)},Caption,,0,0,0,,${enter}${text}`);
      });
    });
  }

  return header + lines.join("\n") + "\n";
}
