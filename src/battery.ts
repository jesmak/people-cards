/** The battery of the phone that follows a person, and its icon. */
import type { HomeAssistant } from "./hass";

/** At this and under, in percent, a battery that isn't charging is low. */
const LOW = 20;

export interface Battery {
    /** Null while the sensor has no number. */
    level: number | null;
    icon: string;
    low: boolean;
}

/**
 * The battery sensor on the device whose tracker follows the person, the tracker that gives their place now first. The
 * shortest ID wins when the device has several, as a phone's own battery is named before its watch's.
 */
export function findBattery(hass: HomeAssistant, person: string): string {
    const { source, device_trackers: trackers } = hass.states[person]?.attributes ?? {};
    const entities = Object.values(hass.entities ?? {});
    for (const tracker of [source, ...(Array.isArray(trackers) ? trackers : [])]) {
        const device = hass.entities?.[String(tracker)]?.device_id;
        if (!device) continue;
        const [battery] = entities
            .flatMap((entity) => (entity?.device_id === device && entity.entity_id.startsWith("sensor.") ? [entity.entity_id] : []))
            .filter((id) => hass.states[id]?.attributes.device_class === "battery")
            .sort((a, b) => a.length - b.length || a.localeCompare(b));
        if (battery) return battery;
    }
    return "";
}

/** A battery sensor's level. Whether it charges is read from its icon, as the companion apps have it nowhere else on the sensor. */
export function batteryOf(hass: HomeAssistant, sensor: string): Battery {
    const state = hass.states[sensor];
    const level = state && state.state.trim() !== "" ? Number(state.state) : NaN;
    if (!Number.isFinite(level)) return { level: null, icon: "mdi:battery-unknown", low: false };
    const charging = String(state?.attributes.icon ?? "").includes("charging");
    const low = level <= LOW && !charging;
    const tens = Math.min(Math.max(Math.round(level / 10) * 10, 0), 100);
    const plain = tens === 100 ? "mdi:battery" : `mdi:battery-${tens}`;
    const icon = low ? "mdi:battery-alert-variant-outline" : charging ? `mdi:battery-charging-${tens || "outline"}` : plain;
    return { level, icon, low };
}
