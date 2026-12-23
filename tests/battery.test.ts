import { describe, expect, it } from "vitest";

import { batteryOf, findBattery } from "../src/battery";
import type { HomeAssistant } from "../src/hass";

const battery = (state: string, icon?: string) => ({ state, attributes: { device_class: "battery", icon } });
const hass = {
    states: {
        "person.matti": {
            state: "home",
            attributes: {
                source: "device_tracker.matti_phone",
                device_trackers: ["device_tracker.router", "device_tracker.tablet", "device_tracker.matti_phone"],
            },
        },
        "person.liisa": { state: "home", attributes: { source: "device_tracker.router", device_trackers: ["device_tracker.router"] } },
        "sensor.matti_phone_battery_level": battery("55", "mdi:battery-50"),
        "sensor.matti_phone_watch_battery_level": battery("90"),
        "sensor.matti_phone_battery_health": { state: "good", attributes: { device_class: "enum" } },
        "sensor.remote_battery": battery("12"),
        "sensor.tablet_battery": battery("70"),
    },
    entities: Object.fromEntries(
        [
            ["device_tracker.matti_phone", "phone"],
            ["device_tracker.router", undefined],
            ["sensor.matti_phone_watch_battery_level", "phone"],
            ["sensor.matti_phone_battery_level", "phone"],
            ["sensor.matti_phone_battery_health", "phone"],
            ["sensor.remote_battery", "remote"],
            ["device_tracker.tablet", "tablet"],
            ["sensor.tablet_battery", "tablet"],
        ].map(([entity_id, device_id]) => [entity_id, { entity_id, device_id }]),
    ),
} as unknown as HomeAssistant;
const icon = (state: string, own?: string) =>
    batteryOf({ states: { "sensor.b": battery(state, own) } } as unknown as HomeAssistant, "sensor.b");

describe("the battery", () => {
    it("is found on the phone that follows the person, and not on something else", () => {
        expect(findBattery(hass, "person.matti")).toBe("sensor.matti_phone_battery_level");
        expect(findBattery(hass, "person.liisa")).toBe("");
        expect(findBattery(hass, "person.nobody")).toBe("");
    });

    it("has an icon of its level, which says when it charges", () => {
        expect(icon("55")).toEqual({ level: 55, icon: "mdi:battery-60", low: false });
        expect(icon("100").icon).toBe("mdi:battery");
        expect(icon("80", "mdi:battery-charging-80").icon).toBe("mdi:battery-charging-80");
        expect(icon("3", "mdi:battery-charging-outline").icon).toBe("mdi:battery-charging-outline");
    });

    it("is low at 20 % unless it charges", () => {
        expect(icon("20")).toEqual({ level: 20, icon: "mdi:battery-alert-variant-outline", low: true });
        expect(icon("21").low).toBe(false);
        expect(icon("20", "mdi:battery-charging-20").low).toBe(false);
    });

    it("has no level while its sensor has none", () => {
        expect(icon("unavailable")).toEqual({ level: null, icon: "mdi:battery-unknown", low: false });
    });
});
