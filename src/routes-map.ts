/**
 * The routes card's map: MapLibre on Home Assistant's base map (map-tiles.ts), with each person's way through the day as
 * a line in their colour and their picture where they were at the time shown.
 */
import { AttributionControl, LngLatBounds, Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import type { Feature, FeatureCollection } from "geojson";
import type { GeoJSONSource, StyleSpecification } from "maplibre-gl";
// The worker is carried as text and started from a blob, so the card stays one file, as HACS installs it.
import workerSource from "maplibre-gl/dist/maplibre-gl-worker.mjs?raw";

import { loadStyle, MapError, onTokenChange, refreshToken, transformRequest } from "./map-tiles";
import type { MapStyle } from "./options";
import { initials } from "./places";
import { pathUntil, pointAt, type LngLat, type Track } from "./track";

export interface DrawnPerson {
    id: string;
    name: string;
    color: string;
    picture: string;
    track: Track;
}

/** The whole day's ways, and what of them has been travelled by the time shown, drawn over them. */
const LINES = { whole: 0.3, done: 0.95 };
type Line = keyof typeof LINES;

/** A pin with its ring, and how near each other two pins' centres can be before they are set side by side. */
const PIN_PX = 36;
const PIN_GAP_PX = 34;
/** The least a pin's centre keeps from the map's edge while its place is on the map. */
const PIN_EDGE_PX = PIN_PX / 2 + 4;
/** The day's ways keep this far from the map's edges, so a pin on one is whole and clear of the map's credits. */
const FIT_PADDING = { top: 40, right: 36, bottom: 48, left: 36 };
/** The closest the map goes by itself, for a day spent in one place. */
const FIT_ZOOM = 13;
/** How often the lines are handed to MapLibre while a day is played, which costs more than moving the pins. */
const LINES_MS = 66;
/** How long after a refused tile a new token may be asked for again, and after a style that couldn't be loaded the style. */
const RETRY_MS = 30_000;

let workerReady = false;

function ensureWorker(): void {
    if (workerReady) return;
    workerReady = true;
    setWorkerUrl(URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" })));
}

export class RoutesMap {
    private map?: MapLibreMap;
    private people: DrawnPerson[] = [];
    private pins = new Map<string, Marker>();
    private time = 0;
    private data: Record<Line, FeatureCollection> = { whole: collection([]), done: collection([]) };
    private linesDue?: ReturnType<typeof setTimeout>;
    /** What the map was last fitted to. */
    private fitted = "";
    /** The viewer has moved the map themselves, so it isn't moved from under them until another day is shown. */
    private moved = false;
    private styleRequest = 0;
    /** When the style couldn't be loaded, or 0 when it could. */
    private styleFailedAt = 0;
    private styleReady = false;
    private refused = false;
    private lastRecovery = 0;
    private unsubscribe?: () => void;
    private resizer?: ResizeObserver;
    private destroyed = false;

    constructor(
        private readonly container: HTMLElement,
        private style: MapStyle,
        private dark: boolean,
        private theme: Record<string, string> | null,
        /** MapLibre's UI strings by its own IDs, read once when the map is made. */
        private readonly locale: Record<string, string>,
        private readonly home: LngLat,
    ) {}

    /** Throws when the map can't be drawn: no WebGL, or no tiles from Home Assistant. */
    async init(): Promise<void> {
        if (!document.createElement("canvas").getContext("webgl2")) throw new MapError("webgl", "WebGL 2 is not available");
        ensureWorker();
        const style = await loadStyle(this.style, this.dark, this.theme);
        if (this.destroyed) return;
        const map = new MapLibreMap({
            container: this.container,
            style,
            center: this.home,
            zoom: FIT_ZOOM,
            attributionControl: false,
            // The wheel and a one-finger drag scroll the page, so the map doesn't trap it. Ctrl and two fingers move the map.
            cooperativeGestures: true,
            locale: this.locale,
            dragRotate: false,
            pitchWithRotate: false,
            touchPitch: false,
            transformRequest: (url) => transformRequest(url),
            trackResize: false,
        });
        this.map = map;
        map.addControl(new AttributionControl({ compact: false }), "bottom-right");
        map.touchZoomRotate.disableRotation();
        map.keyboard.disableRotation();
        this.resizer = new ResizeObserver(() => {
            map.resize();
            this.fit(true);
        });
        this.resizer.observe(this.container);
        map.on("movestart", (event) => {
            if (event.originalEvent) this.moved = true;
        });
        map.on("move", () => this.placePins());

        // A refused TileJSON isn't asked for again, so the style is set again once there is a new token. 403 is an old
        // token, 404 a proxy not registered yet after a restart, and no status a network error.
        map.on("error", (event) => {
            const status = (event.error as { status?: number } | undefined)?.status;
            const recovers = status === undefined || status === 403 || status === 404;
            if (recovers && Date.now() - this.lastRecovery < RETRY_MS) return;
            // MapLibre logs its errors itself only while nothing listens for them.
            console.warn("people-routes-card: the map reported an error", event.error);
            if (!recovers) return;
            this.lastRecovery = Date.now();
            this.refused = true;
            void refreshToken();
        });
        this.unsubscribe = onTokenChange(() => {
            if (!this.refused) return;
            this.refused = false;
            void this.setStyle(this.style, this.dark, this.theme, true);
        });
        // A new style drops every source and layer, so the lines are added again whenever one has loaded.
        const loaded = new Promise<void>((resolve) => {
            map.on("style.load", () => {
                this.styleReady = true;
                this.addLines();
                resolve();
            });
        });
        // Marks the map drawn, for whatever waits for it, such as the README's screenshots.
        map.on("idle", () => (this.container.dataset.mapReady = ""));
        await loaded;
    }

    async setStyle(style: MapStyle, dark: boolean, theme: Record<string, string> | null, force = false): Promise<void> {
        const same = style === this.style && dark === this.dark && JSON.stringify(theme) === JSON.stringify(this.theme);
        const retry = this.styleFailedAt > 0 && Date.now() - this.styleFailedAt >= RETRY_MS;
        if (!this.map || (same && !force && !retry)) return;
        delete this.container.dataset.mapReady;
        Object.assign(this, { style, dark, theme });
        const request = ++this.styleRequest;
        this.styleFailedAt = 0;
        let loaded: StyleSpecification;
        try {
            loaded = await loadStyle(style, dark, theme);
        } catch (error) {
            // The map keeps the style it has, and an update after a while asks for this one again.
            if (request === this.styleRequest) this.styleFailedAt = Date.now();
            console.warn(`people-routes-card: the ${style} map style couldn't be loaded`, error);
            return;
        }
        if (this.destroyed || request !== this.styleRequest) return;
        this.styleReady = false;
        this.map.setStyle(loaded, { diff: false });
    }

    /** Shows these people's ways. A new day (`fresh`) moves the map to it even when the viewer has moved it. */
    setPeople(people: DrawnPerson[], fresh: boolean): void {
        this.people = people;
        if (fresh) {
            this.moved = false;
            this.fitted = "";
        }
        this.data.whole = this.lines(LINES.whole, ({ track }) => track.map(({ position }) => position));
        this.send("whole");
        const shown = new Set(people.map(({ id }) => id));
        for (const [id, pin] of this.pins) {
            if (shown.has(id)) continue;
            pin.remove();
            this.pins.delete(id);
        }
        for (const person of people) this.dressPin(person);
        this.fit(false);
    }

    /** Moves everyone to where they were at a time. */
    setTime(time: number): void {
        this.time = time;
        this.placePins();
        this.linesDue ??= setTimeout(() => {
            this.linesDue = undefined;
            this.data.done = this.lines(LINES.done, ({ track }) => pathUntil(track, this.time));
            this.send("done");
        }, LINES_MS);
    }

    destroy(): void {
        this.destroyed = true;
        clearTimeout(this.linesDue);
        this.resizer?.disconnect();
        this.unsubscribe?.();
        this.map?.remove();
        this.map = undefined;
        this.pins.clear();
    }

    private lines(opacity: number, path: (person: DrawnPerson) => LngLat[]): FeatureCollection {
        return collection(
            this.people.flatMap((person) => {
                const coordinates = path(person);
                if (coordinates.length < 2) return [];
                return [{ type: "Feature", geometry: { type: "LineString", coordinates }, properties: { color: person.color, opacity } }];
            }),
        );
    }

    private send(line: Line): void {
        if (this.styleReady) (this.map?.getSource(`people-${line}`) as GeoJSONSource | undefined)?.setData(this.data[line]);
    }

    /** The lines' sources and layers, under the base map's names, so a road's or a town's shows through a line. */
    private addLines(): void {
        const map = this.map!;
        const label = map.getStyle().layers.find((layer) => layer.type === "symbol")?.id;
        for (const line of Object.keys(LINES) as Line[]) {
            const id = `people-${line}`;
            if (map.getSource(id)) continue;
            map.addSource(id, { type: "geojson", data: this.data[line] });
            map.addLayer(
                {
                    id,
                    type: "line",
                    source: id,
                    layout: { "line-join": "round", "line-cap": "round" },
                    paint: { "line-color": ["get", "color"], "line-opacity": ["get", "opacity"], "line-width": 3 },
                },
                label,
            );
        }
    }

    private dressPin(person: DrawnPerson): void {
        if (!this.map) return;
        let pin = this.pins.get(person.id);
        if (!pin) {
            const element = document.createElement("div");
            element.className = "pin";
            pin = new Marker({ element }).setLngLat(person.track[0]?.position ?? this.home).addTo(this.map);
            this.pins.set(person.id, pin);
        }
        const element = pin.getElement();
        element.title = person.name;
        element.style.borderColor = person.color;
        element.style.backgroundImage = person.picture ? `url("${person.picture}")` : "";
        element.textContent = person.picture ? "" : initials(person.name);
    }

    /**
     * Puts the pins where their people were, those that would cover each other side by side around the middle of their
     * places. One at the map's edge is kept whole.
     */
    private placePins(): void {
        const map = this.map;
        if (!map) return;
        const { clientWidth: width, clientHeight: height } = this.container;
        const spots = this.people.flatMap((person) => {
            const point = pointAt(person.track, this.time);
            const pin = this.pins.get(person.id);
            if (pin) pin.getElement().hidden = !point;
            return point && pin ? [{ pin, point, at: map.project(point) }] : [];
        });
        const groups: (typeof spots)[] = [];
        for (const spot of spots) {
            const near = groups.filter((group) => group.some(({ at }) => Math.hypot(at.x - spot.at.x, at.y - spot.at.y) < PIN_GAP_PX));
            const rest = groups.filter((group) => !near.includes(group));
            groups.splice(0, groups.length, ...rest, [...near.flat(), spot]);
        }
        for (const group of groups) {
            const middle = {
                x: group.reduce((sum, { at }) => sum + at.x, 0) / group.length,
                y: group.reduce((sum, { at }) => sum + at.y, 0) / group.length,
            };
            // In the order of the list, so two people who meet don't swap sides from one frame to the next.
            spots
                .filter((spot) => group.includes(spot))
                .forEach(({ pin, point, at }, i) => {
                    const x = middle.x + (i - (group.length - 1) / 2) * PIN_GAP_PX;
                    const y = middle.y;
                    const visible = at.x >= 0 && at.x <= width && at.y >= 0 && at.y <= height;
                    const keep = (value: number, size: number) => Math.min(Math.max(value, PIN_EDGE_PX), size - PIN_EDGE_PX);
                    pin.setLngLat(point).setOffset(visible ? [keep(x, width) - at.x, keep(y, height) - at.y] : [x - at.x, y - at.y]);
                });
        }
    }

    /** Moves the map to show everyone's day, when that has changed or the map's size has. */
    private fit(resized: boolean): void {
        if (!this.map || this.moved || !this.container.clientHeight) return;
        const positions = this.people.flatMap(({ track }) => track.map(({ position }) => position));
        const bounds = positions.reduce((all, position) => all.extend(position), new LngLatBounds());
        const key = positions.length ? String(bounds) : "";
        if (!key || (!resized && key === this.fitted)) return;
        this.fitted = key;
        // On a low map they come nearer the edges, or there would be no room left for them.
        const most = this.container.clientHeight / 4;
        const padding = { ...FIT_PADDING, top: Math.min(FIT_PADDING.top, most), bottom: Math.min(FIT_PADDING.bottom, most) };
        this.map.fitBounds(bounds, { padding, maxZoom: FIT_ZOOM, animate: false });
        this.placePins();
    }
}

function collection(features: Feature[]): FeatureCollection {
    return { type: "FeatureCollection", features };
}
