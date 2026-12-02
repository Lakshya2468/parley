// Background jobs: email polling, data retention, scheduled audits, knowledge refresh.
import * as S from "./store.js";
import * as AI from "./ai/index.js";
import { pollAll } from "./channels/email.js";
import { audit as runAudit } from "./backstage.js";
import { fetchPage, crawl } from "./knowledge.js";

const HOUR = 3600_000;

export function start() {
  setInterval(() => pollAll().catch(() => {}), Number(process.env.EMAIL_POLL_MS || 60_000));
  setInterval(() => hourly().catch((e) => console.warn("[parley] hourly job:", e.message)), HOUR);
  setTimeout(() => hourly().catch(() => {}), 30_000);
}

async function hourly() {
  // Data retention.
  for (const ws of S.all("workspaces")) {
    const days = Number(ws.privacy?.retentionDays || 0);
    if (days > 0) {
      const cutoff = Date.now() - days * 864e5;
      const n = S.remove("conversations", (c) => c.workspaceId === ws.id && new Date(c.updatedAt) < cutoff);
      if (n) console.log(`[parley] retention: removed ${n} conversations in ${ws.name}`);
    }
  }
  // Daily audits (only when an AI provider is configured).
  if (AI.status(null).live) {
    for (const ws of S.all("workspaces")) {
      if (ws.auditsEnabled === false) continue;
      if (ws.lastAuditAt && Date.now() - new Date(ws.lastAuditAt) < 24 * HOUR) continue;
      await runAudit(ws).catch(() => {});
    }
  }
  // Scheduled knowledge refresh.
  for (const agent of S.all("agents")) {
    for (const s of agent.sources) {
      if (!["url", "crawl"].includes(s.type) || !s.refresh || s.refresh === "never") continue;
      const every = s.refresh === "daily" ? 24 * HOUR : 7 * 24 * HOUR;
      if (s.refreshedAt && Date.now() - new Date(s.refreshedAt) < every) continue;
      await refreshSource(agent, s).catch((e) => { s.refreshError = e.message; });
    }
  }
  S.touch();
}

export async function refreshSource(agent, s) {
  if (s.type === "url") {
    const p = await fetchPage(s.url);
    s.content = p.text; s.chars = p.text.length;
  } else if (s.type === "crawl") {
    const pages = await crawl(s.url, { maxPages: s.maxPages || 30, include: s.include, exclude: s.exclude });
    s.pages = pages;
    s.chars = pages.reduce((n, p) => n + p.text.length, 0);
  }
  s.refreshedAt = S.now();
  s.refreshError = null;
  S.touch();
}
