import { describe, expect, it } from "vitest";

import { clock, dayName, dayStart, daysAgo, distance, duration, hourName, percent, sinceText } from "../src/format";
import type { HomeAssistant } from "../src/hass";

const viewer = (language: string, more: Record<string, unknown> = {}, length = "km"): HomeAssistant =>
    ({
        states: {},
        locale: { language, ...more },
        config: { time_zone: "America/New_York", unit_system: { length } },
    }) as unknown as HomeAssistant;
const fi = viewer("fi");
const en = viewer("en-GB");
/** Local time in the tests' zone, Helsinki. */
const at = (day: number, hour: number, minute = 0, month = 5) => new Date(2026, month - 1, day, hour, minute).getTime() / 1000;
/** Intl puts spaces of its own between a number and its unit. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

describe("since when", () => {
    const now = at(14, 12);

    it("is a time today, with its day before that, and only a date from a week on", () => {
        expect(sinceText(at(14, 5, 52), true, now, fi)).toBe("klo 5.52 alkaen");
        expect(sinceText(at(13, 18, 53), true, now, fi)).toBe("eilen klo 18.53 alkaen");
        expect(sinceText(at(10, 12, 10), true, now, fi)).toBe("su klo 12.10 alkaen");
        expect(sinceText(at(7, 12, 10), true, now, fi)).toBe("7.5. alkaen");
        expect(sinceText(at(13, 18, 53), true, now, en)).toBe("since yesterday 18:53");
    });

    it("says so when it was before the history begins", () => {
        expect(sinceText(at(1, 0), false, now, fi)).toBe("jo ennen 1.5.");
    });
});

describe("a day", () => {
    it("starts at midnight, also when the clocks change during it", () => {
        expect(dayStart(at(14, 12), 0, undefined)).toBe(at(14, 0));
        // Finland's clocks go forward on 29 March 2026 and back on 25 October.
        expect(dayStart(at(29, 12, 0, 3), 0, undefined)).toBe(at(29, 0, 0, 3));
        expect(dayStart(at(30, 12, 0, 3), 0, undefined) - dayStart(at(30, 12, 0, 3), 1, undefined)).toBe(23 * 3600);
        expect(dayStart(at(26, 12, 0, 10), 0, undefined) - dayStart(at(26, 12, 0, 10), 1, undefined)).toBe(25 * 3600);
        expect(dayStart(at(29, 12, 0, 3), 0, undefined, 6)).toBe(at(29, 6, 0, 3));
    });

    it("is the server's when the viewer sees times in the server's zone", () => {
        const start = dayStart(at(14, 3), 0, "America/New_York");
        expect(new Date(start * 1000).toISOString()).toBe("2026-05-13T04:00:00.000Z");
        expect(clock(start, viewer("en-GB", { time_zone: "server" }))).toMatch(/^0?0:00$/);
    });

    it("is counted by midnights, not in full days", () => {
        expect(daysAgo(at(13, 23, 59), at(14, 0, 1), undefined)).toBe(1);
        expect(daysAgo(at(14, 0, 1), at(14, 23), undefined)).toBe(0);
    });

    it("has a name", () => {
        const now = at(14, 12);
        expect([dayName(at(14, 0), now, fi), dayName(at(13, 0), now, fi), dayName(at(9, 0), now, fi)]).toEqual([
            "Tänään",
            "Eilen",
            "la 9.5.",
        ]);
    });
});

describe("a time", () => {
    const evening = at(14, 18, 5);

    it("is on 12 or 24 hours by the language, or as chosen", () => {
        expect(plain(clock(evening, viewer("en-US")))).toBe("6:05 PM");
        expect(clock(evening, fi)).toBe("18.05");
        expect(clock(evening, viewer("en-US", { time_format: "24" }))).toBe("18:05");
        expect(plain(clock(evening, viewer("en-GB", { time_format: "12" })))).toBe("6:05 pm");
    });

    it("is on the browser's hours when those are chosen, whatever the language has", () => {
        const twelve = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12;
        const system = viewer(twelve ? "en-GB" : "en-US", { time_format: "system" });
        expect(plain(clock(evening, system))).toMatch(twelve ? /^6:05 pm$/ : /^18:05$/);
        expect(plain(hourName(18, evening, system))).toBe(twelve ? "6 pm" : "18");
    });
});

describe("the hours of the axis", () => {
    it("are numbers on 24 hours, and have their half of the day on 12", () => {
        expect(hourName(18, at(14, 18), fi)).toBe("18");
        expect(plain(hourName(18, at(14, 18), viewer("en-US")))).toBe("6 PM");
        expect(hourName(18, at(14, 18), viewer("en-US", { time_format: "24" }))).toBe("18");
    });
});

describe("a distance", () => {
    it("has a decimal under ten and none from there on", () => {
        expect(plain(distance(8_240, fi))).toBe("8,2 km");
        expect(plain(distance(9_960, fi))).toBe("10 km");
        expect(plain(distance(20_650, fi))).toBe("21 km");
    });

    it("is in miles where Home Assistant is", () => {
        expect(plain(distance(8_240, viewer("en-US", {}, "mi")))).toBe("5.1 mi");
    });
});

describe("a length of time", () => {
    it("is in hours and minutes, and never nothing", () => {
        expect([20, 45 * 60, 3600, 4 * 3600 + 13 * 60].map((s) => duration(s, fi))).toEqual(["1 min", "45 min", "1 t", "4 t 13 min"]);
    });
});

describe("a percentage", () => {
    it("is written as its language does", () => {
        expect(plain(percent(55, fi))).toBe("55 %");
        expect(percent(55, en)).toBe("55%");
    });
});
