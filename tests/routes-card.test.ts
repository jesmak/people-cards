import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PeopleRoutesCard } from "../src/people-routes-card";
import { at, house, row, workday, type House } from "./house";

// happy-dom has no WebGL, and the tile proxy is Home Assistant's, so the card is tested without its map.
const drawn = vi.hoisted(() => ({
    starts: 0,
    ends: 0,
    fails: "",
    loading: undefined as Promise<void> | undefined,
    times: [] as number[],
    fresh: [] as boolean[],
}));
const page = vi.hoisted(() => ({ scrolled: null as ((inView: boolean) => void) | null }));
vi.mock("../src/map-tiles", () => ({
    ensureToken: async () => {},
    MapError: class extends Error {
        constructor(public reason: string) {
            super(reason);
        }
    },
}));
vi.mock("../src/routes-map", async () => {
    const { MapError } = await import("../src/map-tiles");
    return {
        RoutesMap: class {
            async init() {
                drawn.starts += 1;
                await drawn.loading;
                if (drawn.fails) throw new MapError(drawn.fails as "webgl", "made up");
            }
            async setStyle() {}
            setPeople(_: unknown, fresh: boolean) {
                drawn.fresh.push(fresh);
            }
            setTime(time: number) {
                drawn.times.push(time);
            }
            destroy() {
                drawn.ends += 1;
            }
        },
    };
});
vi.mock("../src/visibility", () => ({
    whenNearView: (_: Element, onNear: () => void) => {
        onNear();
        return () => {};
    },
    watchView: (_: Element, onChange: (inView: boolean) => void) => {
        page.scrolled = onChange;
        return () => {};
    },
}));

await import("../src/people-routes-card");

const [ANNA, MATTI] = ["person.anna", "person.matti"];
const TICK_MS = 30_000;
let home: House;

async function settle(card: PeopleRoutesCard): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await card.updateComplete;
        await vi.advanceTimersByTimeAsync(0);
    }
    await card.updateComplete;
}

async function mount(config: Record<string, unknown> = {}): Promise<PeopleRoutesCard> {
    const card = document.createElement("people-routes-card") as PeopleRoutesCard;
    card.setConfig({ type: "custom:people-routes-card", people: [ANNA, MATTI], ...config });
    card.hass = home.hass;
    document.body.append(card);
    await settle(card);
    return card;
}

const one = <T extends HTMLElement>(card: PeopleRoutesCard, selector: string) => card.renderRoot.querySelector<T>(selector)!;
const text = (card: PeopleRoutesCard, selector: string) => one(card, selector)?.textContent?.replace(/\s+/g, " ").trim();
const button = (card: PeopleRoutesCard, label: string) => one<HTMLButtonElement>(card, `[aria-label="${label}"]`);
const kinds = (card: PeopleRoutesCard) =>
    [...card.renderRoot.querySelectorAll(".strip")].map((strip) =>
        [...strip.querySelectorAll("i")].map((part) => part.className).join(" "),
    );
