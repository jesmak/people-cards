/** An invented house in Turku for the cards' tests, with a recorder that answers as Home Assistant's does. */
import { vi } from "vitest";

import type { HomeAssistant } from "../src/hass";
import type { HistoryState } from "../src/track";

const HOME = { latitude: 60.45, longitude: 22.27 };
/** A degree of longitude there, in kilometres. */
const DEGREE_KM = 111.32 * Math.cos((HOME.latitude * Math.PI) / 180);

/** Local time in the tests' zone, Helsinki, in May 2026. */
export const at = (day: number, hour: number, minute = 0) => new Date(2026, 4, day, hour, minute).getTime() / 1000;

/** A recorded state: when, where by name, and how many kilometres east of home. */
export const row = (time: number, state: string, km = 0): HistoryState => ({
    s: state,
    lu: time,
    a: { latitude: HOME.latitude, longitude: HOME.longitude + km / DEGREE_KM },
});

/** Out from home to work and back on a day, by car. */
export const workday = (day: number): HistoryState[] => [
    row(at(day, 7, 30), "not_home", 1),
    row(at(day, 7, 40), "not_home", 9),
    row(at(day, 7, 50), "Työ", 20),
    row(at(day, 16, 0), "not_home", 18),
    row(at(day, 16, 10), "not_home", 9),
    row(at(day, 16, 20), "home"),
];

export interface House {
    hass: HomeAssistant;
    recorded: Record<string, HistoryState[]>;
    /** The recorder answers nothing but errors while this is true. */
    down: boolean;
    asked: Record<string, unknown>[];
    /** The connection comes back after a break. */
    reconnect(): void;
    /** A new `hass` with a person's state now, as Home Assistant hands one to a card. */
    move(id: string, state: string, km?: number, attributes?: Record<string, unknown>): HomeAssistant;
}

export function house(recorded: Record<string, HistoryState[]>): House {
    const events = new EventTarget();
    const names: Record<string, string> = { "person.anna": "Anna Virtanen", "person.matti": "Matti Meikäläinen" };
    const self: House = {
        recorded,
        down: false,
        asked: [],
        reconnect: () => events.dispatchEvent(new Event("ready")),
        move(id, state, km = 0, attributes = {}) {
            const { a } = row(0, state, km);
            const entity = {
                ...this.hass.states[id],
                entity_id: id,
                state,
                last_updated: new Date().toISOString(),
                attributes: { ...this.hass.states[id]?.attributes, ...a, ...attributes },
            };
            this.hass = { ...this.hass, states: { ...this.hass.states, [id]: entity } } as HomeAssistant;
            return this.hass;
        },
        hass: {
            states: {
                "zone.home": { entity_id: "zone.home", state: "0", attributes: { ...HOME, friendly_name: "Koti", icon: "mdi:home" } },
                "zone.work": { entity_id: "zone.work", state: "0", attributes: { friendly_name: "Työ", icon: "mdi:factory" } },
                "sensor.anna_phone_battery": { state: "55", attributes: { device_class: "battery", icon: "mdi:battery-50" } },
            },
            entities: {
                "device_tracker.anna_phone": { entity_id: "device_tracker.anna_phone", device_id: "phone" },
                "sensor.anna_phone_battery": { entity_id: "sensor.anna_phone_battery", device_id: "phone" },
            },
            locale: { language: "en-GB" },
            themes: { darkMode: true },
            config: { unit_system: { length: "km" } },
            connection: {
                addEventListener: events.addEventListener.bind(events),
                removeEventListener: events.removeEventListener.bind(events),
                sendMessagePromise: vi.fn(async (message: Record<string, unknown>) => {
                    self.asked.push(message);
                    if (message.type === "media_source/resolve_media")
                        return { url: `/media/local/anna.jpg?authSig=${self.asked.filter(({ type }) => type === message.type).length}` };
                    if (self.down) throw new Error("the recorder is down");
                    const [from, to] = [message.start_time, message.end_time].map((time) => Date.parse(String(time)) / 1000);
                    return Object.fromEntries(
                        (message.entity_ids as string[]).map((id) => {
                            const rows = self.recorded[id] ?? [];
                            const before = rows.filter(({ lu }) => lu < from).pop();
                            const within = rows.filter(({ lu }) => lu >= from && lu <= to);
                            const all = [...(before ? [{ ...before, lu: from }] : []), ...within];
                            return [id, message.no_attributes ? all.map(({ s, lu }) => ({ s, lu, a: {} })) : all];
                        }),
                    );
                }),
            },
        } as unknown as HomeAssistant,
    };
    for (const id of Object.keys(recorded)) {
        const last = recorded[id][recorded[id].length - 1];
        self.move(id, last?.s ?? "unknown", 0, { ...last?.a, friendly_name: names[id], source: "device_tracker.anna_phone" });
        self.hass.states[id]!.last_updated = new Date((last?.lu ?? 0) * 1000).toISOString();
    }
    return self;
}
