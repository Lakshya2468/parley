// Document store with named collections, kept in memory and persisted to:
//  • SQLite (default, built into Node 22.5+): only changed records are written, in WAL mode
//  • a single JSON file (PARLEY_STORE=json): simplest, fine for small installs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const DATA_DIR = process.env.PARLEY_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const JSON_FILE = path.join(DATA_DIR, "db.json");
const SQLITE_FILE = path.join(DATA_DIR, "parley.db");

const COLLECTIONS = [
  "users", "sessions", "workspaces", "members", "invites", "agents", "conversations", "leads",
  "apiKeys", "webhooks", "deliveries", "audit", "testRuns", "suggestions", "usage",
];
// Id prefix → collection, so touch(doc) knows where a document lives.
const PREFIX = { usr: "users", ses: "sessions", wsp: "workspaces", mem: "members", inv: "invites", agt: "agents", cnv: "conversations", led: "leads", key: "apiKeys", whk: "webhooks", dlv: "deliveries", aud: "audit", run: "testRuns", sug: "suggestions", use: "usage" };

let db = {};
let backend = "json";
let sql = null;
const dirty = new Map();   // collection -> Set(id)
const deleted = new Map(); // collection -> Set(id)
const hashes = new Map();  // "col:id" -> hash of last written JSON
let fullScan = false;
let fastTimer = null, slowTimer = null;

const hash = (s) => crypto.createHash("md5").update(s).digest("base64");
const mark = (map, c, id) => { if (!map.has(c)) map.set(c, new Set()); map.get(c).add(id); };

export function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const want = (process.env.PARLEY_STORE || "sqlite").toLowerCase();
  if (want === "sqlite") {
    try {
      const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
      sql = new DatabaseSync(SQLITE_FILE);
      sql.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (col, id));");
      backend = "sqlite";
    } catch (e) {
      console.warn("[parley] SQLite unavailable, using JSON storage:", e.message);
    }
  }
  for (const c of COLLECTIONS) db[c] = [];

  if (backend === "sqlite") {
    const count = sql.prepare("SELECT COUNT(*) AS n FROM docs").get().n;
    if (!count && fs.existsSync(JSON_FILE)) {
      // One-time migration from the JSON file.
      const old = JSON.parse(fs.readFileSync(JSON_FILE, "utf8"));
      const ins = sql.prepare("INSERT OR REPLACE INTO docs (col, id, data) VALUES (?, ?, ?)");
      sql.exec("BEGIN");
      let n = 0;
      for (const c of COLLECTIONS) for (const d of old[c] || []) { if (d?.id) { ins.run(c, d.id, JSON.stringify(d)); n++; } }
      sql.exec("COMMIT");
      fs.renameSync(JSON_FILE, JSON_FILE + ".migrated");
      console.log(`[parley] migrated ${n} records from db.json to SQLite (backup: db.json.migrated)`);
    }
    for (const row of sql.prepare("SELECT col, id, data FROM docs").iterate()) {
      if (!db[row.col]) continue;
      db[row.col].push(JSON.parse(row.data));
      hashes.set(`${row.col}:${row.id}`, hash(row.data));
    }
    // Keep insertion order stable (ids are random, so sort by creation time when present).
    for (const c of COLLECTIONS) db[c].sort((a, b) => String(a.createdAt || a.at || "").localeCompare(String(b.createdAt || b.at || "")));
  } else if (fs.existsSync(JSON_FILE)) {
    const old = JSON.parse(fs.readFileSync(JSON_FILE, "utf8"));
    for (const c of COLLECTIONS) db[c] = old[c] || [];
  }
  return db;
}

export const storageInfo = () => ({ backend, file: backend === "sqlite" ? SQLITE_FILE : JSON_FILE });

// ---------- persistence ----------
function schedule(full) {
  if (backend === "json") { clearTimeout(fastTimer); fastTimer = setTimeout(() => { fastTimer = null; flush(true); }, 40); return; }
  if (full) {
    fullScan = true;
    if (!slowTimer) slowTimer = setTimeout(() => { slowTimer = null; flush(true); }, 800); // full diff: batched
  }
  if (!fastTimer) fastTimer = setTimeout(() => { fastTimer = null; flush(false); }, 40); // known changes: quickly
}

/** Write pending changes. full=true also diffs every record (after anonymous touch() calls). */
export function flush(full = true) {
  if (backend === "json") {
    const tmp = JSON_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, JSON_FILE);
    return;
  }
  const up = sql.prepare("INSERT OR REPLACE INTO docs (col, id, data) VALUES (?, ?, ?)");
  const del = sql.prepare("DELETE FROM docs WHERE col = ? AND id = ?");
  const write = (c, d) => {
    const s = JSON.stringify(d), h = hash(s), k = `${c}:${d.id}`;
    if (hashes.get(k) === h) return;
    up.run(c, d.id, s);
    hashes.set(k, h);
  };
  const scan = full && fullScan;
  sql.exec("BEGIN");
  try {
    for (const [c, ids] of deleted) for (const id of ids) { del.run(c, id); hashes.delete(`${c}:${id}`); }
    if (scan) for (const c of COLLECTIONS) for (const d of db[c]) { if (d?.id) write(c, d); }
    else for (const [c, ids] of dirty) for (const id of ids) { const d = db[c].find((x) => x.id === id); if (d) write(c, d); }
    sql.exec("COMMIT");
  } catch (e) {
    try { sql.exec("ROLLBACK"); } catch {}
    throw e;
  }
  deleted.clear();
  dirty.clear();
  if (scan) fullScan = false;
}

process.on("exit", () => { try { fullScan = true; flush(true); } catch {} });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => process.exit(0));

// ---------- API ----------
export const newId = (prefix, bytes = 6) => `${prefix}_${crypto.randomBytes(bytes).toString("hex")}`;
export const now = () => new Date().toISOString();

export const all = (c) => db[c];
export const find = (c, pred) => db[c].filter(pred);
export const one = (c, pred) => db[c].find(pred) || null;
export const get = (c, id) => db[c].find((x) => x.id === id) || null;

export function insert(c, doc) {
  db[c].push(doc);
  mark(dirty, c, doc.id);
  schedule(false);
  return doc;
}
export function update(c, id, patch) {
  const d = get(c, id);
  if (!d) return null;
  Object.assign(d, typeof patch === "function" ? patch(d) || {} : patch);
  mark(dirty, c, id);
  schedule(false);
  return d;
}
export function remove(c, pred) {
  const gone = db[c].filter(pred);
  if (!gone.length) return 0;
  db[c] = db[c].filter((x) => !pred(x));
  for (const d of gone) mark(deleted, c, d.id);
  schedule(false);
  return gone.length;
}

/** Persist in-place changes. Pass the changed document(s) when you know them (cheap); without, everything is diffed. */
export function touch(...docs) {
  const known = docs.filter((d) => d?.id && PREFIX[d.id.split("_")[0]]);
  if (!docs.length || known.length !== docs.length) return schedule(true);
  for (const d of known) mark(dirty, PREFIX[d.id.split("_")[0]], d.id);
  schedule(false);
}

// Cap a log-style collection so storage doesn't grow forever.
export function cap(c, max) {
  if (db[c].length > max) {
    const drop = db[c].slice(0, db[c].length - max);
    db[c] = db[c].slice(-max);
    for (const d of drop) mark(deleted, c, d.id);
    schedule(false);
  }
}
