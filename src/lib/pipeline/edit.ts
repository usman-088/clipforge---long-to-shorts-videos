import type { Word } from "../types";

/** A kept piece of the clip, in seconds relative to the clip start. */
export interface Piece {
  a: number;
  b: number;
}

const MIN_GAP = 0.55; // pauses longer than this are tightened
const PAD = 0.12; // breathing room kept around speech

/**
 * Jump cuts: remove quiet pauses between words — but never cut loud moments
 * (explosions, screaming, gameplay action), which are often the point of the clip.
 */
export function jumpCutPieces(opts: {
  words: Word[]; // absolute times
  clipStart: number;
  dur: number;
  energy: number[] | null; // dB per 0.5s for the whole video
  energyMedian: number;
}): Piece[] {
  const { clipStart, dur } = opts;
  const words = opts.words
    .filter((w) => w.end > clipStart && w.start < clipStart + dur)
    .map((w) => ({ s: Math.max(0, w.start - clipStart), e: Math.min(dur, w.end - clipStart) }));
  if (words.length < 2) return [{ a: 0, b: dur }];

  const loud = (a: number, b: number) => {
    if (!opts.energy) return false;
    const from = Math.floor((clipStart + a) / 0.5);
    const to = Math.ceil((clipStart + b) / 0.5);
    for (let i = from; i < to && i < opts.energy.length; i++) if (opts.energy[i] > opts.energyMedian + 4) return true;
    return false;
  };

  const pieces: Piece[] = [];
  let cur: Piece = { a: 0, b: words[0].e };
  for (let i = 1; i < words.length; i++) {
    const gapStart = words[i - 1].e;
    const gapEnd = words[i].s;
    if (gapEnd - gapStart > MIN_GAP && !loud(gapStart, gapEnd)) {
      cur.b = Math.min(dur, gapStart + PAD);
      pieces.push(cur);
      cur = { a: Math.max(0, gapEnd - PAD), b: words[i].e };
    } else {
      cur.b = words[i].e;
    }
  }
  cur.b = dur; // keep the natural ending (payoff reaction)
  pieces.push(cur);
  // a leading pause before the first word is dead air too
  if (pieces[0].a === 0 && words[0].s > MIN_GAP && !loud(0, words[0].s)) pieces[0].a = Math.max(0, words[0].s - PAD);
  return pieces.filter((p) => p.b - p.a > 0.08);
}

/** Map clip time → output time after jump cuts (null = the moment was cut). */
export function timeMapper(pieces: Piece[]) {
  return (t: number): number | null => {
    let acc = 0;
    for (const p of pieces) {
      if (t < p.a) return null;
      if (t <= p.b) return acc + (t - p.a);
      acc += p.b - p.a;
    }
    return null;
  };
}

/** Same, but snaps cut moments to the next kept moment (for things like face samples). */
export function clampMapper(pieces: Piece[]) {
  const map = timeMapper(pieces);
  return (t: number) => {
    const m = map(t);
    if (m != null) return m;
    let acc = 0;
    for (const p of pieces) {
      if (t < p.a) return acc;
      acc += p.b - p.a;
    }
    return acc;
  };
}

export const piecesDuration = (pieces: Piece[]) => pieces.reduce((s, p) => s + (p.b - p.a), 0);

/**
 * Punch-in moments: the loudest peaks in the clip (reactions), at least 2.5s apart,
 * not in the first second, max 4. Returned in output time.
 */
export function zoomMoments(opts: {
  clipStart: number;
  dur: number;
  energy: number[] | null;
  energyMedian: number;
  map: (t: number) => number | null;
}): number[] {
  if (!opts.energy) return [];
  const cand: { t: number; db: number }[] = [];
  const from = Math.floor(opts.clipStart / 0.5);
  const to = Math.min(opts.energy.length, Math.ceil((opts.clipStart + opts.dur) / 0.5));
  for (let i = from + 1; i < to - 1; i++) {
    const db = opts.energy[i];
    if (db > opts.energy[i - 1] && db >= opts.energy[i + 1] && db > opts.energyMedian + 8) {
      cand.push({ t: i * 0.5 - opts.clipStart, db });
    }
  }
  cand.sort((a, b) => b.db - a.db);
  const picked: number[] = [];
  for (const c of cand) {
    const o = opts.map(c.t);
    if (o == null || o < 1) continue;
    if (picked.some((p) => Math.abs(p - o) < 2.5)) continue;
    picked.push(o);
    if (picked.length >= 4) break;
  }
  return picked.sort((a, b) => a - b);
}

/** zoompan zoom expression: quick punch-in (ease) and release around each moment. */
export function zoomExpr(moments: number[], amount = 0.16) {
  if (!moments.length) return "1";
  const bumps = moments.map((m) => `${amount}*exp(-pow((it-${m.toFixed(2)})/0.32\\,2))`).join("+");
  return `1+${bumps}`;
}
