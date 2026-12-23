/**
 * What a person's history means: the places they stayed in, when they were on the way, and where on the map they were at
 * a given time. It is worked out from the states and positions Home Assistant has recorded for the person, so nothing
 * else is needed. All times are in seconds since the epoch.
 */

// [longitude, latitude], as MapLibre has them.
export type LngLat = [number, number];

/** One recorded state of a person. */
export interface Fix {
    at: number;
    /** `home`, `not_home` or a zone's name. */
    state: string;
    position?: LngLat;
}

/** `away` is staying somewhere outside every zone, and `travel` is being on the way. */
type Kind = "home" | "zone" | "away" | "travel";

interface Point {
    at: number;
    position: LngLat;
}

export interface Stay {
    kind: Kind;
    /** The zone's name, for a `zone`. */
    zone: string;
    from: number;
    to: number;
}

/** A state in the answer of `history/history_during_period`: `lu` is when it was written, `a` its attributes. */
export interface HistoryState {
    s: string;
    a?: Record<string, unknown>;
    lu: number;
}

const MINUTE = 60;
/** A stop shorter than this belongs to the way it is on, such as a zone driven through or a shop's car park. */
const STOP_S = 15 * MINUTE;
/** Home is a stop sooner than other places, as people do call in there. */
const HOME_STOP_S = 5 * MINUTE;
/** Leaving a place and being back sooner than this is the phone's mistake. */
const BLIP_S = 5 * MINUTE;
/** Within this of each other, two positions are the same place: phones are off by about as much indoors. */
const SAME_PLACE_M = 200;
/**
 * The companion app reports a zone it enters or leaves and its position separately, often in the same second and
 * kilometres apart, so of fixes this close in time only the last counts. It is counted from the first of them, so a phone
 * that reports every few seconds keeps its way.
 */
const SAME_MOMENT_S = 5;
/** Faster than this there and back again is a position gone wrong, not a flight. */
const JUMP_MS = 70;
/** A jump shorter than this is within what a phone is off by. */
const JUMP_M = 500;
/** The pace a silence between two places is counted at, in metres a second as the crow flies: an unhurried drive's. */
const PACE_MS = 10;

