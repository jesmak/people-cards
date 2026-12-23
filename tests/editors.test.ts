import { afterEach, describe, expect, it } from "vitest";

import type { HomeAssistant } from "../src/hass";
import "../src/people-routes-card-editor";

interface Form extends HTMLElement {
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

afterEach(() => document.body.replaceChildren());

describe("the routes card's editor", () => {
    it("tells how many people there can be", async () => {
        const { form } = await open({ people: [] });
        expect(form.computeHelper({ name: "people" })).toBe("The card shows 6 people at most. Their order decides their colours.");
        expect(form.computeHelper({ name: "map_style" })).toBeUndefined();
    });

    it("saves the map's style only when it isn't the default", async () => {
        const { form, saved } = await open({ type: "custom:people-routes-card", people: ["person.anna"] });
        for (const map_style of ["gray", "muted"]) {
            form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { type: "x", people: ["person.anna"], map_style } } }));
        }
        expect(saved).toEqual([
            { type: "x", people: ["person.anna"], map_style: "gray" },
            { type: "x", people: ["person.anna"] },
        ]);
    });

    it("leaves out a list with nobody left on it", async () => {
        const { form, saved } = await open({ type: "x", people: ["person.anna"] });
        form.dispatchEvent(new CustomEvent("value-changed", { detail: { value: { type: "x", people: [], map_style: "muted" } } }));
        expect(saved).toEqual([{ type: "x" }]);
    });
});
