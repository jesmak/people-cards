/** Times, days, distances and the texts made of them, in the viewer's language and time zone. */
import type { HomeAssistant } from "./hass";
import { browserLanguage, translate } from "./localize/localize";

const DAY_S = 86400;
const MILE_KM = 1.609344;

/** A text in the viewer's language, with its `{names}` filled in. */
export type Say = (key: string, values?: Record<string, string | number>) => string;

function languageOf(hass: HomeAssistant | undefined): string {
    return hass?.locale?.language ?? hass?.language ?? browserLanguage();
}

export function sayer(hass: HomeAssistant | undefined): Say {
    const language = languageOf(hass);
    return (key, values = {}) => translate(language, key).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));
}

/** The time zone the viewer sees times in, or undefined for the browser's own. */
export function zoneOf(hass: HomeAssistant | undefined): string | undefined {
    return hass?.locale?.time_zone === "server" ? hass.config?.time_zone : undefined;
}

/** Kept between calls, as making one takes far longer than using it and playing formats a time on every frame. */
const formats = new Map<string, Intl.DateTimeFormat>();

function format(language: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    const key = `${language}|${JSON.stringify(options)}`;
    let made = formats.get(key);
    if (!made) {
        made = new Intl.DateTimeFormat(language, options);
        formats.set(key, made);
    }
    return made;
}

/** Whether the viewer has times on 12 hours: what they chose in their profile, or what their language or the browser has. */
function onTwelve(hass: HomeAssistant | undefined): boolean {
    const chosen = hass?.locale?.time_format;
    if (chosen === "12" || chosen === "24") return chosen === "12";
    return format(chosen === "system" ? undefined : languageOf(hass), { hour: "numeric" }).resolvedOptions().hour12 === true;
}

/** A time of day. */
export function clock(time: number, hass: HomeAssistant | undefined): string {
    const hourCycle = onTwelve(hass) ? "h12" : "h23";
    return format(languageOf(hass), { hour: "numeric", minute: "2-digit", timeZone: zoneOf(hass), hourCycle }).format(time * 1000);
}

/** An hour of the day for the axis: a plain number on 24 hours, and with its half of the day on 12. */
export function hourName(hour: number, time: number, hass: HomeAssistant | undefined): string {
    if (!onTwelve(hass)) return String(hour);
    return format(languageOf(hass), { hour: "numeric", timeZone: zoneOf(hass), hourCycle: "h12" }).format(time * 1000);
}

/** How far a zone's clock is ahead of UTC at a time, in seconds. */
function offsetAt(time: number, timeZone: string | undefined): number {
    if (!timeZone) return -new Date(time * 1000).getTimezoneOffset() * 60;
    const part = Object.fromEntries(
        format("en-US", {
            timeZone,
            hourCycle: "h23",
            year: "numeric",
            month: "numeric",
            day: "numeric",
            hour: "numeric",
            minute: "numeric",
            second: "numeric",
        })
            .formatToParts(time * 1000)
            .map(({ type, value }) => [type, Number(value)]),
    );
    return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second) / 1000 - Math.floor(time);
}

/**
 * The start of the day `back` days before the one `time` is in, or a later hour of it by the clock. A day is 23 or 25
 * hours long when the clocks change, so it is counted on the clock and not in seconds.
 */
export function dayStart(time: number, back: number, timeZone: string | undefined, hour = 0): number {
    const local = Math.floor((time + offsetAt(time, timeZone)) / DAY_S) * DAY_S - back * DAY_S + hour * 3600;
    const guess = local - offsetAt(local, timeZone);
    return local - offsetAt(guess, timeZone);
}

/** How many days ago a time was: 0 for today, 1 for yesterday. */
export function daysAgo(time: number, now: number, timeZone: string | undefined): number {
    const day = (at: number) => Math.floor((at + offsetAt(at, timeZone)) / DAY_S);
    return day(now) - day(time);
}

/** A day as the routes card's arrows name it: today, yesterday, or its weekday and date. */
export function dayName(time: number, now: number, hass: HomeAssistant | undefined): string {
    const ago = daysAgo(time, now, zoneOf(hass));
    const say = sayer(hass);
    if (ago === 0) return say("day.today");
    if (ago === 1) return say("day.yesterday");
    return format(languageOf(hass), { weekday: "short", day: "numeric", month: "numeric", timeZone: zoneOf(hass) }).format(time * 1000);
}

/**
 * Since when somebody has been where they are. `known` is false when they were there already before the recorded history
 * begins, at `from`.
 */
export function sinceText(from: number, known: boolean, now: number, hass: HomeAssistant | undefined): string {
    const say = sayer(hass);
    const date = (options: Intl.DateTimeFormatOptions) =>
        format(languageOf(hass), { ...options, timeZone: zoneOf(hass) }).format(from * 1000);
    if (!known) return say("since.before", { date: date({ day: "numeric", month: "numeric" }) });
    const ago = daysAgo(from, now, zoneOf(hass));
    const time = clock(from, hass);
    if (ago === 0) return say("since.today", { time });
    if (ago === 1) return say("since.yesterday", { time });
    if (ago < 7) return say("since.week", { day: date({ weekday: "short" }), time });
    return say("since.date", { date: date({ day: "numeric", month: "numeric" }) });
}

/** A length of time in hours and minutes, such as "4 h 13 min". */
export function duration(seconds: number, hass: HomeAssistant | undefined): string {
    const say = sayer(hass);
    const minutes = Math.max(1, Math.round(seconds / 60));
    const [h, m] = [Math.floor(minutes / 60), minutes % 60];
    if (!h) return say("duration.minutes", { m });
    return m ? say("duration.hours_minutes", { h, m }) : say("duration.hours", { h });
}

/** A distance in the unit Home Assistant is set to, to one decimal under ten. */
export function distance(metres: number, hass: HomeAssistant | undefined): string {
    const miles = hass?.config?.unit_system?.length === "mi";
    const value = metres / 1000 / (miles ? MILE_KM : 1);
    // 9.96 would be written 10.0.
    const digits = value < 9.95 ? 1 : 0;
    return new Intl.NumberFormat(languageOf(hass), {
        style: "unit",
        unit: miles ? "mile" : "kilometer",
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    }).format(value);
}

export function percent(value: number, hass: HomeAssistant | undefined): string {
    return new Intl.NumberFormat(languageOf(hass), { style: "percent", maximumFractionDigits: 0 }).format(value / 100);
}
