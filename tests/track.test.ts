import { describe, expect, it } from "vitest";

import { clean, clip, distanceM, fixesOf, pathUntil, pointAt, stayAt, staysOf, trackOf, type Fix, type LngLat } from "../src/track";

/** An invented home in Turku, and places a number of kilometres east of it. */
const HOME: LngLat = [22.27, 60.45];
const KM_EAST = 1 / (111.32 * Math.cos((60.45 * Math.PI) / 180));
const east = (km: number): LngLat => [HOME[0] + km * KM_EAST, HOME[1]];

const START = Date.UTC(2026, 4, 11, 6) / 1000;
const minutes = (m: number) => START + m * 60;
const fix = (m: number, state: string, km?: number): Fix => ({
    at: minutes(m),
    state,
    position: km === undefined ? undefined : east(km),
});
/** The stays as "kind zone from-to", in minutes from the start. */
const told = (fixes: Fix[], until: number) =>
    staysOf(fixes, minutes(until)).map(({ kind, zone, from, to }) =>
        [kind, zone, `${Math.round((from - START) / 60)}-${Math.round((to - START) / 60)}`].filter(Boolean).join(" "),
    );

/** A drive east at a kilometre a minute, reported every minute. */
const drive = (from: number, km: number, to: number, state = "not_home") =>
    Array.from({ length: Math.abs(to - km) + 1 }, (_, i) => fix(from + i, state, km + Math.sign(to - km) * i));

describe("the distance", () => {
    it("is along the ground in metres", () => {
        expect(distanceM(HOME, east(10))).toBeCloseTo(10_000, -2);
    });
});

describe("the stays", () => {
    it("are home, the way to work, work and the way back", () => {
        const day = [
            fix(0, "home", 0),
            ...drive(60, 1, 19),
            fix(80, "Työ", 20),
            fix(500, "Työ", 20),
            ...drive(540, 19, 1),
            fix(560, "home", 0),
        ];
        expect(told(day, 600)).toEqual(["home 0-60", "travel 60-80", "zone Työ 80-540", "travel 540-560", "home 560-600"]);
    });

    it("tell a stop outside every zone from the way to it, over a silence of the phone too", () => {
        const day = [fix(0, "home", 0), ...drive(60, 1, 9), fix(100, "not_home", 9.05), ...drive(160, 8, 1), fix(170, "home", 0)];
        expect(told(day, 200)).toEqual(["home 0-60", "travel 60-68", "away 68-158", "travel 158-170", "home 170-200"]);
    });

    it("don't take a phone silent on a long drive for a stop, but do one silent for longer than the way takes", () => {
        const silent = (back: number) => [fix(0, "Työ", 80), fix(60, "not_home", 60), fix(66, "not_home", 50), fix(back, "home", 0)];
        expect(told(silent(120), 200)).toEqual(["zone Työ 0-60", "travel 60-120", "home 120-200"]);
        expect(told(silent(300), 400)).toEqual(["zone Työ 0-60", "travel 60-66", "away 66-217", "travel 217-300", "home 300-400"]);
    });

    it("take positions that wander within a building as one place", () => {
        const inside = [0, 0.1, -0.08, 0.12, -0.05, 0.09].map((off, i) => fix(66 + i * 5, "not_home", 6 + off));
        expect(told([fix(0, "home", 0), ...drive(60, 1, 5), ...inside], 95)).toEqual(["home 0-60", "travel 60-66", "away 66-95"]);
    });

    it("leave a short stop and a zone driven through to the way they are on", () => {
        const day = [
            fix(0, "home", 0),
            ...drive(60, 1, 5),
            ...drive(65, 6, 12, "Keskusta"),
            ...drive(72, 13, 15),
            fix(84, "not_home", 15),
            ...drive(85, 16, 19),
            fix(90, "Työ", 20),
        ];
        expect(told(day, 300)).toEqual(["home 0-60", "travel 60-90", "zone Työ 90-300"]);
    });

    it("take the place somebody is in now as it is, however short a time they have been there", () => {
        expect(told([fix(0, "home", 0), ...drive(60, 1, 5), fix(65, "Keskusta", 6)], 66)).toEqual([
            "home 0-60",
            "travel 60-65",
            "zone Keskusta 65-66",
        ]);
        expect(told([fix(0, "home", 0), fix(60, "not_home", 1)], 62)).toEqual(["home 0-60", "travel 60-62"]);
    });

    it("call somebody who has stopped away once they have been there for a quarter of an hour", () => {
        const day = [fix(0, "home", 0), ...drive(60, 1, 5)];
        expect(told(day, 70)).toEqual(["home 0-60", "travel 60-70"]);
        expect(told(day, 90)).toEqual(["home 0-60", "travel 60-64", "away 64-90"]);
    });

    it("don't break where the phone loses its place for a moment", () => {
        const day = [fix(0, "Työ", 20), fix(10, "not_home", 20.4), fix(12, "Työ", 20), fix(300, "not_home", 20.4), fix(301, "Työ", 20)];
        expect(told(day, 400)).toEqual(["zone Työ 0-400"]);
    });

    it("keep a visit home between two errands, and a walk around the block", () => {
        const day = [fix(0, "Työ", 20), ...drive(60, 19, 1), fix(79, "home", 0), ...drive(87, 1, 9), fix(97, "Työ", 20)];
        expect(told(day, 200)).toEqual(["zone Työ 0-60", "travel 60-79", "home 79-87", "travel 87-97", "zone Työ 97-200"]);
        expect(told([fix(0, "home", 0), fix(30, "not_home", 0.5), fix(40, "home", 0)], 60)).toEqual([
            "home 0-30",
            "travel 30-40",
            "home 40-60",
        ]);
    });

    it("are only away when the person has no position", () => {
        expect(told([fix(0, "home"), fix(60, "not_home"), fix(62, "home"), fix(100, "not_home"), fix(200, "home")], 300)).toEqual([
            "home 0-100",
            "away 100-200",
            "home 200-300",
        ]);
    });

    it("are away and not on the way on a short outing too when the person has no position", () => {
        expect(told([fix(0, "home"), fix(60, "not_home"), fix(70, "home")], 100)).toEqual(["home 0-60", "away 60-70", "home 70-100"]);
    });

    it("are none without a history", () => {
        expect(staysOf([], minutes(10))).toEqual([]);
        expect(stayAt([], minutes(10))).toBeUndefined();
    });

    it("are cut to a day", () => {
        const stays = staysOf([fix(0, "home", 0), fix(100, "Työ", 20)], minutes(300));
        expect(clip(stays, minutes(50), minutes(80)).map(({ from, to }) => [from, to])).toEqual([[minutes(50), minutes(80)]]);
    });
});

