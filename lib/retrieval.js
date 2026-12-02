// Knowledge retrieval: chunk every source, score chunks against the
// question with BM25, return the best few. No vector DB needed to start.

const STOP = new Set(
  "a an and are as at be but by can do does for from has have how i if in is it its me my of on or our so that the their them there this to was we what when where which who why will with you your".split(" ")
);

export function tokenize(text) {
  return (text.toLowerCase().normalize("NFKD").match(/[\p{L}\p{N}]+/gu) || [])
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map(stem);
}

function stem(t) {
  if (t.length > 4 && t.endsWith("ies")) return t.slice(0, -3) + "y";
  if (t.length > 4 && t.endsWith("ing")) return t.slice(0, -3);
  if (t.length > 3 && t.endsWith("es")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

export function chunkText(text, size = 900, overlap = 150) {
  const clean = text.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length <= size) return clean ? [clean] : [];
  const paras = clean.split(/\n\n+/);
  const chunks = [];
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

function sourceText(s) {
  if (s.type === "qa") return `Q: ${s.question}\nA: ${s.answer}`;
  return s.content || "";
}

// Chunks + tokens per source, cached until the source changes.
const cache = new Map();
function docsFor(s) {
  const key = `${s.id}:${s.chars}:${s.refreshedAt || ""}:${s.question || ""}:${(s.answer || "").length}`;
  let d = cache.get(s.id);
  if (d?.key === key) return d.docs;
  const docs = [];
  if (s.type === "crawl" && s.pages?.length) {
    // Each crawled page is its own citation.
    for (const p of s.pages) chunkText(p.text || "").forEach((text, i) => docs.push({ sourceId: `${s.id}:${p.url}`, title: p.title || p.url, type: "url", url: p.url, i, text, toks: tokenize((p.title || "") + " " + text) }));
  } else {
    // Q&A pairs stay whole so the exact answer is never split.
    const parts = s.type === "qa" ? [sourceText(s)] : chunkText(sourceText(s));
    parts.forEach((text, i) => docs.push({ sourceId: s.id, title: s.title, type: s.type, url: s.url, i, text, toks: tokenize(s.title + " " + text) }));
  }
  cache.set(s.id, { key, docs });
  return docs;
}

export function search(agent, query, k = 5) {
  const docs = agent.sources.filter((s) => s.enabled !== false).flatMap(docsFor);
  const q = [...new Set(tokenize(query))];
  if (!docs.length || !q.length) return [];

  const N = docs.length;
  const avgdl = docs.reduce((n, d) => n + d.toks.length, 0) / N;
  const df = new Map();
  for (const d of docs) for (const t of new Set(d.toks)) df.set(t, (df.get(t) || 0) + 1);
  const k1 = 1.4, b = 0.75;

  const scored = docs.map((d) => {
    const tf = new Map();
    for (const t of d.toks) tf.set(t, (tf.get(t) || 0) + 1);
    let score = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const idf = Math.log(1 + (N - df.get(t) + 0.5) / (df.get(t) + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.toks.length) / avgdl)));
    }
    if (d.type === "qa") score *= 1.25; // curated answers win ties
    return { ...d, score };
  });

  return scored
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ toks, ...rest }) => rest);
}