/** Presses, moves and lifts a pointer on the first strip, 240 px wide in these tests, so 10 px is an hour. */
async function draw(card: PeopleRoutesCard, pointerType: string, ...xs: number[]): Promise<void> {
    const strips = one(card, ".strips");
    const strip = one(card, ".strip");
    for (const element of [strips, strip]) element.getBoundingClientRect = () => ({ left: 0, width: 240 }) as DOMRect;
    strips.setPointerCapture = () => {};
    const send = (type: string, x: number) =>
        strip.dispatchEvent(new PointerEvent(type, { pointerType, clientX: x, button: 0, bubbles: true, composed: true }));
    send("pointerdown", xs[0]);
    for (const x of xs.slice(1)) send("pointermove", x);
    for (const type of ["pointerup", "lostpointercapture", "pointerleave"]) send(type, xs[xs.length - 1]);
    await settle(card);
}
async function press(card: PeopleRoutesCard, key: string): Promise<void> {
    one(card, ".strips").dispatchEvent(new KeyboardEvent("keydown", { key }));
    await settle(card);
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(at(14, 12) * 1000);
    Object.assign(drawn, { starts: 0, ends: 0, fails: "", loading: undefined, times: [], fresh: [] });
    home = house({ [ANNA]: [row(at(10, 9), "home"), ...workday(12)], [MATTI]: [row(at(10, 9), "home")] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("the day shown", () => {
    it("is the latest one somebody was out on, while nobody has been out today", async () => {
        const card = await mount();
        expect(text(card, ".date")).toBe("Tue 12/05");
        expect(text(card, ".time")).toBe("Whole day");
        expect(kinds(card)).toEqual(["home travel zone travel home", "home"]);
    });

    it("becomes today as somebody leaves", async () => {
        const card = await mount();
        vi.advanceTimersByTime(1000);
        card.hass = home.move(MATTI, "not_home", 3);
        vi.advanceTimersByTime(1000);
        await settle(card);
        expect([text(card, ".date"), text(card, ".time")]).toEqual(["Today", "12:00"]);
        expect(kinds(card)).toEqual(["home", "home travel"]);
    });

    it("stays while a time of it is looked at, and becomes today when that is let go", async () => {
        const card = await mount();
        await press(card, "Home");
        vi.advanceTimersByTime(1000);
        card.hass = home.move(MATTI, "not_home", 3);
        vi.advanceTimersByTime(1000);
        await settle(card);
        expect([text(card, ".date"), text(card, ".time")]).toEqual(["Tue 12/05", "0:00"]);
        await press(card, "End");
        expect([text(card, ".date"), text(card, ".time")]).toEqual(["Today", "12:00"]);
    });

    it("stays also when it is taken hold of while today is being read", async () => {
        const card = await mount();
        vi.advanceTimersByTime(1000);
        card.hass = home.move(MATTI, "not_home", 3);
        await card.updateComplete;
        await press(card, "Home");
        expect([text(card, ".date"), text(card, ".time")]).toEqual(["Tue 12/05", "0:00"]);
        await press(card, "End");
        expect(text(card, ".date")).toBe("Today");
    });

    it.each([
        ["dragged", (card: PeopleRoutesCard) => press(card, "Home"), "0:00"],
        ["played", async (card: PeopleRoutesCard) => button(card, "Play the day").click(), "7:25"],
    ])("stays when it is %s after another couldn't be read", async (_, use, time) => {
        const card = await mount();
        page.scrolled!(false);
        home.down = true;
        button(card, "Previous day").click();
        await settle(card);
        await use(card);
        home.down = false;
        await vi.advanceTimersByTimeAsync(TICK_MS);
        await settle(card);
        expect([text(card, ".date"), text(card, ".time")]).toEqual(["Tue 12/05", time]);
    });

    it("stays the one chosen when it is dragged while it can't be read again", async () => {
        const card = await mount();
        button(card, "Previous day").click();
        await settle(card);
        home.down = true;
        home.reconnect();
        await settle(card);
        await press(card, "Home");
        await press(card, "End");
        home.down = false;
        await vi.advanceTimersByTimeAsync(TICK_MS);
        await settle(card);
        expect(text(card, ".date")).toBe("Mon 11/05");
    });

    it("drops the time of the day before when another has been read", async () => {
        const card = await mount();
        button(card, "Previous day").click();
        await press(card, "Home");
        expect([text(card, ".date"), text(card, ".time")]).toEqual(["Mon 11/05", "Whole day"]);
    });

    it("becomes today at once on a device whose clock is behind the server's", async () => {
        const card = await mount();
        home.move(MATTI, "not_home", 3);
        home.hass.states[MATTI]!.last_updated = new Date(Date.now() + 180_000).toISOString();
        card.hass = { ...home.hass };
        await settle(card);
        expect([text(card, ".date"), kinds(card)]).toEqual(["Today", ["home", "home travel"]]);
    });

    it("is today when nobody has been anywhere", async () => {
        home = house({ [ANNA]: [row(at(10, 9), "home")], [MATTI]: [] });
        const card = await mount();
        expect(text(card, ".date")).toBe("Today");
        expect(kinds(card)).toEqual(["home", ""]);
    });

    it("is stepped from where the history begins to today", async () => {
        const card = await mount();
        for (const day of ["Mon 11/05", "Sun 10/05"]) {
            expect(button(card, "Previous day").disabled).toBe(false);
            button(card, "Previous day").click();
            await settle(card);
            expect(text(card, ".date")).toBe(day);
        }
        expect(button(card, "Previous day").disabled).toBe(true);
        for (let i = 0; i < 4; i++) {
            button(card, "Next day").click();
            await settle(card);
        }
        expect(text(card, ".date")).toBe("Today");
        expect(button(card, "Next day").disabled).toBe(true);
    });

    it("goes back a day for each click, also while one is still being read", async () => {
        const card = await mount();
        for (let i = 0; i < 2; i++) {
            button(card, "Previous day").click();
            await card.updateComplete;
        }
        expect(button(card, "Previous day").disabled).toBe(true);
        await settle(card);
        expect(text(card, ".date")).toBe("Sun 10/05");
    });

    it("goes back to the card's own choice when it has been left alone", async () => {
        const card = await mount();
        button(card, "Previous day").click();
        await settle(card);
        await vi.advanceTimersByTimeAsync(9 * 60_000);
        expect(text(card, ".date")).toBe("Mon 11/05");
        await vi.advanceTimersByTimeAsync(2 * 60_000);
        await settle(card);
        expect(text(card, ".date")).toBe("Tue 12/05");
    });

    it("stays when a new one can't be read, and is read again soon", async () => {
        const card = await mount();
        home.down = true;
        button(card, "Previous day").click();
        await settle(card);
        expect(kinds(card)).toEqual(["home travel zone travel home", "home"]);
        home.down = false;
        await vi.advanceTimersByTimeAsync(TICK_MS);
        await settle(card);
        expect([text(card, ".date"), kinds(card)]).toEqual(["Mon 11/05", ["home", "home"]]);
    });
});

describe("the time shown", () => {
    it("is moved with the keyboard, and tells where everyone was", async () => {
        const card = await mount();
        expect(one(card, ".where")).toBeNull();
        await press(card, "Home");
        for (let i = 0; i < 92; i++) await press(card, "ArrowRight");
        expect(text(card, ".time")).toBe("7:40");
        expect([...card.renderRoot.querySelectorAll(".where b")].map((place) => place.textContent)).toEqual(["On the way", "Home"]);
        expect(drawn.times[drawn.times.length - 1]).toBe(at(12, 7, 40));
        await press(card, "End");
        expect([text(card, ".time"), one(card, ".where")]).toEqual(["Whole day", null]);
    });

    it("lists where everyone was, and from four people on only those who weren't at home", async () => {
        const ids = [ANNA, MATTI, "person.liisa", "person.eero"];
        const recorded = Object.fromEntries(ids.map((id) => [id, [row(at(10, 9), "home")]]));
        home = house({ ...recorded, [ANNA]: [row(at(10, 9), "home"), ...workday(12)] });
        const places = async (count: number, x: number) => {
            const card = await mount({ people: ids.slice(0, count) });
            await draw(card, "mouse", x);
            return [...card.renderRoot.querySelectorAll(".where b")].map((place) => place.textContent);
        };
        expect(await places(3, 100)).toEqual(["Työ", "Home", "Home"]);
        expect(await places(4, 100)).toEqual(["Työ"]);
        expect(await places(4, 10)).toEqual([]);
    });

    it("is given to the map only as it changes", async () => {
        const card = await mount();
        const given = [drawn.fresh.length, drawn.times.length];
        one(card, ".strip").getBoundingClientRect = () => ({ left: 0, width: 240 }) as DOMRect;
        for (const clientX of [50, 100]) {
            one(card, ".strip").dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", clientX, bubbles: true }));
            await settle(card);
        }
        expect(text(card, ".look-tip")).toContain("Työ");
        expect([drawn.fresh.length, drawn.times.length]).toEqual(given);
        await press(card, "Home");
        expect([drawn.fresh.length, drawn.times.length]).toEqual([given[0], given[1] + 1]);
    });

    it("is played from a little before the first departure to the end of the day", async () => {
        const card = await mount();
        button(card, "Play the day").click();
        await card.updateComplete;
        expect(text(card, ".time")).toBe("7:25");
        await vi.advanceTimersByTimeAsync(60_000);
        await settle(card);
        expect(text(card, ".time")).toBe("Whole day");
        expect(button(card, "Play the day")).not.toBeNull();
        const [first, last] = [Math.min(...drawn.times.filter((time) => time < at(12, 12))), Math.max(...drawn.times)];
        expect([first, last]).toEqual([at(12, 7, 25), at(13, 0)]);
    });
});

describe("playing", () => {
    /** How many minutes of the day go by in a second. */
    const pace = async () => {
        const last = () => drawn.times[drawn.times.length - 1];
        await vi.advanceTimersByTimeAsync(200);
        const from = last();
        await vi.advanceTimersByTimeAsync(1000);
        return (last() - from) / 60;
    };

    it("is slow while somebody is on the way, and fast while nobody is", async () => {
        const card = await mount();
        await press(card, "Home");
        button(card, "Play the day").click();
        const still = await pace();
        await press(card, "End");
        button(card, "Play the day").click();
        const moving = await pace();
        expect([still, moving].map((minutes) => Math.round(minutes / 5) * 5)).toEqual([120, 10]);
    });

    it("starts from the day's beginning when nobody went anywhere", async () => {
        home = house({ [ANNA]: [row(at(10, 9), "home")], [MATTI]: [row(at(10, 9), "home")] });
        const card = await mount();
        button(card, "Play the day").click();
        await card.updateComplete;
        expect(text(card, ".time")).toBe("0:00");
    });

    it("stands still while the card is out of sight", async () => {
        const card = await mount();
        button(card, "Play the day").click();
        page.scrolled!(false);
        const frames = vi.spyOn(globalThis, "requestAnimationFrame");
        expect(await pace()).toBe(0);
        expect(frames).not.toHaveBeenCalled();
        page.scrolled!(true);
        expect(await pace()).toBeGreaterThan(5);
    });
});

describe("a strip", () => {
    it("moves the time with a mouse's click and drag", async () => {
        const card = await mount();
        await draw(card, "mouse", 100);
        expect(text(card, ".time")).toBe("10:00");
        await draw(card, "mouse", 100, 120);
        expect(text(card, ".time")).toBe("12:00");
    });

    it("moves the time with a finger only once it goes sideways", async () => {
        const card = await mount();
        await draw(card, "touch", 100, 104);
        expect(text(card, ".time")).toBe("Whole day");
        await draw(card, "touch", 100, 104, 120);
        expect([text(card, ".time"), one(card, ".look-tip")]).toEqual(["12:00", null]);
    });

    it("tells a stay's place and times with a tap, until the next one elsewhere", async () => {
        const card = await mount();
        await draw(card, "touch", 100);
        expect(text(card, ".look-tip")).toBe("Työ7:50–16:00, 8 h 10 min");
        expect(text(card, ".time")).toBe("Whole day");
        document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
        await settle(card);
        expect(one(card, ".look-tip")).toBeNull();
    });
});

describe("what isn't there", () => {
    it("is told on a row of its own when some of the people aren't found", async () => {
        const card = await mount({ people: [ANNA, "person.liisa", MATTI] });
        expect(kinds(card)).toHaveLength(2);
        expect(text(card, ".gone .look-message-text")).toContain("Person not found");
        expect(text(card, ".gone .look-ids")).toBe("person.liisa");
        expect(one((await mount()) as PeopleRoutesCard, ".gone")).toBeNull();
    });

    it("isn't called away when a person has no history", async () => {
        home = house({ [ANNA]: workday(12), [MATTI]: [] });
        const card = await mount();
        expect(one(card, ".strips").getAttribute("aria-valuetext")).toBe("0:00, Anna Virtanen Home, Matti Meikäläinen Not known");
    });

    it("leaves only the problem on the card when the history can't be read, until it can", async () => {
        home.down = true;
        const card = await mount();
        expect(text(card, "ha-card")).toBe("The day's data is not available right now");
        home.down = false;
        await vi.advanceTimersByTimeAsync(TICK_MS);
        await settle(card);
        expect([text(card, ".date"), drawn.starts - drawn.ends]).toEqual(["Tue 12/05", 1]);
    });
});

describe("a card with parts hidden", () => {
    it("tells the day on the map when there is no player, also the one it picks by itself", async () => {
        const card = await mount({ show_player: false });
        expect([one(card, ".player"), text(card, ".corner")]).toEqual([null, "Tue 12/05"]);
        vi.advanceTimersByTime(1000);
        card.hass = home.move(MATTI, "not_home", 3);
        vi.advanceTimersByTime(1000);
        await settle(card);
        expect(text(card, ".corner")).toBe("Today");
    });

    it("tells no day on a map by itself", async () => {
        const card = await mount({ show_player: false, show_timeline: false });
        expect([drawn.starts, text(card, ".corner")]).toEqual([1, ""]);
    });

    it("tells the time dragged to under the strips when there is no player", async () => {
        const card = await mount({ show_player: false });
        expect(one(card, ".axis b")).toBeNull();
        await draw(card, "mouse", 100);
        expect(text(card, ".axis b")).toBe("10:00");
        expect(text(card, ".corner")).toBe("Tue 12/05 TyöHome");
        await press(card, "End");
        expect(one(card, ".axis b")).toBeNull();
        const whole = await mount();
        await draw(whole, "mouse", 100);
        expect(one(whole, ".axis b")).toBeNull();
    });

    it("has no map to start, and tells the day over the strips", async () => {
        const card = await mount({ show_map: false, show_player: false });
        expect([drawn.starts, one(card, ".map-wrap"), text(card, ".day")]).toEqual([0, null, "Tue 12/05"]);
        expect(kinds(card)).toEqual(["home travel zone travel home", "home"]);
    });

    it("plays the day without the strips", async () => {
        const card = await mount({ show_timeline: false });
        expect(one(card, ".lanes")).toBeNull();
        button(card, "Play the day").click();
        await card.updateComplete;
        expect(text(card, ".time")).toBe("7:25");
        expect(text(card, ".where")).toBe("HomeHome");
    });

    it("is its map alone, and still tells of a person who isn't found", async () => {
        const hidden = { show_player: false, show_timeline: false };
        expect(one(await mount(hidden), ".under")).toBeNull();
        const card = await mount({ ...hidden, people: [ANNA, "person.liisa"] });
        expect(text(card, ".under")).toContain("Person not found");
    });

    it("drops its map as it is hidden and starts one as it is shown again", async () => {
        const card = await mount();
        const people = [ANNA, MATTI];
        card.setConfig({ people, show_map: false });
        await settle(card);
        expect([drawn.starts, drawn.ends]).toEqual([1, 1]);
        card.setConfig({ people });
        await settle(card);
        expect([drawn.starts, drawn.ends]).toEqual([2, 1]);
    });

    it("starts its map also when that was hidden and shown again while it was still starting", async () => {
        let loaded = () => {};
        drawn.loading = new Promise((resolve) => (loaded = resolve));
        const card = await mount();
        const people = [ANNA, MATTI];
        card.setConfig({ people, show_map: false });
        await settle(card);
        card.setConfig({ people });
        await settle(card);
        expect(text(card, ".cover")).toBe("Loading the map…");
        loaded();
        await settle(card);
        expect([one(card, ".cover"), drawn.starts, drawn.ends]).toEqual([null, 2, 1]);
    });

    it("hides the hours too close to the time dragged to", async () => {
        const card = await mount({ show_player: false });
        Object.assign(card, { width: 432 });
        const hidden = () => [...card.renderRoot.querySelectorAll(".axis span[hidden]")].map((hour) => hour.textContent);
        await settle(card);
        expect(hidden()).toEqual([]);
        await draw(card, "mouse", 100);
        expect(hidden()).toEqual(["12"]);
    });

    it("lets go of the time dragged to when the timeline is hidden from a card with no player", async () => {
        const card = await mount({ show_player: false });
        await draw(card, "mouse", 100);
        expect(one(card, ".where")).not.toBeNull();
        card.setConfig({ people: [ANNA, MATTI], show_player: false, show_timeline: false });
        await settle(card);
        expect([one(card, ".where"), drawn.times[drawn.times.length - 1]]).toEqual([null, at(13, 0)]);
    });

    it("lets go of a day chosen when the arrows are hidden", async () => {
        const card = await mount();
        button(card, "Previous day").click();
        await settle(card);
        card.setConfig({ people: [ANNA, MATTI], show_player: false });
        await settle(card);
        expect(text(card, ".corner")).toBe("Tue 12/05");
    });
});

describe("the map", () => {
    it("is moved to a day when it is shown, and not again as the day goes on", async () => {
        const card = await mount();
        vi.advanceTimersByTime(1000);
        card.hass = home.move(MATTI, "not_home", 3);
        vi.advanceTimersByTime(1000);
        await settle(card);
        vi.advanceTimersByTime(60_000);
        card.hass = home.move(MATTI, "not_home", 4);
        await settle(card);
        expect(drawn.fresh.filter(Boolean)).toHaveLength(2);
        expect(drawn.fresh[drawn.fresh.length - 1]).toBe(false);
    });

    it("is given the day again after the card has been moved on the page, also while nothing new can be read", async () => {
        const card = await mount();
        const given = [drawn.fresh.length, drawn.times.length];
        home.down = true;
        const elsewhere = document.createElement("div");
        document.body.append(elsewhere);
        elsewhere.append(card);
        await settle(card);
        expect([drawn.starts, drawn.ends]).toEqual([2, 1]);
        expect([drawn.fresh.length, drawn.times.length]).toEqual([given[0] + 1, given[1] + 1]);
        expect(drawn.fresh[drawn.fresh.length - 1]).toBe(true);
    });

    it("isn't started with nobody to show, and is as soon as there is somebody", async () => {
        const card = await mount({ people: ["person.liisa"] });
        expect(text(card, "ha-card")).toContain("People not found");
        expect(drawn.starts).toBe(0);
        card.hass = home.move("person.liisa", "home");
        await settle(card);
        expect(drawn.starts).toBe(1);
        card.setConfig({ people: [] });
        await settle(card);
        expect([text(card, "ha-card"), drawn.ends]).toEqual(["Add the people in the card's settings", 1]);
    });

    it("tells why it can't be drawn, and is tried again when the connection comes back", async () => {
        drawn.fails = "tiles";
        const card = await mount();
        expect(text(card, ".cover")).toContain("2026.9.3");
        expect(kinds(card)[0]).toBe("home travel zone travel home");
        drawn.fails = "";
        home.reconnect();
        await settle(card);
        expect([one(card, ".cover"), drawn.starts]).toEqual([null, 2]);
    });
});

describe("the card's height", () => {
    const options = (count: number, config = {}) => {
        const card = document.createElement("people-routes-card") as PeopleRoutesCard;
        card.setConfig({ people: Array.from({ length: count }, (_, i) => `person.p${i}`), ...config });
        return card.getGridOptions();
    };

    it("grows by whole rows with the people, and the map gives way down to its least", () => {
        const rows = [1, 2, 3, 4, 5, 6].map((count) => {
            const { rows, min_rows } = options(count);
            return [rows, min_rows];
        });
        expect(rows).toEqual([
            [5, 4],
            [5, 4],
            [6, 4],
            [6, 5],
            [7, 5],
            [7, 6],
        ]);
    });

    it("follows the parts shown, and is locked when there is no map to take more", () => {
        const [map, player, timeline] = [{ show_map: false }, { show_player: false }, { show_timeline: false }];
        const sizes = [player, timeline, { ...player, ...timeline }, map, { ...map, ...player }].map((config) =>
            [2, 6].map((count) => {
                const { rows, min_rows, max_rows } = options(count, config);
                return [min_rows, rows, max_rows ?? "any"].join();
            }),
        );
        expect(sizes).toEqual([
            ["3,5,any", "6,6,any"],
            ["3,4,any", "3,4,any"],
            ["2,4,any", "2,4,any"],
            ["2,2,2", "4,4,4"],
            ["2,2,2", "4,4,4"],
        ]);
    });
});