export function distanceM(a: LngLat, b: LngLat): number {
    const rad = Math.PI / 180;
    const [dLng, dLat] = [(b[0] - a[0]) * rad, (b[1] - a[1]) * rad];
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** The position in an entity's attributes, if it has one. */
export function positionOf(attributes: Record<string, unknown> | undefined): LngLat | undefined {
    const { latitude, longitude } = attributes ?? {};
    return typeof latitude === "number" && typeof longitude === "number" ? [longitude, latitude] : undefined;
}

/** The fixes that have a position. */
function points(fixes: Fix[]): Point[] {
    return fixes.flatMap(({ at, position }) => (position ? [{ at, position }] : []));
}

/** The recorded states as fixes, those that say nothing left out. */
export function fixesOf(states: HistoryState[]): Fix[] {
    return states
        .filter(({ s }) => s !== "unknown" && s !== "unavailable")
        .map(({ s, a, lu }) => ({ at: lu, state: s, position: positionOf(a) }))
        .sort((a, b) => a.at - b.at);
}

/** Leaves out the fixes that are the phone's mistakes: all but the last of a moment's, and jumps far off and back. */
export function clean(fixes: Fix[]): Fix[] {
    const moments: Fix[] = [];
    let began = -Infinity;
    for (const fix of fixes) {
        if (fix.at - began > SAME_MOMENT_S) began = fix.at;
        else moments.pop();
        moments.push(fix);
    }
    const kept: Fix[] = [];
    moments.forEach((fix, i) => {
        const [before, here, after] = [kept[kept.length - 1]?.position, fix.position, moments[i + 1]?.position];
        if (before && here && after) {
            const [there, back] = [distanceM(before, here), distanceM(here, after)];
            const fast = there / (fix.at - kept[kept.length - 1].at) > JUMP_MS || back / (moments[i + 1].at - fix.at) > JUMP_MS;
            if (there > JUMP_M && fast && distanceM(before, after) < there / 2) return;
        }
        kept.push(fix);
    });
    return kept;
}

/**
 * The stays from the first fix until `until`, one after another without gaps. The last one is still going on, so it is
 * taken as it is: somebody who came to a zone a minute ago is there, even if they turn out to drive through it.
 */
export function staysOf(fixes: Fix[], until: number): Stay[] {
    const cleaned = clean(fixes).filter(({ at }) => at < until);
    const stays: Stay[] = [];
    for (let i = 0; i < cleaned.length;) {
        let next = i + 1;
        while (next < cleaned.length && cleaned[next].state === cleaned[i].state) next += 1;
        const [from, to] = [cleaned[i].at, cleaned[next]?.at ?? until];
        const { state } = cleaned[i];
        if (state === "not_home") stays.push(...outside(cleaned.slice(i, next), to, cleaned[next]?.position));
        else stays.push({ kind: state === "home" ? "home" : "zone", zone: state === "home" ? "" : state, from, to });
        i = next;
    }
    return withoutBlips(withoutShortStops(withoutBlips(stays)));
}

/**
 * When somebody left a place for the next one. A phone that stays put can be silent for long, and so can one on the road,
 * so of a long silence only what the way itself doesn't take was spent in the place.
 */
function leftAt(here: Point, next: Point): number {
    if (next.at - here.at < STOP_S) return here.at;
    return Math.max(here.at, next.at - distanceM(here.position, next.position) / PACE_MS);
}

/**
 * Time outside every zone as stays and travel: a stay is `STOP_S` or more within `SAME_PLACE_M`. `after` is where the
 * person was at `to`, when they are no longer outside.
 */
function outside(fixes: Fix[], to: number, after: LngLat | undefined): Stay[] {
    const from = fixes[0].at;
    const placed = points(fixes);
    // A person followed only by a router or a beacon has no position, so all that is known is that they aren't home.
    if (!placed.length) return [{ kind: "away", zone: "", from, to }];
    const stays: Stay[] = [];
    let travelled = from;
    for (let i = 0; i < placed.length;) {
        let next = i + 1;
        while (next < placed.length && distanceM(placed[i].position, placed[next].position) < SAME_PLACE_M) next += 1;
        const start = i === 0 ? from : placed[i].at;
        const following = placed[next] ?? (after && { at: to, position: after });
        const end = following ? leftAt(placed[next - 1], following) : to;
        if (end - start < STOP_S) {
            i += 1;
            continue;
        }
        if (start > travelled) stays.push({ kind: "travel", zone: "", from: travelled, to: start });
        stays.push({ kind: "away", zone: "", from: start, to: end });
        travelled = end;
        i = next;
    }
    if (to > travelled) stays.push({ kind: "travel", zone: "", from: travelled, to });
    return stays;
}

const same = (a: Stay, b: Stay): boolean => a.kind === b.kind && a.zone === b.zone;

/** Stays of the same place one after another as one. */
function joined(stays: Stay[]): Stay[] {
    const result: Stay[] = [];
    for (const stay of stays) {
        const last = result[result.length - 1];
        if (last && same(last, stay)) last.to = stay.to;
        else result.push({ ...stay });
    }
    return result;
}

/** A place left and come back to within `BLIP_S` was never left. */
function withoutBlips(stays: Stay[]): Stay[] {
    const all = joined(stays);
    return joined(
        all.map((stay, i) => {
            const [before, after] = [all[i - 1], all[i + 1]];
            const blip = before && after && same(before, after) && before.kind !== "travel" && stay.to - stay.from < BLIP_S;
            return blip ? { ...before, from: stay.from, to: stay.to } : stay;
        }),
    );
}

/** An `away` is long enough already, or all that is known of somebody without a position. */
function withoutShortStops(stays: Stay[]): Stay[] {
    return joined(
        stays.map((stay, i) => {
            if (i === stays.length - 1 || stay.kind === "away") return stay;
            const short = stay.to - stay.from < (stay.kind === "home" ? HOME_STOP_S : STOP_S);
            return short ? { ...stay, kind: "travel", zone: "" } : stay;
        }),
    );
}

/** The stays of a day alone. */
export function clip(stays: Stay[], from: number, to: number): Stay[] {
    return stays
        .filter((stay) => stay.to > from && stay.from < to)
        .map((stay) => ({ ...stay, from: Math.max(stay.from, from), to: Math.min(stay.to, to) }));
}

export function stayAt(stays: Stay[], time: number): Stay | undefined {
    return stays.find((stay) => time < stay.to) ?? stays[stays.length - 1];
}

/** A person's positions of a day in order of time. */
export type Track = Point[];

/** The positions between two times, and where the person was at the first of them. */
export function trackOf(fixes: Fix[], from: number, to: number): Track {
    const placed = points(clean(fixes));
    const first = placed.filter(({ at }) => at <= from).pop();
    return [...(first ? [{ ...first, at: from }] : []), ...placed.filter(({ at }) => at > from && at <= to)];
}

/** Where on its track a person was, on a straight line between two positions. Before the first they are where it is. */
export function pointAt(track: Track, time: number): LngLat | undefined {
    const i = indexAt(track, time);
    const [here, next] = [track[Math.max(i, 0)], track[i + 1]];
    if (!here || i < 0 || !next) return here?.position;
    const left = leftAt(here, next);
    if (time <= left) return here.position;
    const share = (time - left) / (next.at - left);
    return [
        here.position[0] + (next.position[0] - here.position[0]) * share,
        here.position[1] + (next.position[1] - here.position[1]) * share,
    ];
}

/** The way travelled by a time, ending where the person then was. */
export function pathUntil(track: Track, time: number): LngLat[] {
    const point = pointAt(track, time);
    const path = track.slice(0, indexAt(track, time) + 1).map(({ position }) => position);
    return point ? [...path, point] : path;
}

/** The last position at or before a time, or -1. */
function indexAt(track: Track, time: number): number {
    let i = track.length - 1;
    while (i >= 0 && track[i].at > time) i -= 1;
    return i;
}
