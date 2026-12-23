// Time zone arithmetic without a date library.
export const validTz = (tz: unknown) => { try { if (tz) { new Intl.DateTimeFormat("en-US", { timeZone: String(tz) }); return String(tz); } } catch {} return null; };

export type Local = { y: number; m: number; d: number; h: number; min: number; dow: number };
export const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

const cache = new Map<string, Intl.DateTimeFormat>();
function parts(at: Date, tz: string) {
  let f = cache.get(tz);
  if (!f) cache.set(tz, (f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
  return Object.fromEntries(f.formatToParts(at).map((p) => [p.type, Number(p.value)]));
}
/** The wall-clock time in `tz`. */
export function toLocal(at: Date, tz: string): Local {
  const p = parts(at, tz);
  return { y: p.year, m: p.month, d: p.day, h: p.hour, min: p.minute, dow: new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() };
}
/** The instant when clocks in `tz` show this date and time (days and hours may overflow). */
export function fromLocal(y: number, m: number, d: number, h: number, min: number, tz: string) {
  const want = Date.UTC(y, m - 1, d, h, min);
  let t = want;
  for (let i = 0; i < 2; i++) { // twice, so it settles across daylight-saving changes
    const p = parts(new Date(t), tz);
    t += want - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return new Date(t);
}

const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, couple: 2, few: 3 };
const num = (s: string) => WORDS[s.toLowerCase()] ?? Number(s);
const N = "(?:\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|couple|few)";
const SPAN = new RegExp(`\\b(?:within|in|under|next|takes?|about)\\s+(?:the\\s+)?(?:next\\s+)?(?:a\\s+)?(${N})(?:\\s+of)?(?:\\s*(?:-|–|to|or)\\s*(${N}))?\\s+(business |working )?(minute|min|hour|hr|day|week)s?\\b`, "i");
const WEEKDAY = /\b(?:(next)\s+)?(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?\b/i;
const CLOCK = /\b(?:by|at|before|around)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\b(?:by|at|before)\s+(noon)\b/i;

/** Reads a deadline such as "within 2 business days", "by Friday" or "tomorrow at 5pm". Null when there isn't one. */
export function parseDue(text: string, from: Date, tz: string): Date | null {
  const span = text.match(SPAN);
  if (span) {
    const n = num(span[2] || span[1]), unit = span[4].toLowerCase();
    if (unit.startsWith("min")) return new Date(from.getTime() + n * 60_000);
    if (unit.startsWith("h")) return new Date(from.getTime() + n * 3600_000);
    const l = toLocal(from, tz);
    if (!span[3]) return fromLocal(l.y, l.m, l.d + (unit === "week" ? n * 7 : n), l.h, l.min, tz);
    let add = 0;
    for (let left = unit === "week" ? n * 5 : n; left > 0;) { add++; if (![0, 6].includes((l.dow + add) % 7)) left--; }
    return fromLocal(l.y, l.m, l.d + add, 18, 0, tz);
  }
  const l = toLocal(from, tz);
  const c = text.match(CLOCK);
  const h = c ? (c[4] ? 12 : (Number(c[1]) % 12) + (/pm/i.test(c[3]) ? 12 : 0)) : 18;
  const min = c?.[2] ? Number(c[2]) : 0;
  const on = (days: number) => fromLocal(l.y, l.m, l.d + days, h, min, tz);
  if (/\btomorrow\b/i.test(text)) return on(1);
  const day = text.match(WEEKDAY);
  if (day && /\b(?:by|on|before|until|this|next)\s+(?:next\s+|this\s+)?\w+/i.test(text)) {
    const target = DAYS.findIndex((x) => day[2].toLowerCase().startsWith(x));
    return on(((target - l.dow + 7) % 7 || 7));
  }
  if (/\b(?:end of (?:the |this )?week|this week)\b/i.test(text)) return on((5 - l.dow + 7) % 7);
  if (/\bnext week\b/i.test(text)) return on(((5 - l.dow + 7) % 7) + 7);
  if (c || /\b(?:today|tonight|this (?:afternoon|evening)|end of (?:the )?day|eod)\b/i.test(text)) { const t = on(0); return t > from ? t : c ? on(1) : fromLocal(l.y, l.m, l.d, 23, 59, tz); }
  return null;
}
