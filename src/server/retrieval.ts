// Knowledge retrieval: chunk every source, score chunks against the question with BM25,
// return the best few. Chunks are cached per agent until its knowledge version changes.
import { withSources, type Agent, type SourceRow } from "./repo";

const STOP = new Set(
  "a also am an and any are as at be but by can could do does for from has have how i if in is it its just me my of on or our please should so that the their them there this to too very was we what when where which who why will with would you your".split(" "),
);

export function tokenize(text: string) {
  const out: string[] = [];
  for (const t of text.toLowerCase().normalize("NFKD").replace(/\p{M}+/gu, "").match(/[\p{L}\p{N}]+/gu) || []) {
    // Chinese, Japanese and Thai don't put spaces between words: index overlapping pairs instead.
    if (UNSPACED.test(t)) { if (t.length === 1) out.push(t); for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2)); }
    else if (t.length > 1 && !STOP.has(t)) out.push(stem(t));
  }
  return out;
}
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

// Light English stemmer: "prices", "price" and "pricing" (or "shipped" and "shipping") must meet at the same stem.
export function stem(t: string) {
  if (t.length < 4 || /\d/.test(t)) return t;
  if (t.endsWith("ies") && t.length > 4) return t.slice(0, -3) + "y";
  if (t.endsWith("s") && !/(ss|us|is)$/.test(t)) t = t.slice(0, -1);
  if (t.length > 5 && t.endsWith("ing")) t = t.slice(0, -3);
  else if (t.length > 4 && t.endsWith("ed")) t = t.slice(0, -2);
  if (t.length > 3 && t.endsWith("e")) t = t.slice(0, -1);
  if (t.length > 3 && /([bdfgmnprt])\1$/.test(t)) t = t.slice(0, -1);
  return t;
}

export function chunkText(text: string, size = 900, overlap = 150) {
  const clean = text.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length <= size) return clean ? [clean] : [];
  const paras = clean.split(/\n\n+/);
  const chunks: string[] = [];
  let cur = "";
  for (const p of paras) {
    if ((cur + "\n\n" + p).length > size && cur) {
      chunks.push(cur);
      cur = cur.slice(-overlap) + "\n\n" + p;
    } else {
      cur = cur ? cur + "\n\n" + p : p;
    }
    while (cur.length > size * 1.5) {
      chunks.push(cur.slice(0, size));
      cur = cur.slice(size - overlap);
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

export type Doc = { sourceId: string; title: string; type: string; url: string | null; i: number; text: string; toks: string[] };
export type Hit = Omit<Doc, "toks"> & { score: number };

const sourceText = (s: SourceRow) => (s.type === "qa" ? `Q: ${s.question}\nA: ${s.answer}` : s.content || "");

function docsFor(s: SourceRow): Doc[] {
  const docs: Doc[] = [];
  if (s.type === "crawl" && s.pages?.length) {
    // Each crawled page is its own citation.
    for (const p of s.pages) chunkText(p.text || "").forEach((text, i) => docs.push({ sourceId: `${s.id}:${p.url}`, title: p.title || p.url, type: "url", url: p.url, i, text, toks: tokenize((p.title || "") + " " + text) }));
  } else {
    // Q&A pairs stay whole so the exact answer is never split.
    const parts = s.type === "qa" ? [sourceText(s)] : chunkText(sourceText(s));
    parts.forEach((text, i) => docs.push({ sourceId: s.id, title: s.title, type: s.type, url: s.url, i, text, toks: tokenize(s.title + " " + text) }));
  }
  return docs;
}

type Index = { key: string; docs: Doc[]; avgdl: number; df: Map<string, number>; tfs: Map<string, number>[] };
const g = globalThis as unknown as { __beyondIdx?: Map<string, Index> };
const cache = (g.__beyondIdx ||= new Map());

function buildIndex(sources: SourceRow[], key: string): Index {
  const docs = sources.filter((s) => s.enabled !== false).flatMap(docsFor);
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d.toks)) df.set(t, (df.get(t) || 0) + 1);
  const tfs = docs.map((d) => { const tf = new Map<string, number>(); for (const t of d.toks) tf.set(t, (tf.get(t) || 0) + 1); return tf; });
  const avgdl = docs.length ? docs.reduce((n, d) => n + d.toks.length, 0) / docs.length : 0;
  return { key, docs, avgdl, df, tfs };
}

async function indexFor(agent: Agent): Promise<Index> {
  // Virtual agents (suggestion tests) carry their own in-memory sources.
  if (agent._virtual) return buildIndex((await withSources(agent)).sources, "virtual");
  const key = `${agent.knowledgeVersion}`;
  const hit = cache.get(agent.id);
  if (hit?.key === key) return hit;
  const idx = buildIndex((await withSources(agent)).sources, key);
  cache.set(agent.id, idx);
  if (cache.size > 500) cache.delete(cache.keys().next().value!);
  return idx;
}
export const forgetIndex = (agentId: string) => cache.delete(agentId);

/** `before` is what the customer asked just before: it helps with "and for shoes?", but the more the new question says, the less it counts. */
export async function search(agent: Agent, query: string, k = 5, before = ""): Promise<Hit[]> {
  const idx = await indexFor(agent);
  const words = new Set(tokenize(query)), q = [...new Set([...words, ...tokenize(before)])];
  if (!idx.docs.length || !q.length) return [];
  const N = idx.docs.length;
  const k1 = 1.4, b = 0.75;
  const scored = idx.docs.map((d, n) => {
    const tf = idx.tfs[n];
    let score = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const df = idx.df.get(t)!;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      score += (words.has(t) ? 1 : words.size ? 0.5 / words.size : 1) * idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.toks.length) / idx.avgdl)));
    }
    if (d.type === "qa") score *= 1.25; // curated answers win ties
    return { d, score };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b2) => b2.score - a.score)
    .slice(0, k)
    .map(({ d: { toks: _t, ...rest }, score }) => ({ ...rest, score }));
}
