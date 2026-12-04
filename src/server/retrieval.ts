// Knowledge retrieval: chunk every source, score chunks against the question with BM25,
// return the best few. Chunks are cached per agent until its knowledge version changes.
import { withSources, type Agent, type SourceRow } from "./repo";

const STOP = new Set(
  "a an and are as at be but by can do does for from has have how i if in is it its me my of on or our so that the their them there this to was we what when where which who why will with you your".split(" "),
);

export function tokenize(text: string) {
  return (text.toLowerCase().normalize("NFKD").match(/[\p{L}\p{N}]+/gu) || [])
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem);
}

function stem(t: string) {
  if (t.length > 4 && t.endsWith("ies")) return t.slice(0, -3) + "y";
  if (t.length > 4 && t.endsWith("ing")) return t.slice(0, -3);
  if (t.length > 3 && t.endsWith("es")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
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
const g = globalThis as unknown as { __parleyIdx?: Map<string, Index> };
const cache = (g.__parleyIdx ||= new Map());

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

export async function search(agent: Agent, query: string, k = 5): Promise<Hit[]> {
  const idx = await indexFor(agent);
  const q = [...new Set(tokenize(query))];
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
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.toks.length) / idx.avgdl)));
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
