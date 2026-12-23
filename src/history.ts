/** People's recorded states, as Home Assistant's recorder has them, and their live ones added as they come. */
import type { HomeAssistant } from "./hass";
import { fixesOf, positionOf, type Fix, type HistoryState } from "./track";

/** How far back places are asked for. A recorder that keeps less answers with what it has. */
const DAYS_BACK = 30;

type History = Record<string, HistoryState[]>;

async function ask(hass: HomeAssistant, people: string[], from: number, to: number, positions: boolean): Promise<Record<string, Fix[]>> {
    const answer = await hass.connection.sendMessagePromise<History>({
        type: "history/history_during_period",
        start_time: new Date(from * 1000).toISOString(),
        end_time: new Date(to * 1000).toISOString(),
        entity_ids: people,
        minimal_response: !positions,
        no_attributes: !positions,
        significant_changes_only: !positions,
    });
    return Object.fromEntries(people.map((id) => [id, fixesOf(answer[id] ?? [])]));
}

/** Every change of place in the last `DAYS_BACK` days, without positions: a few rows a day, so it answers at once. */
export function readPlaces(hass: HomeAssistant, people: string[], now: number): Promise<Record<string, Fix[]>> {
    return ask(hass, people, now - DAYS_BACK * 86400, now, false);
}

/** Every position between two times. The first of each is where the person was at `from`. */
export function readPositions(hass: HomeAssistant, people: string[], from: number, to: number): Promise<Record<string, Fix[]>> {
    return ask(hass, people, from, to, true);
}

/** Places from long ago, followed by the positions of a later time. */
export function joinFixes(places: Fix[], positions: Fix[]): Fix[] {
    const from = positions[0]?.at ?? Infinity;
    return [...places.filter(({ at }) => at < from), ...positions];
}

/**
 * The time now, for people with these fixes. Theirs is the server's time, which a device whose clock is behind would take
 * to be still to come.
 */
export function timeNow(people: Fix[][]): number {
    return Math.max(Date.now() / 1000, ...people.map((fixes) => (fixes[fixes.length - 1]?.at ?? 0) + 1));
}

/** The fixes with the person's state now added, when it is newer than the last of them. */
export function withLive(fixes: Fix[], hass: HomeAssistant, id: string): Fix[] {
    const entity = hass.states[id];
    const at = Date.parse(entity?.last_updated ?? "") / 1000;
    if (!entity || !(at > (fixes[fixes.length - 1]?.at ?? 0)) || entity.state === "unknown" || entity.state === "unavailable") return fixes;
    return [...fixes, { at, state: entity.state, position: positionOf(entity.attributes) }];
}
