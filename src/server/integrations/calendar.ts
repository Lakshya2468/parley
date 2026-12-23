// Google Calendar + Meet as agent tools: find free times, book with a Meet link, move and cancel.
import crypto from "node:crypto";
import { and, desc, eq, gt, or } from "drizzle-orm";
import { db, T, getWorkspace, type Conversation, type Workspace } from "../repo";
import { emit } from "../platform";
import { rateLimit, releaseLimit } from "../limits";
import { mergeClaimed } from "../helpdesk";
import { newId, now } from "../util";
import { DAYS, fromLocal, toLocal, validTz } from "../time";
import { gapi, getConnection, type Connection } from "./google";
import type { Tool, ToolCtx } from "../actions";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const int = (v: unknown, dflt: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(Number(v === "" || v == null ? dflt : v)) || 0));
export const calendarConfig = (c: Record<string, any>) => ({
  calendarId: String(c.calendarId || "primary"), title: String(c.title || "Meeting"), minutes: int(c.durationMinutes, 30, 10, 480), buffer: int(c.bufferMinutes, 0, 0, 240),
  notice: int(c.minNoticeHours, 2, 0, 336), days: int(c.windowDays, 14, 1, 60), meet: c.meet !== false,
});
type Cfg = ReturnType<typeof calendarConfig>;
type Busy = { start: number; end: number };

const WEEKDAYS: Record<string, [string, string][]> = { mon: [["09:00", "17:00"]], tue: [["09:00", "17:00"]], wed: [["09:00", "17:00"]], thu: [["09:00", "17:00"]], fri: [["09:00", "17:00"]], sat: [], sun: [] };

/** Every bookable start time: inside business hours, outside busy time (plus buffer), after the notice period. */
export function openSlots(cfg: Cfg, hours: Record<string, [string, string][]>, tz: string, busy: Busy[], from = Date.now(), date?: string) {
  const out: number[] = [];
  const today = toLocal(new Date(from), tz);
  const earliest = from + cfg.notice * 3600_000;
  for (let i = 0; i <= cfg.days; i++) {
    const noon = toLocal(fromLocal(today.y, today.m, today.d + i, 12, 0, tz), tz);
    if (date && `${noon.y}-${String(noon.m).padStart(2, "0")}-${String(noon.d).padStart(2, "0")}` !== date) continue;
    for (const [open, close] of hours[DAYS[noon.dow]] || []) {
      const [oh, om] = open.split(":").map(Number), [ch, cm] = close.split(":").map(Number);
      const end = fromLocal(noon.y, noon.m, noon.d, ch, cm, tz).getTime();
      for (let t = fromLocal(noon.y, noon.m, noon.d, oh, om, tz).getTime(); t + cfg.minutes * 60_000 <= end; t += Math.min(cfg.minutes, 60) * 60_000) {
        if (t < earliest) continue;
        const a = t - cfg.buffer * 60_000, b = t + (cfg.minutes + cfg.buffer) * 60_000;
        if (!busy.some((x) => a < x.end && b > x.start)) out.push(t);
      }
    }
  }
  return out;
}

async function busyTimes(conn: Connection, cfg: Cfg, ignoreEvent?: { start: string; end: string }): Promise<Busy[]> {
  const d = await gapi(conn, "/calendar/v3/freeBusy", { method: "POST", body: { timeMin: now(), timeMax: new Date(Date.now() + (cfg.days + 1) * 864e5).toISOString(), items: [{ id: cfg.calendarId }] } });
  const cal = d.calendars?.[cfg.calendarId] || (Object.values(d.calendars || {})[0] as any);
  if (cal?.errors?.length) throw new Error("That calendar can't be read. Pick another one in the action's settings.");
  return (cal?.busy || []).map((b: any) => ({ start: Date.parse(b.start), end: Date.parse(b.end) }))
    // Moving a meeting: its own current slot doesn't count as busy.
    .filter((b: Busy) => !(ignoreEvent && b.start === Date.parse(ignoreEvent.start) && b.end === Date.parse(ignoreEvent.end)));
}

const hoursOf = (ws: Workspace | null) => ({ hours: ws?.schedule?.enabled ? ws.schedule.days : WEEKDAYS, tz: validTz(ws?.schedule?.timezone) || "UTC" });
const label = (t: number | string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(t));

async function setup(c: Record<string, any>, ctx: ToolCtx) {
  const conn = await getConnection(String(c.connectionId), ctx.agent.workspaceId);
  if (!conn) throw new Error("The Google account was disconnected. Offer to connect the customer with a human instead.");
  return { conn, cfg: calendarConfig(c), ws: ctx.workspace || (await getWorkspace(ctx.agent.workspaceId)) };
}

