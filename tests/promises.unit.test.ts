import { describe, expect, it } from "vitest";
import { findPromises } from "@/server/promises";
import { fromLocal, parseDue, toLocal } from "@/server/time";
import { openSlots, calendarConfig } from "@/server/integrations/calendar";
import { yesNo } from "@/server/engine";

const at = new Date("2026-12-22T10:00:00Z"); // a Tuesday
const due = (s: string, tz = "UTC") => parseDue(s, at, tz)?.toISOString();

describe("deadlines", () => {
  it("reads spans, days and times", () => {
    expect(due("within 2 hours")).toBe("2026-12-22T12:00:00.000Z");
    expect(due("in the next 30 minutes")).toBe("2026-12-22T10:30:00.000Z");
    expect(due("within 3 to 5 business days")).toBe("2026-12-29T18:00:00.000Z");
    expect(due("tomorrow at 5pm")).toBe("2026-12-23T17:00:00.000Z");
    expect(due("by Friday")).toBe("2026-12-25T18:00:00.000Z");
    expect(due("by the end of the day")).toBe("2026-12-22T18:00:00.000Z");
    expect(due("next week")).toBe("2027-01-01T18:00:00.000Z");
    expect(due("tomorrow at 9am", "Asia/Kolkata")).toBe("2026-12-23T03:30:00.000Z");
    expect(due("we value your feedback")).toBeUndefined();
  });
  it("survives daylight saving changes", () => {
    const t = fromLocal(2027, 3, 14, 12, 0, "America/New_York");
    expect(t.toISOString()).toBe("2027-03-14T16:00:00.000Z");
    expect(toLocal(t, "America/New_York")).toMatchObject({ h: 12, dow: 0 });
  });
});

describe("finding promises", () => {
  const find = (s: string) => findPromises(s, at, "UTC").map((p) => p.what);
  it("catches real commitments", () => {
    expect(find("Sorry about that! I'll refund the $49 within 2 business days.")).toEqual(["Refund the $49"]);
    expect(find("I'll send a new handle to the address on file by Friday.")).toEqual(["Send a new handle to the address on file"]);
    expect(find("I'll call you tomorrow.")).toEqual(["Call you"]);
    expect(find("I'll refund $148 to your card by tomorrow at 5 pm.")).toEqual(["Refund $148 to your card"]);
    expect(find("Our team will get back to you by tomorrow.")).toHaveLength(1);
    expect(find("You'll receive a replacement by Friday.")).toHaveLength(1);
    expect(find("We’ll look into this and update you shortly.")).toHaveLength(1);
  });
  it("ignores policies, conditions, questions and instructions", () => {
    for (const s of ["Refunds usually take 5 days.", "If it isn't there by Friday, we'll send another.", "Shall we call you tomorrow?", "You will need to reset it within 24 hours.", "We won't charge you tomorrow.", "Orders ship within 2 days.", "I'll be happy to help!"]) expect(find(s), s).toEqual([]);
  });
});

describe("meeting slots", () => {
  const cfg = calendarConfig({ durationMinutes: 30, minNoticeHours: 0, windowDays: 1, bufferMinutes: 15 });
  const hours = { tue: [["10:00", "12:00"]] as [string, string][] };
  it("respects hours, busy time and buffers", () => {
    const busy = [{ start: Date.parse("2026-12-22T11:00:00Z"), end: Date.parse("2026-12-22T11:15:00Z") }];
    expect(openSlots(cfg, hours, "UTC", busy, at.getTime()).map((t) => new Date(t).toISOString().slice(11, 16))).toEqual(["10:00", "11:30"]);
  });
});

it("understands yes and no", () => {
  for (const s of ["Yes", "yes please", "OK!", "👍", "haan"]) expect(yesNo(s), s).toBe(true);
  for (const s of ["no", "Cancel", "stop."]) expect(yesNo(s), s).toBe(false);
  for (const s of ["yes but change the size", "no idea what this is", "hello"]) expect(yesNo(s), s).toBe(null);
});