describe("the fixes", () => {
    it("leave out what says nothing, and are in order of time", () => {
        const rows = [
            { s: "Työ", lu: 20, a: { latitude: 60, longitude: 22 } },
            { s: "unavailable", lu: 15 },
            { s: "home", lu: 10 },
        ];
        expect(fixesOf(rows)).toEqual([
            { at: 10, state: "home", position: undefined },
            { at: 20, state: "Työ", position: [22, 60] },
        ]);
    });

    it("keep the last of those reported at the same moment, as a zone and a position come apart", () => {
        const fixes = [fix(0, "home", 0), fix(30, "not_home", 3), { ...fix(30, "not_home", 2.5), at: minutes(30) + 0.4 }];
        expect(clean(fixes)).toEqual([fixes[0], fixes[2]]);
    });

    it("keep the way of a phone that reports every few seconds", () => {
        const dense = Array.from({ length: 121 }, (_, i) => ({ ...fix(0, "not_home", i / 12), at: START + i * 5 }));
        const kept = clean(dense).map(({ at }) => at - START);
        expect([kept[0], kept[kept.length - 1]]).toEqual([5, 600]);
        expect(kept.slice(1).every((at, i) => at - kept[i] <= 10)).toBe(true);
    });

    it("leave out a jump far off and back, but not a flight", () => {
        const jump = [fix(0, "home", 0), fix(60, "not_home", 40), fix(61, "home", 0)];
        expect(clean(jump)).toEqual([jump[0], jump[2]]);
        const flight = [fix(0, "home", 0), fix(10, "not_home", 150), fix(20, "not_home", 300)];
        expect(clean(flight)).toEqual(flight);
    });
});

describe("a track", () => {
    const track = trackOf(
        [fix(0, "home", 0), fix(60, "not_home", 2), fix(70, "not_home", 4), fix(100, "Työ", 20)],
        minutes(30),
        minutes(200),
    );

    it("starts where the person was as the day began", () => {
        expect(track.map(({ at }) => at)).toEqual([minutes(30), minutes(60), minutes(70), minutes(100)]);
        expect(track[0].position).toEqual(HOME);
    });

    it("glides from a position to the next, after a long silence only for as long as the way takes", () => {
        expect(distanceM(pointAt(track, minutes(65))!, east(3))).toBeLessThan(5);
        // The 16 km from the one at 70 to the one at 100 take 27 minutes.
        expect(pointAt(track, minutes(73))).toEqual(east(4));
        expect(distanceM(pointAt(track, minutes(100 - 40 / 3))!, east(12))).toBeLessThan(50);
        expect(pointAt(track, minutes(150))).toEqual(east(20));
        expect(pointAt(track, minutes(1))).toEqual(HOME);
        expect(pointAt([], minutes(1))).toBeUndefined();
    });

    it("is drawn as far as the person had come", () => {
        const path = pathUntil(track, minutes(65));
        expect(path).toHaveLength(3);
        expect(path[2]).toEqual(pointAt(track, minutes(65)));
    });
});