/** Bookings this customer may change: made in this conversation, or under their verified email. */
async function ownBookings(conv: Conversation) {
  const B = T.bookings;
  const mine = conv.contact?.emailVerified && conv.contact.email ? or(eq(B.conversationId, conv.id), eq(B.email, conv.contact.email.toLowerCase())) : eq(B.conversationId, conv.id);
  return db().select().from(B).where(and(eq(B.workspaceId, conv.workspaceId), eq(B.status, "booked"), gt(B.endAt, now()), mine)).orderBy(desc(B.createdAt)).limit(5);
}

/** Hold a slot while booking so two customers can't take it at once. */
async function withSlot<R>(conn: Connection, cfg: Cfg, start: number, run: () => Promise<R>): Promise<R | { error: string }> {
  const key = `slot:${conn.id}:${cfg.calendarId}`;
  for (let i = 0; !(await rateLimit(key, 1, 30_000)); i++) {
    if (i >= 20) return { error: "The calendar is busy right now. Try again in a moment." };
    await new Promise((r) => setTimeout(r, 300));
  }
  try { return await run(); } finally { await releaseLimit(key); }
}

export function calendarTools(c: Record<string, any>, when: string): Tool[] {
  const tzParam = { type: "string", description: "The customer's IANA time zone if known, e.g. Asia/Kolkata. Leave out if unknown." };
  return [
    {
      name: "calendar_find_times",
      description: `Look up real open times for a meeting and show them to the customer. Always call this before booking; never suggest a time it didn't return.${when}`,
      parameters: { type: "object", properties: { date: { type: "string", description: "Only this day, YYYY-MM-DD (business time zone). Leave out for the next open times." }, timezone: tzParam } },
      run: async (args, ctx) => {
        const { conn, cfg, ws } = await setup(c, ctx);
        const { hours, tz } = hoursOf(ws);
        const show = validTz(args.timezone) || tz;
        const all = openSlots(cfg, hours, tz, await busyTimes(conn, cfg), Date.now(), /^\d{4}-\d\d-\d\d$/.test(args.date || "") ? args.date : undefined);
        if (!all.length) return { times: [], note: args.date ? "Nothing is free that day. Call again without a date for the next open times." : "No open times. Offer to connect the customer with a human." };
        const perDay = new Map<string, number>();
        const pick = all.filter((t) => { const d = new Date(t).toLocaleDateString("en-US", { timeZone: tz }); const n = perDay.get(d) || 0; perDay.set(d, n + 1); return args.date || n < 2; }).slice(0, 6);
        ctx.ui({ type: "buttons", title: `Pick a time for your ${cfg.minutes}-minute ${cfg.meet ? "video call" : "meeting"}`, text: `Times shown in ${show.replace(/_/g, " ")}`, buttons: pick.map((t) => ({ label: label(t, show) })) });
        return { timezone: show, times: pick.map((t) => ({ start: new Date(t).toISOString(), label: label(t, show) })), note: "Shown as buttons. When the customer picks one, make sure you have their name and email, then call calendar_book with that exact start value." };
      },
    },
    {
      name: "calendar_book",
      description: `Book a time the customer chose from calendar_find_times. Google emails them the invitation${c.meet !== false ? " with a Google Meet link" : ""}.`,
      parameters: { type: "object", properties: { start: { type: "string", description: "The exact start value returned by calendar_find_times." }, email: { type: "string" }, name: { type: "string" }, topic: { type: "string" }, timezone: tzParam }, required: ["start", "email"] },
      run: async (args, ctx) => {
        const start = Date.parse(args.start);
        const email = String(args.email || "").trim().toLowerCase();
        if (!EMAIL.test(email)) return { error: "Ask the customer for a valid email address first." };
        if (!start) return { error: "Use a start value returned by calendar_find_times." };
        if (ctx.test) return { simulated: true, start: args.start };
        const { conn, cfg, ws } = await setup(c, ctx);
        const { hours, tz } = hoursOf(ws);
        const show = validTz(args.timezone) || tz;
        return withSlot(conn, cfg, start, async () => {
          if (!openSlots(cfg, hours, tz, await busyTimes(conn, cfg)).includes(start)) return { error: "That time isn't available any more. Call calendar_find_times and offer the new times." };
          const end = new Date(start + cfg.minutes * 60_000).toISOString();
          const ev = await gapi(conn, `/calendar/v3/calendars/${encodeURIComponent(cfg.calendarId)}/events?conferenceDataVersion=1&sendUpdates=all`, {
            method: "POST", body: {
              summary: `${cfg.title}${args.name ? `: ${String(args.name).slice(0, 80)}` : ""}`,
              description: `${args.topic ? `${String(args.topic).slice(0, 1000)}\n\n` : ""}Booked by ${ctx.agent.appearance.displayName}. Conversation ${ctx.conv.id}`,
              start: { dateTime: new Date(start).toISOString(), timeZone: tz }, end: { dateTime: end, timeZone: tz },
              attendees: [{ email, displayName: args.name ? String(args.name).slice(0, 80) : undefined }],
              ...(cfg.meet ? { conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } } } : {}),
            },
          });
          const row = {
            id: newId("bkg"), workspaceId: ctx.agent.workspaceId, agentId: ctx.agent.id, conversationId: ctx.conv.id, connectionId: conn.id, calendarId: cfg.calendarId, eventId: String(ev.id), title: cfg.title,
            startAt: new Date(start).toISOString(), endAt: end, name: args.name ? String(args.name).slice(0, 80) : null, email, meetUrl: ev.hangoutLink || null, eventUrl: ev.htmlLink || null, status: "booked", createdAt: now(),
          };
          await db().insert(T.bookings).values(row);
          const { patchConv } = await import("../repo");
          await patchConv(ctx.conv, { contact: mergeClaimed(ctx.conv.contact, { name: args.name, email }) });
          emit(ctx.agent.workspaceId, "meeting.booked", { ...row, change: "booked" });
          ctx.ui({ type: "card", title: `Booked: ${label(start, show)}`, text: `${cfg.minutes} minutes · ${show.replace(/_/g, " ")} · invitation sent to ${email}`, ...(row.meetUrl ? { buttons: [{ label: "Join with Google Meet", url: row.meetUrl }] } : {}) });
          return { booked: true, when: label(start, show), timezone: show, meetLink: row.meetUrl, invitationSentTo: email };
        });
      },
    },
    {
      name: "calendar_change",
      description: "Move or cancel a meeting this customer booked earlier. To move it, call calendar_find_times first and pass the new start.",
      parameters: { type: "object", properties: { action: { type: "string", enum: ["move", "cancel"] }, start: { type: "string", description: "For move: the new start value from calendar_find_times." }, timezone: tzParam }, required: ["action"] },
      run: async (args, ctx) => {
        if (ctx.test) return { simulated: true };
        const [b] = await ownBookings(ctx.conv);
        if (!b) return { error: "No upcoming meeting was booked in this conversation, so it can't be changed here. Offer a human." };
        const { conn, cfg, ws } = await setup(c, ctx);
        const { hours, tz } = hoursOf(ws);
        const show = validTz(args.timezone) || tz;
        const path = `/calendar/v3/calendars/${encodeURIComponent(b.calendarId)}/events/${encodeURIComponent(b.eventId)}?sendUpdates=all`;
        if (args.action === "cancel") {
          await gapi(conn, path, { method: "DELETE" }).catch((e) => { if (![404, 410].includes(e.status)) throw e; });
          await db().update(T.bookings).set({ status: "cancelled" }).where(eq(T.bookings.id, b.id));
          emit(b.workspaceId, "meeting.booked", { ...b, status: "cancelled", change: "cancelled" });
          return { cancelled: true, was: label(b.startAt, show) };
        }
        const start = Date.parse(args.start || "");
        if (!start) return { error: "Call calendar_find_times and pass the new start value." };
        return withSlot(conn, cfg, start, async () => {
          if (!openSlots(cfg, hours, tz, await busyTimes(conn, cfg, { start: b.startAt, end: b.endAt })).includes(start)) return { error: "That time isn't available. Offer the times from calendar_find_times." };
          const startAt = new Date(start).toISOString(), endAt = new Date(start + cfg.minutes * 60_000).toISOString();
          await gapi(conn, path, { method: "PATCH", body: { start: { dateTime: startAt, timeZone: tz }, end: { dateTime: endAt, timeZone: tz } } });
          await db().update(T.bookings).set({ startAt, endAt }).where(eq(T.bookings.id, b.id));
          emit(b.workspaceId, "meeting.booked", { ...b, startAt, endAt, change: "moved" });
          return { moved: true, when: label(start, show), timezone: show, meetLink: b.meetUrl };
        });
      },
    },
  ];
}
