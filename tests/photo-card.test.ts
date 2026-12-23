import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PersonPhotoCard } from "../src/person-photo-card";
import { at, house, row, workday, type House } from "./house";

await import("../src/person-photo-card");

const ANNA = "person.anna";
const HOUR_MS = 3600_000;
let home: House;

async function settle(card: PersonPhotoCard): Promise<void> {
    await card.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
    await card.updateComplete;
}

async function mount(config: Record<string, unknown> = {}): Promise<PersonPhotoCard> {
    const card = document.createElement("person-photo-card") as PersonPhotoCard;
    card.setConfig({ type: "custom:person-photo-card", entity: ANNA, ...config });
    card.hass = home.hass;
    document.body.append(card);
    await settle(card);
    return card;
}

const text = (card: PersonPhotoCard, selector: string) =>
    [...card.renderRoot.querySelectorAll(selector)].map((part) => part.textContent?.replace(/\s+/g, " ").trim());
const now = (time: number) => vi.setSystemTime(time * 1000);

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    now(at(14, 20));
    home = house({ [ANNA]: [row(at(1, 0), "home"), ...workday(14)] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("the photo card", () => {
    it("tells where the person is and since when, with the battery but no distance at home", async () => {
        const card = await mount();
        expect([text(card, ".place"), text(card, ".since")]).toEqual([["Home"], ["since 16:20"]]);
        expect(text(card, ".pill")).toEqual(["55%"]);
        expect(card.renderRoot.querySelector("ha-card")!.classList.contains("away")).toBe(false);
    });

    it("turns grey and gets the distance home as the person leaves", async () => {
        const card = await mount();
        now(at(14, 20, 30));
        card.hass = home.move(ANNA, "not_home", 8.24);
        await settle(card);
        expect([text(card, ".place"), text(card, ".since")]).toEqual([["On the way"], ["since 20:30"]]);
        expect(text(card, ".pill")).toEqual(["55%", "8.2 km"]);
        expect(card.renderRoot.querySelector("ha-card")!.classList.contains("away")).toBe(true);
    });

    it("shows a new place at once on a device whose clock is behind Home Assistant's", async () => {
        const card = await mount();
        card.hass = home.move(ANNA, "Työ", 20);
        now(at(14, 19, 59));
        await settle(card);
        expect(text(card, ".place")).toEqual(["Työ"]);
    });

    it("says when the person has been in place since before the history begins", async () => {
        home = house({ [ANNA]: [row(at(1, 0), "home")] });
        expect(text(await mount(), ".since")).toEqual(["since before 01/05"]);
    });

    it("shows the state alone while there is no history", async () => {
        home.down = true;
        const card = await mount();
        expect([text(card, ".place"), text(card, ".since")]).toEqual([["Home"], [""]]);
        home.down = false;
        home.reconnect();
        await settle(card);
        expect(text(card, ".since")).toEqual(["since 16:20"]);
    });

    it("leaves out the battery and the distance when told to, and puts them where it is told to", async () => {
        home.move(ANNA, "not_home", 8);
        expect(text(await mount({ show_battery: false }), ".pill")).toEqual(["8.0 km"]);
        expect(text(await mount({ show_distance: false }), ".pill")).toEqual(["55%"]);
        const card = await mount({ pills: "bottom_right" });
        expect(card.renderRoot.querySelector(".pills")!.className).toBe("pills bottom_right");
    });

    it("falls back to the person's own picture, and to an icon, when a photo can't be loaded", async () => {
        home.move(ANNA, "home", 0, { entity_picture: "/anna.png" });
        const card = await mount({ image: "/local/gone.jpg" });
        const source = () => card.renderRoot.querySelector("img")?.getAttribute("src");
        expect(source()).toBe("/local/gone.jpg");
        for (const next of ["/anna.png", undefined]) {
            card.renderRoot.querySelector("img")!.dispatchEvent(new Event("error"));
            await card.updateComplete;
            expect(source()).toBe(next);
        }
        expect(card.renderRoot.querySelector(".nobody")).not.toBeNull();
    });

    it("asks for the address of a photo picked from the media, and again before it gets old and after a restart", async () => {
        const card = await mount({ image: "media-source://media_source/local/anna.jpg" });
        const signed = () => card.renderRoot.querySelector("img")?.getAttribute("src")?.split("authSig=")[1];
        expect(signed()).toBe("1");
        vi.advanceTimersByTime(11 * HOUR_MS);
        await settle(card);
        expect(signed()).toBe("1");
        vi.advanceTimersByTime(HOUR_MS);
        await settle(card);
        expect(signed()).toBe("2");
        home.reconnect();
        await settle(card);
        expect(signed()).toBe("3");
    });

    it("asks for an address again when another photo is picked, and not as the other settings change", async () => {
        const [first, second] = ["anna", "summer"].map((name) => `media-source://media_source/local/${name}.jpg`);
        const card = await mount({ image: first });
        const signed = async (config: Record<string, unknown>) => {
            card.setConfig({ type: "custom:person-photo-card", entity: ANNA, ...config });
            await settle(card);
            return card.renderRoot.querySelector("img")?.getAttribute("src")?.split("authSig=")[1];
        };
        expect(await signed({ image: first, image_zoom: 150 })).toBe("1");
        expect(await signed({ image: second, image_zoom: 150 })).toBe("2");
    });

    it("tries a photo that couldn't be loaded again when the connection comes back", async () => {
        const card = await mount({ image: "/local/anna.jpg" });
        card.renderRoot.querySelector("img")!.dispatchEvent(new Event("error"));
        await card.updateComplete;
        expect(card.renderRoot.querySelector("img")).toBeNull();
        home.reconnect();
        await settle(card);
        expect(card.renderRoot.querySelector("img")!.getAttribute("src")).toBe("/local/anna.jpg");
    });

    it("follows the person to another phone's battery", async () => {
        const card = await mount();
        const { states, entities } = home.hass;
        states["sensor.tablet_battery"] = { ...states["sensor.anna_phone_battery"]!, state: "80" };
        for (const id of ["device_tracker.tablet", "sensor.tablet_battery"]) entities![id] = { entity_id: id, device_id: "tablet" };
        card.hass = home.move(ANNA, "home", 0, { source: "device_tracker.tablet" });
        await settle(card);
        expect(text(card, ".pill")).toEqual(["80%"]);
    });

    it("looks for a battery it hasn't found only as the person changes and every half a minute, and never with none to show", async () => {
        let searches = 0;
        const { "sensor.anna_phone_battery": battery, ...states } = home.hass.states;
        const entities = new Proxy(home.hass.entities!, { ownKeys: (all) => (searches++, Reflect.ownKeys(all)) });
        home.hass = { ...home.hass, states, entities };
        const cards = [await mount({ show_battery: false }), await mount()];
        const change = async (more: Record<string, unknown>) => {
            home.hass = { ...home.hass, states: { ...home.hass.states, ...more } } as typeof home.hass;
            for (const card of cards) {
                card.hass = home.hass;
                await settle(card);
            }
        };
        for (const state of ["1", "2", "3"]) await change({ "sensor.other": { state, attributes: {} } });
        expect(searches).toBe(1);
        await change({ [ANNA]: { ...states[ANNA]! } });
        expect(searches).toBe(2);
        await change({ "sensor.anna_phone_battery": battery });
        vi.advanceTimersByTime(30_000);
        for (const card of cards) await settle(card);
        expect(cards.map((card) => text(card, ".pill"))).toEqual([[], ["55%"]]);
        expect(searches).toBe(3);
    });

    it("says what is missing", async () => {
        expect(text(await mount({ entity: "" }), "ha-card")[0]).toContain("Select a person");
        expect(text(await mount({ entity: "person.nobody" }), "ha-card")[0]).toContain("Person not found");
    });

    it("is a button only while pressing it does something", async () => {
        const card = await mount();
        const actions: string[] = [];
        card.addEventListener("hass-action", (event) => actions.push((event as CustomEvent).detail.action));
        card.renderRoot.querySelector<HTMLButtonElement>(".press")!.click();
        expect(actions).toEqual(["tap"]);
        expect((await mount({ tap_action: { action: "none" } })).renderRoot.querySelector(".press")).toBeNull();
    });

    it("is three rows at the least", async () => {
        const card = await mount();
        expect(card.getGridOptions()).toMatchObject({ columns: 6, rows: 3, min_rows: 3 });
        expect(() => card.setConfig({ entity: ANNA, rows: 2 })).toThrow("rows");
    });
});
