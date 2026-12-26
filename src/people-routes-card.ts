/**
 * A map of where people have been in a day, over a strip of the day for each of them. The day can be played, or dragged
 * to any time of it, and the days before it are behind the arrows. The map, the strips and the line with the play button
 * and the arrows can each be hidden, though not the map and the strips both.
 */
import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import type { PropertyValues, TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import maplibreCss from "maplibre-gl/dist/maplibre-gl.css?raw";

import { clock, dayName, dayStart, daysAgo, duration, hourName, sayer, zoneOf } from "./format";
import { entityName, type HomeAssistant } from "./hass";
import { readPlaces, readPositions, timeNow, withLive } from "./history";
import { cardSize, gridRows, heightStyle, rowsHeight, wholeRows, type SizeConfig } from "./list-size";
import { idsInfo, lookMessage, lookPills, lookTip, problem } from "./look";
import { ensureToken, MapError } from "./map-tiles";
import { readThemeColors } from "./map-theme";
import { checkSize, COLORS, parseRoutes, type RoutesOptions } from "./options";
import { initials, pictureOf, placeIcon, placeText } from "./places";
import { RoutesMap } from "./routes-map";
import { clip, stayAt, staysOf, trackOf, positionOf, type Fix, type LngLat, type Stay, type Track } from "./track";
import { watchView, whenNearView } from "./visibility";
import "./people-routes-card-editor";

/** The map's height in a card as tall as it is by itself, and the least it is held to. */
const MAP_PX = 192;
const MAP_LEAST_PX = 100;
/** The least with six people and the day told on the map, as the list of where they all are goes under the day. */
const MAP_LEAST_SIX_PX = 160;
/** The other parts of the card's height, with the room around them. `day` is the date's line on a card with no map and no player. */
const BORDER_PX = 2;
const UNDER_PAD_PX = 18;
const PLAYER_PX = 32;
const DAY_PX = 20;
const LANES_GAP_PX = 6;
/** Each person's strip, and the axis under the strips less the gap the last strip lacks. */
const PERSON_PX = 24;
const AXIS_PX = 14;
/** The card's padding at its sides, and less in a card narrower than this. */
const PAD_PX = { wide: 16, narrow: 12 };
const NARROW_PX = 400;
/** Beside the strips are the padding and this: the card's border, the faces and their gap. */
const BESIDE_STRIPS_PX = 30;
/** A zone's icon is drawn on its part of a strip when that is at least this wide. */
const ICON_ROOM_PX = 16;
/** An hour under the strips gives way to the time dragged to when that is closer than this for each of its characters. */
const HOUR_ROOM_PX = 8;
/** From this many people on, the list of places on the map leaves out those at home, as it would cover the pins. */
const MANY_PEOPLE = 4;

/** How often the card looks at the clock, and at whether today has become another day. */
const TICK_MS = 30_000;
/** A day chosen or a time dragged to is let go once the card has been left alone for this long. */
const IDLE_S = 10 * 60;
/** Read around the day, so a stop over midnight is known to be one. */
const MARGIN_S = 3600;
/** How much of the day a second of playing goes through, while somebody is on the way and while nobody is. */
const SPEED = { moving: 600, still: 7200 };
/** Playing slows down this long before somebody leaves, and starts this long before the first one does. */
const LEAD_S = 5 * 60;
/** How far an arrow key moves the time. */
const KEY_S = 5 * 60;
/** How far sideways a finger goes before it moves the time, so a page scrolled from on top of the strips doesn't. */
const TOUCH_SLACK_PX = 6;
const AXIS_HOURS = [0, 6, 12, 18, 24];

/** Everything a day needs to be drawn, worked out once and not on every frame of playing it. */
interface DayView {
    start: number;
    end: number;
    /** Now on the day going on, and its end on the ones before. */
    until: number;
    today: boolean;
    people: { id: string; name: string; color: string; picture: string; stays: Stay[]; track: Track }[];
    /** The icons of the zones somebody has been in, by name. */
    icons: Map<string, string>;
}

/** The whole rows a card with these options takes, with a map of a height if it has one. */
function rowsFor({ people, showMap, showPlayer, showTimeline }: RoutesOptions, map: number): number {
    const line = showPlayer ? PLAYER_PX : showMap ? 0 : DAY_PX;
    const lanes = showTimeline ? Math.max(people.length, 1) * PERSON_PX + AXIS_PX : 0;
    const under = line || lanes ? UNDER_PAD_PX + line + lanes + (line && lanes ? LANES_GAP_PX : 0) : 0;
    return (wholeRows(BORDER_PX + under + (showMap ? map : 0)) + 8) / 64;
}

/** The least rows a card with these options can be held to. */
function leastRows(options: RoutesOptions): number {
    const dayOnMap = options.showTimeline && !options.showPlayer;
    return rowsFor(options, dayOnMap && options.people.length === 6 ? MAP_LEAST_SIX_PX : MAP_LEAST_PX);
}

export class PeopleRoutesCard extends LitElement {
    @property({ attribute: false }) public hass?: HomeAssistant;
    /** "grid" in a sections view, where the rows set in its layout tab hold the card to a height. */
    @property({ attribute: false }) public layout?: string;

    @state() private options?: RoutesOptions;
    @state() private now = Date.now() / 1000;
    /** Everyone's changes of place, which say which days have something to show. */
    @state() private places?: Record<string, Fix[]>;
    /** The start of the day chosen with the arrows, or null for the one the card picks. */
    @state() private chosen: number | null = null;
    /** The day read, with an hour around it. */
    @state() private day?: { start: number; fixes: Record<string, Fix[]> };
    /** The time dragged to or played, or null when the day is shown as a whole. */
    @state() private at: number | null = null;
    @state() private playing = false;
    @state() private failed = false;
    @state() private mapError: MapError["reason"] | "" = "";
    @state() private width = 0;
    @state() private tip?: { person: number; time: number };

    private config: SizeConfig = {};
    private view?: DayView;
    private map?: RoutesMap;
    private mapStarting = false;
    /** The day the map was last given, to tell a new one from more of the same. */
    private mapped = 0;
    /** What the map was last given. */
    private drawn?: { view: DayView; time: number };
    private seen = false;
    private inView = true;
    private touched = 0;
    private reads = 0;
    private frame = 0;
    private ticker?: ReturnType<typeof setInterval>;
    private resizer?: ResizeObserver;
    private stopWaiting?: () => void;
    private stopWatching?: () => void;
    private theme?: { key: string; colors: Record<string, string> | null };

    public static getConfigElement(): HTMLElement {
        return document.createElement("people-routes-card-editor");
    }

    public static getStubConfig(hass?: HomeAssistant): Record<string, unknown> {
        return {
            people: Object.keys(hass?.states ?? {})
                .filter((id) => id.startsWith("person."))
                .slice(0, 2),
        };
    }

    public setConfig(config: Record<string, unknown>): void {
        const options = parseRoutes(config);
        checkSize(config, leastRows(options));
        const before = this.options;
        this.config = config;
        this.options = options;
        if (before && before.people.join() !== options.people.join()) {
            this.places = undefined;
            this.day = undefined;
            this.release();
            if (this.hass) void this.load();
        }
        // With no player a day chosen has nothing to change it with, and a time only the strips, which may have gone too.
        if (before && !options.showPlayer) this.release();
    }

    private rows(): number {
        return rowsFor(this.options ?? parseRoutes({}), MAP_PX);
    }

    public getCardSize(): number {
        return heightStyle(this.config, "grid") ? cardSize(this.config) : Math.ceil(rowsHeight(this.rows()) / 50);
    }

    public getGridOptions(): Record<string, unknown> {
        const rows = gridRows(this.config) ?? this.rows();
        return {
            columns: 12,
            min_columns: 12,
            rows,
            min_rows: leastRows(this.options ?? parseRoutes({})),
            // Only the map has a use for more.
            ...(this.options?.showMap === false ? { max_rows: rows } : {}),
        };
    }

    public connectedCallback(): void {
        super.connectedCallback();
        this.ticker = setInterval(this.tick, TICK_MS);
        this.resizer = new ResizeObserver(([entry]) => (this.width = entry.contentRect.width));
        this.resizer.observe(this);
        this.stopWaiting = whenNearView(this, () => {
            this.seen = true;
            this.requestUpdate();
        });
        this.stopWatching = watchView(this, (inView) => {
            this.inView = inView;
            cancelAnimationFrame(this.frame);
            if (this.playing) this.play(performance.now());
        });
        // A card moved on the page lost its map.
        this.mapError = "";
        if (this.hasUpdated && this.hass) this.start();
    }

    public disconnectedCallback(): void {
        super.disconnectedCallback();
        clearInterval(this.ticker);
        this.resizer?.disconnect();
        this.stopWaiting?.();
        this.stopWatching?.();
        this.hass?.connection.removeEventListener("ready", this.reload);
        this.pause();
        this.seen = false;
        this.dropMap();
    }

    protected shouldUpdate(changed: PropertyValues): boolean {
        const before = changed.get("hass") as HomeAssistant | undefined;
        if (!before || changed.size > 1 || !this.hass || !this.options) return true;
        // Home Assistant hands the card every state change in the house; only these are drawn.
        return (
            before.locale !== this.hass.locale ||
            before.themes !== this.hass.themes ||
            before.selectedTheme !== this.hass.selectedTheme ||
            this.options.people.some((id) => before.states[id] !== this.hass!.states[id])
        );
    }

    protected willUpdate(changed: PropertyValues): void {
        if (changed.has("hass") && this.hass) {
            if (!changed.get("hass")) this.start();
            else this.follow();
        }
        if (["hass", "options", "day", "now"].some((name) => changed.has(name))) this.view = this.viewOf();
    }

    protected updated(): void {
        if (!this.hass || !this.options) return;
        // With the map hidden or nobody to show there is no place for one, and one drawn before that is gone with its place.
        const place = this.renderRoot.querySelector<HTMLElement>(".map");
        if (!place) this.dropMap();
        else if (this.seen && !this.map && !this.mapStarting && !this.mapError) void this.startMap(place);
        void this.map?.setStyle(this.options.mapStyle, this.dark(), this.themeColors());
        this.draw();
    }

    /* ---------------- the data ---------------- */

    private start(): void {
        // After a break in the connection the positions that came meanwhile are missing, so they are read again.
        this.hass!.connection.addEventListener("ready", this.reload);
        this.reload();
    }

    private readonly reload = (): void => {
        this.places = undefined;
        if (this.mapError !== "webgl") this.mapError = "";
        void this.load();
    };

    private readonly tick = (): void => {
        this.now = this.time();
        if (this.playing) this.touched = this.now;
        if ((this.chosen !== null || this.at !== null) && this.now - this.touched > IDLE_S) this.release();
        if (this.hass && (this.failed || this.day?.start !== this.shownDay())) void this.load();
    };

    /** Lets go of a chosen day and time, back to what the card shows by itself. */
    private release(): void {
        this.chosen = null;
        this.showWhole();
    }

    /** Shows the day as a whole again, and another day if there is one to show by now. */
    private showWhole(): void {
        this.pause();
        this.at = null;
        if (this.day && this.day.start !== this.shownDay()) void this.load();
    }

    private time(): number {
        return timeNow(Object.values(this.places ?? {}));
    }

    private live(fixes: Record<string, Fix[]>): Record<string, Fix[]> {
        return Object.fromEntries(Object.entries(fixes).map(([id, list]) => [id, withLive(list, this.hass!, id)]));
    }

    /** Adds the people's new positions as they come. */
    private follow(): void {
        if (this.places) this.places = this.live(this.places);
        this.now = this.time();
        if (this.day && this.day.start === this.today()) this.day = { ...this.day, fixes: this.live(this.day.fixes) };
        if (this.day && this.day.start !== this.shownDay()) void this.load();
    }

    private today(): number {
        return dayStart(this.now, 0, zoneOf(this.hass));
    }

    /** The day after the one starting at `start`, or before it: noon is the same day whatever the clocks do. */
    private dayFrom(start: number, by: 1 | -1): number {
        return dayStart(start + 12 * 3600, -by, zoneOf(this.hass));
    }

    /**
     * The day chosen, or today, or while nobody has been out today the latest day somebody was. A day being played or
     * dragged stays until it is let go, even as somebody leaves.
     */
    private shownDay(): number {
        const today = this.today();
        if (this.chosen !== null) return this.chosen;
        if (this.at !== null && this.day) return this.day.start;
        const out = Object.values(this.places ?? {}).flatMap((fixes) => staysOf(fixes, this.now).filter(({ kind }) => kind !== "home"));
        const latest = Math.max(...out.map(({ to }) => to));
        return Number.isFinite(latest) ? Math.min(dayStart(latest - 1, 0, zoneOf(this.hass)), today) : today;
    }

    private async load(): Promise<void> {
        const { hass, options } = this;
        if (!hass || !options?.people.length) return;
        const read = ++this.reads;
        this.now = this.time();
        try {
            const places = this.places ?? (await readPlaces(hass, options.people, this.now));
            if (read !== this.reads) return;
            this.places = this.live(places);
            this.now = this.time();
            const start = this.shownDay();
            const end = Math.min(this.dayFrom(start, 1) + MARGIN_S, this.now);
            const fixes = await readPositions(hass, options.people, start - MARGIN_S, end);
            if (read !== this.reads) return;
            this.failed = false;
            // The day on the card was taken hold of while this one was read. It is read again when that is let go.
            if (this.chosen === null && this.at !== null && start !== this.day?.start) return;
            if (start !== this.day?.start) {
                // The time shown was one of the day before this.
                this.pause();
                this.at = null;
                this.tip = undefined;
            }
            this.day = { start, fixes };
            this.follow();
        } catch (error) {
            if (read !== this.reads) return;
            this.failed = true;
            console.warn("people-routes-card: the day couldn't be read, trying again soon", error);
        }
    }

    private viewOf(): DayView | undefined {
        const { hass, options, day, now } = this;
        if (!hass || !options || !day) return undefined;
        const end = this.dayFrom(day.start, 1);
        const today = day.start === this.today();
        const until = Math.min(end, now);
        const colors = COLORS[this.dark() ? "dark" : "light"];
        const people = options.people.flatMap((id, i) => {
            if (!hass.states[id]) return [];
            const fixes = day.fixes[id] ?? [];
            return [
                {
                    id,
                    name: entityName(hass, id),
                    color: colors[i],
                    picture: pictureOf(hass, id),
                    stays: clip(staysOf(fixes, Math.min(end + MARGIN_S, now)), day.start, until),
                    track: trackOf(fixes, day.start, until),
                },
            ];
        });
        const zones = new Set(people.flatMap(({ stays }) => stays.flatMap(({ kind, zone }) => (kind === "zone" ? [zone] : []))));
        const icons = new Map([...zones].map((zone) => [zone, placeIcon({ kind: "zone", zone }, hass)]));
        return { start: day.start, end, until, today, people, icons };
    }

    /* ---------------- the day played and dragged ---------------- */

    private step(by: 1 | -1): void {
        this.pause();
        this.at = null;
        this.tip = undefined;
        // From the day asked for last, as it may still be on its way.
        this.chosen = this.dayFrom(this.chosen ?? this.day?.start ?? this.today(), by);
        this.touched = this.time();
        void this.load();
    }

    /** Using the day on the card gives up one asked for with the arrows that couldn't be read. */
    private giveUpFailed(): void {
        if (this.failed && this.chosen !== this.day?.start) this.chosen = null;
    }

    private toggle(): void {
        if (this.playing) return this.pause();
        this.giveUpFailed();
        const view = this.view!;
        if (this.at === null) {
            const leaving = view.people.flatMap(({ stays }) => stays.filter(({ kind }) => kind !== "home").map(({ from }) => from));
            // When nobody went anywhere, the whole day is played.
            this.at = leaving.length ? Math.max(view.start, Math.min(...leaving) - LEAD_S) : view.start;
        }
        this.playing = true;
        this.touched = this.time();
        this.play(performance.now());
    }

    /** Out of sight the day stands still, and goes on from there once the card is back. */
    private play(last: number): void {
        if (!this.inView) return;
        this.frame = requestAnimationFrame((time) => {
            const view = this.view;
            if (!this.playing || !view || this.at === null) return;
            // A frame that comes late doesn't skip part of the day.
            const passed = Math.min((time - last) / 1000, 0.1);
            const travels = (at: number) => view.people.some(({ stays }) => stayAt(stays, at)?.kind === "travel");
            this.at += passed * (travels(this.at) || travels(this.at + LEAD_S) ? SPEED.moving : SPEED.still);
            if (this.at >= view.until) this.showWhole();
            else this.play(time);
        });
    }

    private pause(): void {
        cancelAnimationFrame(this.frame);
        this.playing = false;
    }

    /** Shows a time of the day, or the whole of it from its end on. */
    private moveTo(time: number): void {
        const { start, until } = this.view!;
        this.pause();
        this.touched = this.time();
        this.giveUpFailed();
        if (time >= until) this.showWhole();
        else this.at = Math.max(start, time);
    }

    /** A drag moves the time, and so does a click. A tap shows the tooltip a pointer gets by hovering. */
    private readonly grab = (event: PointerEvent): void => {
        if (!this.view || event.button !== 0) return;
        const strips = event.currentTarget as HTMLElement;
        const strip = (event.target as HTMLElement).closest<HTMLElement>(".strip");
        let dragging = event.pointerType !== "touch";
        strips.setPointerCapture(event.pointerId);
        this.tip = undefined;
        if (dragging) this.moveTo(this.timeAt(strips, event.clientX));
        const move = (moved: PointerEvent) => {
            dragging ||= Math.abs(moved.clientX - event.clientX) >= TOUCH_SLACK_PX;
            if (dragging) this.moveTo(this.timeAt(strips, moved.clientX));
        };
        const lift = () => {
            if (dragging || !strip) return;
            this.tip = this.tipAt(strip, event.clientX);
            window.addEventListener("pointerdown", () => (this.tip = undefined), { once: true, capture: true });
        };
        strips.addEventListener("pointermove", move);
        strips.addEventListener("pointerup", lift);
        // Lost when the pointer is lifted and when the browser cancels the drag for a gesture of its own alike.
        strips.addEventListener(
            "lostpointercapture",
            () => {
                strips.removeEventListener("pointermove", move);
                strips.removeEventListener("pointerup", lift);
            },
            { once: true },
        );
    };

    private readonly press = (event: KeyboardEvent): void => {
        const view = this.view;
        if (!view) return;
        const from = this.at ?? view.until;
        const targets: Record<string, number> = {
            ArrowLeft: from - KEY_S,
            ArrowDown: from - KEY_S,
            ArrowRight: from + KEY_S,
            ArrowUp: from + KEY_S,
            Home: view.start,
            End: view.until,
        };
        if (!(event.key in targets)) return;
        event.preventDefault();
        this.moveTo(targets[event.key]);
    };

    private readonly point = (event: PointerEvent): void => {
        if (event.pointerType === "touch") return;
        const strip = (event.target as HTMLElement).closest<HTMLElement>(".strip");
        this.tip = event.buttons || !strip || !this.view ? undefined : this.tipAt(strip, event.clientX);
    };

    private readonly leave = (event: PointerEvent): void => {
        if (event.pointerType !== "touch") this.tip = undefined;
    };

    private tipAt(strip: HTMLElement, x: number): { person: number; time: number } {
        return { person: Number(strip.dataset.person), time: this.timeAt(strip, x) };
    }

    private timeAt(strip: HTMLElement, x: number): number {
        const { start, end } = this.view!;
        const box = strip.getBoundingClientRect();
        return start + Math.min(Math.max((x - box.left) / box.width, 0), 1) * (end - start);
    }

    /* ---------------- the card ---------------- */

    protected render(): TemplateResult | typeof nothing {
        const { hass, options } = this;
        if (!hass || !options) return nothing;
        const say = sayer(hass);
        const height = heightStyle(this.config, this.layout) || `height: ${rowsHeight(this.rows())}px`;
        const blocked = !options.people.length
            ? problem("setup", say("problem.no_people"))
            : options.people.every((id) => !hass.states[id])
              ? problem("missing", say("problem.people_missing"), { ids: options.people })
              : this.failed && !this.view
                ? problem("unavailable", say("problem.no_history"))
                : null;
        const narrow = this.narrow() ? "narrow" : "";
        if (blocked) return html`<ha-card class=${narrow} style=${height}>${blocked}</ha-card>`;
        const { showMap, showPlayer, showTimeline } = options;
        const missing = options.people.filter((id) => !hass.states[id]);
        return html`
            <ha-card class="${narrow} ${showMap ? "" : "bare"}" style=${height}>
                ${showMap ? this.mapPart() : nothing}
                ${
                    showPlayer || showTimeline || missing.length
                        ? html`<div class="under">
                              ${showPlayer ? this.player() : showMap ? nothing : html`<div class="day">${this.date()}</div>`}
                              ${showTimeline ? this.lanes() : nothing} ${missing.length ? this.gone(missing) : nothing}
                          </div>`
                        : nothing
                }
            </ha-card>
        `;
    }

    private mapPart(): TemplateResult {
        const say = sayer(this.hass);
        const { showPlayer, showTimeline } = this.options!;
        return html`<div class="map-wrap">
            <div class="map" ?inert=${this.mapError !== ""}></div>
            ${
                this.mapError
                    ? html`<div class="cover">
                          ${problem(this.mapError === "webgl" ? "missing" : "unavailable", say(`map_error.${this.mapError}`))}
                      </div>`
                    : this.map
                      ? nothing
                      : html`<div class="cover loading">${say("map.loading")}</div>`
            }
            <div class="corner">
                ${showTimeline && !showPlayer ? html`<div class="plate">${this.date()}</div>` : nothing}
                ${this.map && !this.mapError ? this.where() : nothing}
            </div>
        </div>`;
    }

    /** The day shown, which may be an earlier one than today also when it can't be chosen. */
    private date(): string {
        return dayName(this.view?.start ?? this.shownDay(), this.now, this.hass);
    }

    /** The people not found, on a line as high as the strip it is in place of. */
    private gone(missing: string[]): TemplateResult {
        return html`<div class="look-message gone">
            <ha-icon icon="mdi:help-circle-outline"></ha-icon>
            <div class="look-message-text">
                ${sayer(this.hass)(missing.length === 1 ? "problem.person_missing" : "problem.people_missing")} ${idsInfo(missing)}
            </div>
        </div>`;
    }

    private narrow(): boolean {
        return this.width > 0 && this.width < NARROW_PX;
    }

    /** Where everyone was at the time dragged to or played. */
    private where(): TemplateResult | typeof nothing {
        const { view, at } = this;
        if (!view || at === null) return nothing;
        const say = sayer(this.hass);
        const listed = view.people
            .map(({ stays, color }) => ({ stay: stayAt(stays, at), color }))
            .filter(({ stay }) => view.people.length < MANY_PEOPLE || stay?.kind !== "home");
        if (!listed.length) return nothing;
        return html`<div class="plate where">
            ${listed.map(({ stay, color }) => html`<span style="--who: ${color}"><i></i><b>${placeText(stay, say)}</b></span>`)}
        </div>`;
    }

    private player(): TemplateResult {
        const { hass, view, at } = this;
        const say = sayer(hass);
        const start = view?.start ?? this.shownDay();
        const today = start === this.today();
        // The arrows go on from the day asked for last, which is shown once it has been read.
        const asked = this.chosen ?? start;
        const begins = Math.min(...Object.values(this.places ?? {}).map((fixes) => fixes[0]?.at ?? Infinity));
        const button = (icon: string, label: string, disabled: boolean, click: () => void, extra = "") =>
            html`<button class="round ${extra}" title=${label} aria-label=${label} ?disabled=${disabled} @click=${click}>
                <ha-icon .icon=${icon}></ha-icon>
            </button>`;
        return html`<div class="player">
            ${button(
                this.playing ? "mdi:pause" : "mdi:play",
                say(this.playing ? "player.pause" : "player.play"),
                !view,
                () => this.toggle(),
                "play",
            )}
            <span class="time">${at !== null ? clock(at, hass) : today ? clock(this.now, hass) : say("player.whole_day")}</span>
            ${
                at === null
                    ? nothing
                    : html`<button class="look-pill" @click=${() => this.moveTo(Infinity)}>
                          ${say(today ? "player.now" : "player.whole_day")}
                      </button>`
            }
            <span class="days">
                ${button("mdi:chevron-left", say("player.previous_day"), !(begins < asked), () => this.step(-1))}
                <span class="date">${this.date()}</span>
                ${button("mdi:chevron-right", say("player.next_day"), daysAgo(asked, this.now, zoneOf(hass)) < 1, () => this.step(1))}
            </span>
        </div>`;
    }

    private lanes(): TemplateResult {
        const { hass, view, at } = this;
        const say = sayer(hass);
        const people = view?.people ?? [];
        const { people: ids, showPlayer } = this.options!;
        const share = (time: number) => (view ? ((time - view.start) / (view.end - view.start)) * 100 : 0);
        const shown = at ?? view?.until ?? 0;
        const cursor = view && (at !== null || view.today);
        const told = at === null || showPlayer ? null : share(at);
        const covered = (left: number) =>
            told !== null && (Math.abs(left - told) / 100) * this.stripWidth() < clock(shown, hass).length * HOUR_ROOM_PX;
        const spoken = view
            ? [clock(shown, hass), ...people.map(({ name, stays }) => `${name} ${placeText(stayAt(stays, shown), say)}`)]
            : [];
        return html`<div class="lanes" style="--people: ${ids.filter((id) => hass!.states[id]).length}">
            <div class="faces">
                ${people.map(
                    ({ name, color, picture }) =>
                        html`<span
                            class="face"
                            title=${name}
                            style="border-color: ${color}; background-image: ${picture ? `url('${picture}')` : "none"}"
                            >${picture ? "" : initials(name, 1)}</span
                        >`,
                )}
            </div>
            <div
                class="strips"
                role="slider"
                tabindex="0"
                aria-label=${say("player.time")}
                aria-valuemin="0"
                aria-valuemax="1440"
                aria-valuenow=${view ? Math.round((shown - view.start) / 60) : 0}
                aria-valuetext=${spoken.join(", ")}
                @pointerdown=${this.grab}
                @pointermove=${this.point}
                @pointerleave=${this.leave}
                @keydown=${this.press}
            >
                ${people.map(
                    ({ stays, color }, i) =>
                        html`<div class="strip" data-person=${i} style="--who: ${color}">
                            ${stays.map((stay) => this.segment(stay, share))}
                        </div>`,
                )}
                ${cursor ? html`<span class="cursor" style="left: ${share(shown)}%"></span>` : nothing} ${this.tooltip(share)}
            </div>
            <div class="axis">
                ${
                    view
                        ? AXIS_HOURS.map((hour) => {
                              const time = dayStart(view.start + 12 * 3600, 0, zoneOf(hass), hour);
                              return html`<span style="left: ${share(time)}%" ?hidden=${covered(share(time))}
                                  >${hourName(hour, time, hass)}</span
                              >`;
                          })
                        : nothing
                }
                ${told === null ? nothing : html`<b style="left: ${told}%; transform: translateX(-${told}%)">${clock(shown, hass)}</b>`}
            </div>
        </div>`;
    }

    private stripWidth(): number {
        return this.width - BESIDE_STRIPS_PX - 2 * (this.narrow() ? PAD_PX.narrow : PAD_PX.wide);
    }

    private segment(stay: Stay, share: (time: number) => number): TemplateResult {
        const [left, width] = [share(stay.from), share(stay.to) - share(stay.from)];
        const icon = stay.kind === "zone" && (width / 100) * this.stripWidth() >= ICON_ROOM_PX;
        return html`<i class=${stay.kind} style="left: ${left}%; width: ${width}%"
            >${icon ? html`<ha-icon .icon=${this.view!.icons.get(stay.zone)}></ha-icon>` : nothing}</i
        >`;
    }

    private tooltip(share: (time: number) => number): TemplateResult | typeof nothing {
        const { hass, view, tip } = this;
        const stays = tip && view?.people[tip.person]?.stays;
        const stay = stays?.find(({ from, to }) => tip!.time >= from && tip!.time < to);
        if (!tip || !stay) return nothing;
        const left = share(tip.time);
        // Its near edge follows the pointer, on the side that has the room.
        const side = left > 50 ? `right: ${100 - left}%` : `left: ${left}%`;
        return html`<div class="look-tip" style="${side}; bottom: calc(100% - ${tip.person * PERSON_PX}px)">
            <b>${placeText(stay, sayer(hass))}</b><br />${clock(stay.from, hass)}–${clock(stay.to, hass)},
            ${duration(stay.to - stay.from, hass)}
        </div>`;
    }

    /* ---------------- the map ---------------- */

    private dropMap(): void {
        this.map?.destroy();
        this.map = undefined;
        this.mapped = 0;
    }

    private async startMap(place: HTMLElement): Promise<void> {
        this.mapStarting = true;
        const say = sayer(this.hass);
        const map = new RoutesMap(
            place,
            this.options!.mapStyle,
            this.dark(),
            this.themeColors(),
            {
                "Map.Title": say("map.title"),
                "CooperativeGesturesHandler.WindowsHelpText": say("gestures.windows"),
                "CooperativeGesturesHandler.MacHelpText": say("gestures.mac"),
                "CooperativeGesturesHandler.MobileHelpText": say("gestures.mobile"),
            },
            this.home(),
        );
        try {
            await ensureToken(this.hass!);
            await map.init();
            if (!place.isConnected) {
                map.destroy();
                // There may be a new place already, for a map hidden and shown again.
                this.requestUpdate();
                return;
            }
            this.map = map;
            this.requestUpdate();
        } catch (error) {
            map.destroy();
            this.mapError = error instanceof MapError ? error.reason : "style";
            console.error("people-routes-card:", error);
        } finally {
            this.mapStarting = false;
        }
    }

    /** Puts on the map what the card shows now, when that isn't there already. */
    private draw(): void {
        const { map, view } = this;
        if (!map || !view) return;
        const time = this.at ?? view.until;
        const changed = view !== this.drawn?.view || !this.mapped;
        if (!changed && time === this.drawn?.time) return;
        if (changed) map.setPeople(view.people, view.start !== this.mapped);
        map.setTime(time);
        this.drawn = { view, time };
        this.mapped = view.start;
    }

    private home(): LngLat {
        const { latitude = 0, longitude = 0 } = this.hass?.config ?? {};
        return positionOf(this.hass?.states["zone.home"]?.attributes) ?? [longitude, latitude];
    }

    /** Read inside the card's shadow root: a probe in the card's own light DOM isn't rendered, so the browser computes nothing for it. */
    private themeColors(): Record<string, string> | null {
        const key = `${this.hass?.themes?.theme}|${this.hass?.selectedTheme?.theme}|${this.dark()}`;
        if (key === this.theme?.key) return this.theme.colors;
        const card = this.renderRoot?.querySelector?.("ha-card");
        if (!(card instanceof HTMLElement)) return null;
        this.theme = { key, colors: readThemeColors(card) };
        return this.theme.colors;
    }

    private dark(): boolean {
        return this.hass?.themes?.darkMode === true;
    }

    static styles = [
        unsafeCSS(maplibreCss),
        lookMessage,
        lookPills,
        lookTip,
        css`
            :host {
                display: block;
                height: 100%;
            }
            ha-card {
                /* ha-card's own transition covers every property, so every change in the card's size would animate. */
                transition: none;
                position: relative;
                overflow: hidden;
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                --plate: color-mix(in srgb, var(--card-background-color, #fff) 85%, transparent);
                --muted: var(--secondary-text-color);
                --look-pad: ${PAD_PX.wide}px;
            }
            ha-card.narrow {
                --look-pad: ${PAD_PX.narrow}px;
            }
            ha-card > .look-message {
                padding: 0 var(--look-pad);
            }
            /* Without a line of text inside it, so the icon is centred whatever line height a frontend gives ha-icon. */
            ha-icon {
                flex: none;
                display: flex;
                line-height: 0;
            }

            /* the map */
            .map-wrap {
                position: relative;
                flex: 1 1 0;
                min-height: 0;
                overflow: hidden;
            }
            .map {
                position: absolute;
                inset: 0;
            }
            .cover {
                position: absolute;
                z-index: 3;
                inset: 0;
                display: flex;
                padding: 0 var(--look-pad);
                background: var(--card-background-color);
            }
            .loading {
                align-items: center;
                justify-content: center;
                font-size: 13px;
                color: var(--muted);
            }
            .pin {
                box-sizing: border-box;
                width: 36px;
                height: 36px;
                /* The letters stand on a whole pixel, 23 px from the top, which centres their capitals. */
                padding-top: calc(20.5px - 1cap);
                text-align: center;
                text-box: trim-both cap alphabetic;
                border: 2.5px solid;
                border-radius: 50%;
                background: var(--card-background-color, #fff) center / cover;
                box-shadow:
                    0 0 0 2px var(--card-background-color, #fff),
                    0 2px 8px rgb(0 0 0 / 50%);
                color: var(--primary-text-color);
                font-size: 13px;
                font-weight: 600;
            }
            .pin[hidden] {
                display: none;
            }
            /* Over the cover too, as the day is told also while there is no map. */
            .corner {
                position: absolute;
                z-index: 4;
                top: 10px;
                right: 10px;
                max-width: calc(100% - 20px);
                display: grid;
                grid-template-columns: minmax(0, auto);
                justify-items: end;
                gap: 4px;
                pointer-events: none;
            }
            .plate {
                box-sizing: border-box;
                max-width: 100%;
                padding: 3px 8px;
                border-radius: 8px;
                background: var(--plate);
                font-size: 12px;
                line-height: 18px;
            }
            .where {
                display: grid;
                gap: 1px;
            }
            .where span {
                display: flex;
                align-items: center;
                gap: 6px;
                min-width: 0;
            }
            .where i {
                flex: none;
                width: 8px;
                height: 8px;
                border-radius: 50%;
                background: var(--who);
            }
            .where b {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                font-weight: 400;
            }
            .maplibregl-ctrl-bottom-right .maplibregl-ctrl-attrib {
                margin: 0 10px 10px;
                padding: 0 6px;
                border-radius: 8px;
                background: var(--plate);
                font: 11px/18px var(--ha-font-family-body, Roboto, sans-serif);
                color: var(--muted);
            }
            .maplibregl-ctrl-attrib a {
                color: inherit;
            }

            /* the player */
            .under {
                flex: none;
                padding: 8px var(--look-pad) 10px;
            }
            /*
             * With no map the room left over goes between the two parts, 12 px at most, and then around them. The padding
             * stays less than a card's 16 px at the top and the bottom, as that would make a card of two people a row higher.
             */
            .bare .under {
                flex: 1;
                /* Its least height would have the whole gap in it. */
                min-height: 0;
                display: grid;
                grid-template: auto minmax(0, 12px) auto / minmax(0, 1fr);
                align-content: center;
            }
            .bare .lanes {
                grid-row: 3;
            }
            .bare .gone {
                grid-row: 4;
            }
            /* Only the map needs clipping, and a tooltip over the topmost strip may reach past the card. */
            ha-card.bare {
                overflow: visible;
            }
            .player {
                display: flex;
                align-items: center;
                height: 32px;
                white-space: nowrap;
            }
            .day {
                text-align: end;
                font-size: 13px;
                line-height: 20px;
                color: var(--primary-text-color);
            }
            :is(.player, .day) + .lanes {
                margin-top: 6px;
            }
            .round {
                flex: none;
                display: grid;
                place-items: center;
                width: 32px;
                height: 32px;
                padding: 0;
                border: 0;
                border-radius: 50%;
                background: none;
                color: var(--muted);
                line-height: 0;
                cursor: pointer;
                --mdc-icon-size: 20px;
            }
            .round:disabled {
                cursor: default;
                opacity: 0.35;
            }
            /* The button's icon starts where the faces do. */
            .play {
                margin-left: -6px;
                color: var(--state-icon-color, var(--muted));
            }
            .time {
                margin-left: 4px;
                font-size: 16px;
                line-height: 24px;
                font-variant-numeric: tabular-nums;
                color: var(--primary-text-color);
            }
            .player .look-pill {
                margin-left: 10px;
            }
            .days {
                display: flex;
                align-items: center;
                margin: 0 -6px 0 auto;
            }
            .date {
                min-width: 52px;
                text-align: center;
                font-size: 13px;
                line-height: 20px;
                color: var(--primary-text-color);
            }

            /* the strips */
            .lanes {
                display: grid;
                grid-template-columns: 20px minmax(0, 1fr);
                column-gap: 8px;
            }
            .faces,
            .strips {
                height: calc(var(--people) * 24px - 4px);
            }
            .faces {
                display: grid;
                align-content: start;
                gap: 4px;
            }
            .face {
                box-sizing: border-box;
                width: 20px;
                height: 20px;
                /* As on a pin, 14 px from the top. */
                padding-top: calc(12.5px - 1cap);
                text-align: center;
                text-box: trim-both cap alphabetic;
                border: 1.5px solid;
                border-radius: 50%;
                background: center / cover;
                font-size: 11px;
                line-height: 1;
                font-weight: 600;
                color: var(--primary-text-color);
            }
            .strips {
                position: relative;
                box-sizing: border-box;
                display: grid;
                align-content: start;
                gap: 10px;
                padding: 3px 0;
                border-radius: 4px;
                cursor: ew-resize;
                /* A swipe up or down over it still scrolls the page. */
                touch-action: pan-y;
                user-select: none;
            }
            .strip {
                position: relative;
                box-sizing: border-box;
                height: 14px;
                overflow: hidden;
                border-radius: 4px;
                background: color-mix(in srgb, var(--muted) 6%, transparent);
            }
            /* Over the parts, so they don't cover it. */
            .strip::after {
                content: "";
                position: absolute;
                inset: 0;
                border: 1px solid color-mix(in srgb, var(--muted) 22%, transparent);
                border-radius: inherit;
                pointer-events: none;
            }
            .strip i {
                position: absolute;
                top: 0;
                bottom: 0;
                display: grid;
                place-items: center;
                overflow: hidden;
            }
            .strip .home {
                background: color-mix(in srgb, var(--who) 20%, transparent);
            }
            .strip .zone {
                background: var(--who);
                color: #fff;
                --mdc-icon-size: 11px;
            }
            .strip .away {
                background: repeating-linear-gradient(135deg, var(--who) 0 2px, color-mix(in srgb, var(--who) 30%, transparent) 2px 5px);
            }
            .strip .travel {
                top: 5px;
                bottom: 5px;
                background: color-mix(in srgb, var(--who) 75%, var(--primary-text-color));
            }
            .cursor {
                position: absolute;
                top: 0;
                bottom: 0;
                width: 2px;
                margin-left: -1px;
                border-radius: 1px;
                background: var(--primary-text-color);
                pointer-events: none;
            }
            /* Over the map's corner, which it reaches where there is no player between them. */
            .look-tip {
                z-index: 5;
            }
            .look-tip b {
                font-weight: 600;
            }
            .axis {
                grid-column: 2;
                position: relative;
                box-sizing: border-box;
                height: 18px;
                padding-top: 4px;
                font-size: 10.5px;
                line-height: 14px;
                white-space: nowrap;
                color: var(--muted);
            }
            .axis span {
                position: absolute;
                transform: translateX(-50%);
            }
            .axis span:first-child {
                transform: none;
            }
            .axis span:last-of-type {
                transform: translateX(-100%);
            }
            /* The time dragged to, among the hours, where there is no player to tell it. */
            .axis b {
                position: absolute;
                font-weight: 600;
                font-variant-numeric: tabular-nums;
                color: var(--primary-text-color);
            }
            .gone {
                height: 20px;
                margin-top: 4px;
            }

            :is(.round, .strips):focus-visible {
                outline: 2px solid var(--primary-color);
                outline-offset: 1px;
            }
            @media (hover: hover) {
                .round:not(:disabled):hover {
                    color: var(--primary-text-color);
                    background: color-mix(in srgb, var(--muted) 12%, transparent);
                }
            }
        `,
    ];
}

// A copy loaded twice, such as one installed by hand beside the Marketplace's, registers only once.
if (!customElements.get("people-routes-card")) customElements.define("people-routes-card", PeopleRoutesCard);
