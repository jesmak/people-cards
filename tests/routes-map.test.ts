import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LngLat } from "../src/track";

/** A map of 300 by 200 px where a degree is 100 px, with its middle at 0, 0 until it is fitted to something. */
const fake = vi.hoisted(() => ({
    fits: 0,
    /** The styles asked for, and whether they can't be loaded. */
    styles: 0,
    down: false,
    tokens: 0,
    pins: [] as { element: HTMLElement; offset: number[] }[],
    listeners: {} as Record<string, (event: { originalEvent?: Event; error?: unknown }) => void>,
}));
vi.mock("maplibre-gl", () => ({
    setWorkerUrl: () => {},
    AttributionControl: class {},
    LngLatBounds: class {
        private all: string[] = [];
        extend(position: number[]) {
            this.all.push(String(position));
            return this;
        }
        toString() {
            return this.all.join(" ");
        }
    },
    Map: class {
        touchZoomRotate = { disableRotation: () => {} };
        keyboard = { disableRotation: () => {} };
        addControl() {}
        resize() {}
        remove() {}
        setStyle() {}
        getSource() {}
        addSource() {}
        addLayer() {}
        getStyle() {
            return { layers: [] };
        }
        on(name: string, listener: (event: object) => void) {
            fake.listeners[name] = listener;
            if (name === "style.load") listener({});
        }
        project([lng, lat]: number[]) {
            return { x: 150 + lng * 100, y: 100 - lat * 100 };
        }
        fitBounds() {
            fake.fits += 1;
        }
    },
    Marker: class {
        private pin: { element: HTMLElement; offset: number[] };
        constructor({ element }: { element: HTMLElement }) {
            this.pin = { element, offset: [] };
            fake.pins.push(this.pin);
        }
        setLngLat() {
            return this;
        }
        addTo() {
            return this;
        }
        getElement() {
            return this.pin.element;
        }
        setOffset(offset: number[]) {
            this.pin.offset = offset;
        }
        remove() {}
    },
}));
vi.mock("../src/map-tiles", () => ({
    loadStyle: async () => {
        fake.styles += 1;
        if (fake.down) throw new Error("made up");
        return {};
    },
    MapError: Error,
    onTokenChange: () => () => {},
    refreshToken: async () => {
        fake.tokens += 1;
    },
    transformRequest: () => undefined,
}));

const { RoutesMap } = await import("../src/routes-map");

let map: InstanceType<typeof RoutesMap>;

/** Each person as one who has stayed in one place. */
const people = (...places: LngLat[]) =>
    places.map((position, i) => ({ id: `person.p${i}`, name: `P${i}`, color: "red", picture: "", track: [{ at: 0, position }] }));
/** How far from their places the pins are drawn, in the order of the list. */
function offsets(...places: LngLat[]): number[][] {
    map.setPeople(people(...places), true);
    map.setTime(1);
    return fake.pins.map(({ offset }) => offset.map(Math.round));
}

beforeEach(async () => {
    vi.useFakeTimers();
    Object.assign(fake, { fits: 0, styles: 0, down: false, tokens: 0, pins: [], listeners: {} });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:worker");
    const container = document.createElement("div");
    Object.defineProperties(container, { clientWidth: { value: 300 }, clientHeight: { value: 200 } });
    map = new RoutesMap(container, "muted", true, null, {}, [0, 0]);
    await map.init();
});
afterEach(() => {
    map.destroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("the pins", () => {
    it("are on their places while there is room for them", () => {
        expect(offsets([0, 0], [0.5, 0])).toEqual([
            [0, 0],
            [0, 0],
        ]);
    });

    it("are side by side around the middle of places too near each other, in the order of the list", () => {
        expect(offsets([0.1, 0], [0, 0])).toEqual([
            [-22, 0],
            [22, 0],
        ]);
    });

    it("are one row when only the one in the middle is near the others", () => {
        // The first and the last are 60 px apart, and the one between them 30 px from both.
        expect(offsets([-0.3, 0], [0.3, 0], [0, 0])).toEqual([
            [-4, 0],
            [-30, 0],
            [34, 0],
        ]);
    });

    it("are in the order of the list however they came together", () => {
        // The third is near the first, and the fourth joins the second to them.
        expect(offsets([0, 0], [0.9, 0], [0.3, 0], [0.6, 0])).toEqual([
            [-6, 0],
            [-62, 0],
            [32, 0],
            [36, 0],
        ]);
    });

    it("are whole at the map's edge, but don't stay there once their place is off the map", () => {
        expect(offsets([1.45, 0.95])).toEqual([[-17, 17]]);
        expect(offsets([1.6, 0])).toEqual([[0, 0]]);
    });
});

describe("the map", () => {
    it("stays where the viewer moved it as the day goes on, and moves to a new day of the same places too", () => {
        map.setPeople(people([0, 0]), true);
        expect(fake.fits).toBe(1);
        fake.listeners.movestart({ originalEvent: new Event("touchmove") });
        map.setPeople(people([0, 0], [1, 1]), false);
        expect(fake.fits).toBe(1);
        map.setPeople(people([0, 0]), true);
        expect(fake.fits).toBe(2);
    });

    it("asks for a style that couldn't be loaded again after a while, and not on every update", async () => {
        const asked = async () => {
            await map.setStyle("gray", true, null);
            return fake.styles;
        };
        fake.down = true;
        const first = await asked();
        fake.down = false;
        expect(await asked()).toBe(first);
        vi.advanceTimersByTime(30_000);
        expect(await asked()).toBe(first + 1);
        vi.advanceTimersByTime(30_000);
        expect(await asked()).toBe(first + 1);
    });

    it("logs its errors, and asks for a new token at most every half a minute when tiles are refused", () => {
        const refuse = (status?: number) => fake.listeners.error({ error: { status } });
        refuse(500);
        expect([vi.mocked(console.warn).mock.calls.length, fake.tokens]).toEqual([1, 0]);
        for (const status of [403, 404, undefined]) refuse(status);
        expect([vi.mocked(console.warn).mock.calls.length, fake.tokens]).toEqual([2, 1]);
        vi.advanceTimersByTime(30_000);
        refuse(403);
        expect([vi.mocked(console.warn).mock.calls.length, fake.tokens]).toEqual([3, 2]);
    });
});
