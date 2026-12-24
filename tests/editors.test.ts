import { afterEach, describe, expect, it } from "vitest";

import type { HomeAssistant } from "../src/hass";
import "../src/people-routes-card-editor";

interface Form extends HTMLElement {
    data: { shown: string[] };
    schema: { name: string; selector: { select?: { options: { value: string; disabled?: boolean }[] } } }[];
    computeHelper(field: { name: string }): string | undefined;
}

async function open(config: Record<string, unknown>): Promise<{ form: Form; saved: Record<string, unknown>[] }> {
    const editor = document.createElement("people-routes-card-editor") as HTMLElement & {
        hass: HomeAssistant;
        setConfig(config: Record<string, unknown>): void;
        updateComplete: Promise<boolean>;
    };
    const saved: Record<string, unknown>[] = [];
    editor.hass = { states: {}, locale: { language: "en" } } as unknown as HomeAssistant;
    editor.setConfig(config);
    editor.addEventListener("config-changed", (event) => saved.push((event as CustomEvent).detail.config));
    document.body.append(editor);
    await editor.updateComplete;
    return { form: editor.shadowRoot!.querySelector<Form>("ha-form")!, saved };
}

const ALL = ["show_map", "show_player", "show_timeline"];
const send = (form: Form, value: Record<string, unknown>) =>
    form.dispatchEvent(
        new CustomEvent("value-changed", { detail: { value: { type: "x", people: ["person.anna"], shown: ALL, ...value } } }),
    );

afterEach(() => document.body.replaceChildren());

describe("the routes card's editor", () => {
    it("tells how many people there can be", async () => {
        const { form } = await open({ people: [] });
        expect(form.computeHelper({ name: "people" })).toBe("The card shows 6 people at most. Their order decides their colours.");
        expect(form.computeHelper({ name: "map_style" })).toBeUndefined();
    });

    it("saves the map's style only when it isn't the default", async () => {
        const { form, saved } = await open({ type: "custom:people-routes-card", people: ["person.anna"] });
        for (const map_style of ["gray", "muted"]) send(form, { map_style });
        expect(saved).toEqual([
            { type: "x", people: ["person.anna"], map_style: "gray" },
            { type: "x", people: ["person.anna"] },
        ]);
    });

    it("leaves out a list with nobody left on it", async () => {
        const { form, saved } = await open({ type: "x", people: ["person.anna"] });
        send(form, { people: [], map_style: "muted" });
        expect(saved).toEqual([{ type: "x" }]);
    });

    it("saves only the parts hidden, and one ticked again is left out", async () => {
        const { form, saved } = await open({ type: "x", people: ["person.anna"], show_player: false });
        expect(form.data.shown).toEqual(["show_map", "show_timeline"]);
        send(form, { map_style: "muted", show_player: false, shown: ["show_player", "show_map"] });
        expect(saved).toEqual([{ type: "x", people: ["person.anna"], show_timeline: false }]);
    });

    it.each([
        [{}, []],
        [{ show_player: false }, []],
        [{ show_map: false }, ["show_timeline"]],
        [{ show_timeline: false }, ["show_map"]],
    ])("with %o lets go of neither the map nor the timeline when it is the only one", async (config, locked) => {
        const { form } = await open({ people: ["person.anna"], ...config });
        const options = form.schema.find(({ name }) => name === "shown")!.selector.select!.options;
        expect(options.filter(({ disabled }) => disabled).map(({ value }) => value)).toEqual(locked);
    });

    it("asks for the map's style only while the map is shown, and keeps it", async () => {
        const { form, saved } = await open({ type: "x", show_map: false, map_style: "gray" });
        expect(form.schema.map(({ name }) => name)).toEqual(["people", "shown"]);
        send(form, { map_style: "gray", shown: ["show_timeline"] });
        expect(saved).toEqual([{ type: "x", people: ["person.anna"], show_map: false, show_player: false, map_style: "gray" }]);
    });
});
