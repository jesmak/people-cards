/**
 * A person's photo with where they are and since when under it, and their phone's battery and distance to home on it. The
 * photo turns grey while its person is away.
 */
import { LitElement, css, html, nothing } from "lit";
import type { PropertyValues, TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";

import { GestureDetector, isTappable, type Gesture } from "./actions";
import { batteryOf, findBattery } from "./battery";
import { distance, percent, sayer, sinceText } from "./format";
import { entityName, type HomeAssistant } from "./hass";
import { joinFixes, readPlaces, readPositions, timeNow, withLive } from "./history";
import { cardSize, gridRows, heightStyle, rowsHeight, type SizeConfig } from "./list-size";
import { lookMessage, problem } from "./look";
import { checkSize, parsePhoto, type ActionOptions, type PhotoOptions } from "./options";
import { pictureOf, placeIcon, placeText } from "./places";
import { distanceM, positionOf, staysOf, type Fix, type Stay } from "./track";
import "./person-photo-card-editor";

/** The card's height in a sections view's rows, unless it is held to more. */
const ROWS = 3;
/** How often the card looks again at what time alone changes: a day that turns, a stop that has lasted long enough. */
const TICK_MS = 30_000;
/** How far back positions are read to tell a stop from being on the way. */
const POSITIONS_S = 24 * 3600;
/** How old the address of a photo from Home Assistant's media can get. Home Assistant signs it for 24 hours. */
const MEDIA_MS = 12 * 3600_000;

export class PersonPhotoCard extends LitElement {
    @property({ attribute: false }) public hass?: HomeAssistant;
    /** "grid" in a sections view, where the rows set in its layout tab hold the card to a height. */
    @property({ attribute: false }) public layout?: string;

    @state() private options?: PhotoOptions;
    /** The person's recorded history, or undefined until it has been read. */
    @state() private fixes?: Fix[];
    /** The address of a photo picked from Home Assistant's media, once it has told it. */
    @state() private media = "";
    /** When the address was last asked for. */
    private mediaAt = 0;
    /** Pictures that couldn't be loaded. */
    @state() private broken: string[] = [];

    private config: SizeConfig & ActionOptions = {};
    private ticker?: ReturnType<typeof setInterval>;
    private failed = false;
    /** Whether the recorder had anything of the person. One left out of it has only what the card itself has seen. */
    private recorded = false;
    /** Counts the reads, so an answer to an older one is dropped. */
    private reads = 0;
    /** The battery found for the person as they are now, kept as finding it goes through every entity. */
    private found?: { entities: HomeAssistant["entities"]; person: HomeAssistant["states"][string]; sensor: string };
    private readonly gestures = new GestureDetector(
        () => this.config,
        (gesture) => this.act(gesture),
    );

    public static getConfigElement(): HTMLElement {
        return document.createElement("person-photo-card-editor");
    }

    public static getStubConfig(hass?: HomeAssistant): Record<string, unknown> {
        return { entity: Object.keys(hass?.states ?? {}).find((id) => id.startsWith("person.")) ?? "" };
    }

    public setConfig(config: Record<string, unknown>): void {
        const options = parsePhoto(config);
        checkSize(config, ROWS);
        const before = this.options;
        this.config = config;
        this.options = options;
        if (before && before.entity !== options.entity) this.fixes = undefined;
        if (before?.image !== options.image) {
            this.media = "";
            this.mediaAt = 0;
        }
        if (before && this.hass) this.load();
    }

    public getCardSize(): number {
        return heightStyle(this.config, "grid") ? cardSize(this.config) : Math.ceil(rowsHeight(ROWS) / 50);
    }

    public getGridOptions(): Record<string, unknown> {
        return { columns: 6, min_columns: 6, max_columns: 12, rows: gridRows(this.config) ?? ROWS, min_rows: ROWS };
    }

    public connectedCallback(): void {
        super.connectedCallback();
        this.ticker = setInterval(() => {
            if (this.failed) void this.readHistory();
            void this.readMedia();
            // After a restart the phone's sensors can come later than the person.
            if (!this.found?.sensor) this.found = undefined;
            this.requestUpdate();
        }, TICK_MS);
        // Put back on the page. The first time, the card starts when it gets its hass.
        if (this.hasUpdated && this.hass) this.start();
    }

    public disconnectedCallback(): void {
        super.disconnectedCallback();
        clearInterval(this.ticker);
        this.gestures.dispose();
        this.hass?.connection.removeEventListener("ready", this.reload);
    }

    protected shouldUpdate(changed: PropertyValues): boolean {
        const before = changed.get("hass") as HomeAssistant | undefined;
        if (!before || changed.size > 1 || !this.hass || !this.options) return true;
        // Home Assistant hands the card every state change in the house; only these are drawn.
        const { entity } = this.options;
        return (
            before.locale !== this.hass.locale ||
            before.entities !== this.hass.entities ||
            [entity, this.batterySensor(), "zone.home"].some((id) => before.states[id] !== this.hass!.states[id])
        );
    }

    protected willUpdate(changed: PropertyValues): void {
        if (!changed.has("hass") || !this.hass || !this.options) return;
        if (!changed.get("hass")) this.start();
        else if (this.fixes) this.fixes = withLive(this.fixes, this.hass, this.options.entity);
    }

    private start(): void {
        // After a break in the connection the states that came meanwhile are missing, so they are read again.
        this.hass!.connection.addEventListener("ready", this.reload);
        this.reload();
    }

    /** A restart of Home Assistant ends the addresses it has signed, and pictures asked for during it couldn't be loaded. */
    private readonly reload = (): void => {
        this.mediaAt = 0;
        if (this.broken.length) this.broken = [];
        this.load();
    };

    private load(): void {
        void this.readHistory();
        void this.readMedia();
    }

    private async readHistory(): Promise<void> {
        const { hass, options } = this;
        if (!hass || !options?.entity) return;
        const read = ++this.reads;
        const [now, people] = [Date.now() / 1000, [options.entity]];
        try {
            const [places, positions] = await Promise.all([
                readPlaces(hass, people, now),
                readPositions(hass, people, now - POSITIONS_S, now),
            ]);
            if (read !== this.reads) return;
            const fixes = joinFixes(places[options.entity], positions[options.entity]);
            this.failed = false;
            this.recorded = fixes.length > 0;
            this.fixes = withLive(fixes, this.hass!, options.entity);
        } catch (error) {
            if (read !== this.reads) return;
            this.failed = true;
            console.warn(`person-photo-card: the history of ${options.entity} couldn't be read, trying again soon`, error);
        }
    }

    /** A photo from Home Assistant's media is given by its ID. Its address is asked for, and again before it gets old. */
    private async readMedia(): Promise<void> {
        const id = this.options?.image ?? "";
        if (!this.hass || !id.startsWith("media-source://") || Date.now() - this.mediaAt < MEDIA_MS) return;
        this.mediaAt = Date.now();
        try {
            const { url } = await this.hass.connection.sendMessagePromise<{ url: string }>({
                type: "media_source/resolve_media",
                media_content_id: id,
            });
            if (id !== this.options?.image) return;
            this.media = url;
            if (this.broken.includes(id)) this.broken = this.broken.filter((address) => address !== id);
        } catch (error) {
            console.warn(`person-photo-card: the photo ${id} couldn't be found`, error);
            this.broken = [...this.broken, id];
        }
    }

    protected render(): TemplateResult | typeof nothing {
        const { hass, options } = this;
        if (!hass || !options) return nothing;
        const height = heightStyle(this.config, this.layout) || `height: ${rowsHeight(ROWS)}px`;
        const say = sayer(hass);
        if (!options.entity) return html`<ha-card style=${height}>${problem("setup", say("problem.no_person"))}</ha-card>`;
        const person = hass.states[options.entity];
        if (!person) {
            return html`<ha-card style=${height}>${problem("missing", say("problem.person_missing"), { ids: [options.entity] })}</ha-card>`;
        }

        const { stay, since } = this.now(person.state);
        const place = stay || this.fixes || this.failed ? placeText(stay, say) : "";
        const away = person.state !== "home" && person.state !== "unknown" && person.state !== "unavailable";
        const pills = this.pills(away, person.attributes);
        const spoken = [entityName(hass, options.entity), place, since, ...pills.map(({ name, text }) => `${name} ${text}`)].filter(
            Boolean,
        );
        const { hold_action, double_tap_action } = this.config;
        const acts = isTappable(this.config) || [hold_action, double_tap_action].some((action) => action && action.action !== "none");
        return html`
            <ha-card class=${classMap({ away })} style=${height}>
                <div class="photo">
                    ${this.photo()}
                    ${
                        pills.length
                            ? html`<div class=${`pills ${options.pills}`}>
                                  ${pills.map(
                                      ({ icon, text, low }) =>
                                          html`<span class=${classMap({ pill: true, low })}
                                              ><ha-icon .icon=${icon}></ha-icon>${text}</span
                                          >`,
                                  )}
                              </div>`
                            : nothing
                    }
                </div>
                <div class="text">
                    <div class="place">
                        ${stay ? html`<ha-icon .icon=${placeIcon(stay, hass)}></ha-icon>` : nothing}<span title=${place}>${place}</span>
                    </div>
                    <div class="since" title=${since}>${since}</div>
                </div>
                ${
                    acts
                        ? html`<button
                              class="press"
                              aria-label=${spoken.join(", ")}
                              title=${[place, since].filter(Boolean).join(", ")}
                              @pointerdown=${(event: PointerEvent) => this.gestures.pointerDown(event)}
                              @pointerup=${() => this.gestures.pointerUp()}
                              @pointercancel=${() => this.gestures.pointerUp()}
                              @pointerleave=${() => this.gestures.pointerUp()}
                              @click=${() => this.gestures.click()}
                          ></button>`
                        : nothing
                }
            </ha-card>
        `;
    }

    /**
     * Where the person is and since when. Without a history all there is is the state itself, which doesn't tell a stop
     * from being on the way.
     */
    private now(current: string): { stay?: Stay; since: string } {
        const now = timeNow([this.fixes ?? []]);
        if (this.fixes?.length) {
            const stays = staysOf(this.fixes, now);
            const stay = stays[stays.length - 1];
            const known = stays.length > 1;
            if (stay) return { stay, since: known || this.recorded ? sinceText(stay.from, known, now, this.hass) : "" };
        }
        if (current === "unknown" || current === "unavailable" || (current === "not_home" && !this.fixes && !this.failed))
            return { since: "" };
        const kind = current === "home" ? "home" : current === "not_home" ? "away" : "zone";
        return { stay: { kind, zone: kind === "zone" ? current : "", from: now, to: now }, since: "" };
    }

    private pills(away: boolean, attributes: Record<string, unknown>): { name: string; icon: string; text: string; low: boolean }[] {
        const { hass, options } = this;
        const say = sayer(hass);
        const pills = [];
        const sensor = this.batterySensor();
        if (sensor) {
            const { level, icon, low } = batteryOf(hass!, sensor);
            pills.push({ name: say("pill.battery"), icon, text: level === null ? "–" : percent(level, hass), low });
        }
        const [here, home] = [positionOf(attributes), positionOf(hass!.states["zone.home"]?.attributes)];
        if (options!.showDistance && away && here && home) {
            pills.push({ name: say("pill.distance"), icon: "mdi:home-outline", text: distance(distanceM(here, home), hass), low: false });
        }
        return pills;
    }

    /** The battery's sensor, or "" when there is none to show. */
    private batterySensor(): string {
        const { showBattery, battery, entity } = this.options!;
        if (!showBattery) return "";
        if (battery) return battery;
        const { entities, states } = this.hass!;
        if (!this.found || this.found.entities !== entities || this.found.person !== states[entity]) {
            this.found = { entities, person: states[entity], sensor: findBattery(this.hass!, entity) };
        }
        return this.found.sensor;
    }

    private photo(): TemplateResult {
        const { image, entity, imageX, imageY, imageZoom } = this.options!;
        const own = image.startsWith("media-source://") ? this.media : image;
        const waiting = image !== "" && !own && !this.broken.includes(image);
        const picture = [own, pictureOf(this.hass!, entity)].find((address) => address && !this.broken.includes(address));
        if (waiting) return html``;
        if (!picture) return html`<ha-icon class="nobody" icon="mdi:account"></ha-icon>`;
        const at = `${imageX}% ${imageY}%`;
        return html`<img
            src=${picture}
            alt=""
            style="object-position: ${at}; transform-origin: ${at}; transform: scale(${imageZoom / 100})"
            @error=${() => (this.broken = [...this.broken, picture])}
        />`;
    }

    private act(gesture: Gesture): void {
        const { entity, tap_action, hold_action, double_tap_action } = this.config;
        this.dispatchEvent(
            new CustomEvent("hass-action", {
                detail: { config: { entity, tap_action, hold_action, double_tap_action }, action: gesture },
                bubbles: true,
                composed: true,
            }),
        );
    }

    static styles = [
        lookMessage,
        css`
            :host {
                display: block;
                height: 100%;
                container-type: inline-size;
            }
            ha-card {
                /* ha-card's own transition covers every property, so every change in the card's size would animate. */
                transition: none;
                position: relative;
                overflow: hidden;
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                --look-pad: 16px;
            }
            @container (max-width: 399px) {
                ha-card {
                    --look-pad: 12px;
                }
            }
            .look-message {
                padding: 0 var(--look-pad);
            }
            .photo {
                position: relative;
                flex: 1 1 0;
                min-height: 0;
                overflow: hidden;
                display: grid;
                place-items: center;
                background: color-mix(in srgb, var(--secondary-text-color) 12%, transparent);
            }
            img {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                object-fit: cover;
            }
            img,
            .nobody {
                transition: filter 0.6s ease-out;
            }
            .away :is(img, .nobody) {
                filter: grayscale(0.9) brightness(0.65);
            }
            .nobody {
                color: var(--state-icon-color, var(--secondary-text-color));
                --mdc-icon-size: 72px;
            }
            /* Without a line of text inside it, so the icon is centred whatever line height a frontend gives ha-icon. */
            ha-icon {
                flex: none;
                display: flex;
                line-height: 0;
            }

            .pills {
                position: absolute;
                inset: 8px;
                display: flex;
                gap: 4px;
            }
            .pills:is(.top, .bottom) {
                justify-content: space-between;
                align-items: flex-start;
            }
            .pills.bottom {
                align-items: flex-end;
            }
            .pills:not(.top, .bottom) {
                flex-direction: column;
                align-items: flex-start;
            }
            .pills:is(.bottom_left, .bottom_right) {
                justify-content: flex-end;
            }
            .pills:is(.top_right, .bottom_right) {
                align-items: flex-end;
            }
            .pill {
                display: flex;
                align-items: center;
                gap: 3px;
                padding: 1px 8px 1px 5px;
                border-radius: 999px;
                background: color-mix(in srgb, var(--card-background-color, #fff) 85%, transparent);
                color: var(--primary-text-color);
                font-size: 12px;
                line-height: 18px;
                white-space: nowrap;
                --mdc-icon-size: 14px;
            }
            .pill ha-icon {
                color: var(--state-icon-color, var(--secondary-text-color));
            }
            .pill.low ha-icon {
                color: var(--warning-color, #ffa600);
            }

            .text {
                flex: none;
                padding: 10px var(--look-pad) 8px;
            }
            .place {
                display: flex;
                align-items: center;
                gap: 5px;
                height: 20px;
                font-size: 14px;
                line-height: 20px;
                font-weight: 600;
                color: var(--primary-text-color);
                --mdc-icon-size: 16px;
            }
            .place ha-icon {
                color: var(--state-icon-color, var(--secondary-text-color));
            }
            .place span,
            .since {
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }
            .since {
                height: 16px;
                font-size: 12px;
                line-height: 16px;
                color: var(--secondary-text-color);
            }

            .press {
                position: absolute;
                inset: 0;
                padding: 0;
                border: 0;
                border-radius: inherit;
                background: none;
                cursor: pointer;
                touch-action: manipulation;
            }
            .press:focus-visible {
                outline: 2px solid var(--primary-color);
                outline-offset: -2px;
            }
            @media (hover: hover) {
                ha-card:has(.press:hover) .text {
                    background: color-mix(in srgb, var(--secondary-text-color) 12%, transparent);
                }
            }
            @media (prefers-reduced-motion: reduce) {
                img,
                .nobody {
                    transition: none;
                }
            }
        `,
    ];
}

// A copy loaded twice, such as one installed by hand beside the Marketplace's, registers only once.
if (!customElements.get("person-photo-card")) customElements.define("person-photo-card", PersonPhotoCard);
