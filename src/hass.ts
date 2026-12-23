/** The little of Home Assistant the cards need, so the unmaintained custom-card-helpers isn't a dependency. */

interface HassEntity {
    entity_id: string;
    state: string;
    attributes: Record<string, unknown>;
    /** Changes with the attributes too, such as a new position in the same place. */
    last_updated?: string;
}

export interface HassConnection {
    sendMessagePromise<T>(message: Record<string, unknown>): Promise<T>;
    addEventListener(event: "ready", listener: () => void): void;
    removeEventListener(event: "ready", listener: () => void): void;
}

export interface HomeAssistant {
    states: Record<string, HassEntity | undefined>;
    /** The entity registry, which says which device an entity belongs to. */
    entities?: Record<string, { entity_id: string; device_id?: string } | undefined>;
    connection: HassConnection;
    /** `hassUrl` is where the instance is, which isn't this page's origin when the dashboard is cast. */
    auth?: { data?: { hassUrl?: string } };
    /** `theme` is the default theme; `selectedTheme` the viewer's own choice, null when they follow the default. */
    themes?: { darkMode?: boolean; theme?: string };
    selectedTheme?: { theme?: string } | null;
    config?: { latitude?: number; longitude?: number; time_zone?: string; unit_system?: { length?: string } };
    language?: string;
    /** `time_zone` is the user's choice between the browser's zone and the server's. */
    locale?: { language?: string; time_zone?: "local" | "server"; time_format?: string };
    /** Present in Home Assistant 2025.10 and later. */
    formatEntityName?(state: HassEntity, parts: { type: "entity" | "device" }[]): string;
}

export interface ActionConfig {
    action: string;
    [key: string]: unknown;
}

/** An entity's name as Home Assistant composes it from its device's and its own, or its friendly name before 2025.10. */
export function entityName(hass: HomeAssistant, id: string): string {
    const state = hass.states[id];
    if (!state) return id;
    const name = hass.formatEntityName?.(state, [{ type: "device" }, { type: "entity" }]) || state.attributes.friendly_name;
    return typeof name === "string" ? name : id;
}
