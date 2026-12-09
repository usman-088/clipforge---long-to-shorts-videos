/**
 * Real search demand: YouTube's search-box suggestions, which are ordered by how
 * often people search them. Free, no API key. Only the topic keywords are sent.
 */
export interface SearchPhrase {
  phrase: string;
  /** higher = more searched (earlier position, suggested for several seeds) */
  score: number;
  seed: string;
}

async function suggest(q: string, hl: string): Promise<string[]> {
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=${encodeURIComponent(hl)}&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return [];
  const j = (await res.json()) as [string, string[]];
  return Array.isArray(j?.[1]) ? j[1] : [];
}

/** Expand a few seed keywords into the phrases people actually search on YouTube. */
export async function youtubeSearchDemand(seeds: string[], language = "en", limit = 30): Promise<SearchPhrase[]> {
  const hl = (language || "en").slice(0, 2);
  const uniqueSeeds = [...new Set(seeds.map((s) => s.toLowerCase().trim()).filter(Boolean))].slice(0, 8);
  const scores = new Map<string, SearchPhrase>();
  for (const seed of uniqueSeeds) {
    let list: string[] = [];
    try {
      list = await suggest(seed, hl);
    } catch {
      continue;
    }
    list.forEach((phrase, i) => {
      const p = phrase.toLowerCase().trim();
      const prev = scores.get(p);
      const s = 10 - i; // position 0 → 10 points
      if (prev) prev.score += s + 5;
      else scores.set(p, { phrase: p, score: s, seed });
    });
    await new Promise((r) => setTimeout(r, 120)); // be polite
  }
  return [...scores.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}
