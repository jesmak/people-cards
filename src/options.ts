/**
 * The cards' configurations (README.md#options), checked when they are set. A value that can't be used throws, so Home
 * Assistant shows what is wrong in place of the card.
 */
import type { ActionConfig } from "./hass";
import { rowsHeight, validHeight, validRows, type SizeConfig } from "./list-size";
import { browserLanguage, translate } from "./localize/localize";

/**
 * Each person's colour by their place in the list, on dark and light themes. The first three are told apart in every
 * common form of colour blindness, on both. No fourth would be, so from there on a person is known by their picture.
 */
export const COLORS = {
    dark: ["#3987e5", "#c98500", "#00a888", "#e24d8b", "#9887ef", "#eb6263"],
    light: ["#257de0", "#b87700", "#00a888", "#d9437f", "#6a4ce2", "#ec4647"],
};
export const MAX_PEOPLE = COLORS.dark.length;

export const MAP_STYLES = ["default", "colorful", "natural", "muted", "gray", "toner"] as const;
export type MapStyle = (typeof MAP_STYLES)[number];
export const DEFAULT_MAP_STYLE: MapStyle = "muted";

/** The routes card's parts that can be hidden, in the order the card shows them. */
export const PARTS = ["show_map", "show_player", "show_timeline"] as const;

/** Where the battery and the distance are on the photo: side by side at an edge, or one over the other in a corner. */
export const PILLS = ["top", "bottom", "top_left", "top_right", "bottom_left", "bottom_right"] as const;
type Pills = (typeof PILLS)[number];
export const DEFAULT_PILLS: Pills = "top";

/** The photo's own numbers, each with its least, greatest and default value. */
export const IMAGE_NUMBERS = {
    image_zoom: { min: 100, max: 400, fallback: 100 },
    image_x: { min: 0, max: 100, fallback: 50 },
    image_y: { min: 0, max: 100, fallback: 50 },
} as const;

export interface PhotoOptions {
    /** "" until a person has been chosen. */
    entity: string;
    /** An address or a media source's ID, or "" for the person's own picture. */
    image: string;
    imageZoom: number;
    imageX: number;
    imageY: number;
    showBattery: boolean;
    /** "" for the battery of the phone that follows the person. */
    battery: string;
    showDistance: boolean;
    pills: Pills;
}

export interface RoutesOptions {
    people: string[];
    showMap: boolean;
    /** The line of the play button, the time and the day's arrows. */
    showPlayer: boolean;
    showTimeline: boolean;
    mapStyle: MapStyle;
}

/** The photo card's own options that Home Assistant's action handler reads. */
export interface ActionOptions {
    entity?: string;
    tap_action?: ActionConfig;
    hold_action?: ActionConfig;
    double_tap_action?: ActionConfig;
}

/** The cards have no `hass` yet when they are configured, so an error is in the browser's language. */
function invalid(key: string, values: Record<string, string | number> = {}): Error {
    const text = translate(browserLanguage(), `config.invalid_${key}`);
    return new Error(text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? "")));
}

export function parsePhoto(config: Record<string, unknown>): PhotoOptions {
    const number = (name: keyof typeof IMAGE_NUMBERS): number => {
        const { min, max, fallback } = IMAGE_NUMBERS[name];
        const value = config[name] ?? fallback;
        if (typeof value !== "number" || !(value >= min && value <= max)) throw invalid("number", { name, min, max });
        return value;
    };
    return {
        entity: entity(config.entity, "person", "entity"),
        image: imageOf(config.image),
        imageZoom: number("image_zoom"),
        imageX: number("image_x"),
        imageY: number("image_y"),
        showBattery: config.show_battery !== false,
        battery: entity(config.battery, "sensor", "battery"),
        showDistance: config.show_distance !== false,
        pills: choice(config.pills, PILLS, DEFAULT_PILLS, "pills"),
    };
}

export function parseRoutes(config: Record<string, unknown>): RoutesOptions {
    const people = config.people ?? [];
    if (!Array.isArray(people)) throw invalid("people");
    if (people.length > MAX_PEOPLE) throw invalid("too_many", { max: MAX_PEOPLE });
    const [showMap, showPlayer, showTimeline] = PARTS.map((part) => config[part] !== false);
    if (!showMap && !showTimeline) throw invalid("shown");
    return {
        people: [...new Set(people.map((id) => entity(id || "?", "person", "people")))],
        showMap,
        showPlayer,
        showTimeline,
        mapStyle: choice(config.map_style, MAP_STYLES, DEFAULT_MAP_STYLE, "map_style"),
    };
}

/** Throws when the rows or the height a card is held to are too low for it. */
export function checkSize(config: SizeConfig, least: number): void {
    if (!validRows(config, least)) throw invalid("rows", { min: least });
    if (!validHeight(config, least)) throw invalid("height", { min: rowsHeight(least) });
}

/** An entity of a domain, or "" when none is given. */
function entity(value: unknown, domain: string, key: string): string {
    if (value === undefined || value === null || value === "") return "";
    if (typeof value === "string" && new RegExp(`^${domain}\\.[a-z0-9_]+$`).test(value)) return value;
    throw invalid(key);
}

/** The media picker gives an object with the picture's ID in it, and in YAML it is an address alone. */
function imageOf(value: unknown): string {
    if (value === undefined || value === null) return "";
    const id = typeof value === "object" ? ((value as { media_content_id?: unknown }).media_content_id ?? "") : value;
    if (typeof id !== "string") throw invalid("image");
    return id;
}

function choice<T extends string>(value: unknown, choices: readonly T[], fallback: T, key: string): T {
    if (value === undefined || value === null) return fallback;
    if ((choices as readonly unknown[]).includes(value)) return value as T;
    throw invalid(key, { values: choices.join(", ") });
}
