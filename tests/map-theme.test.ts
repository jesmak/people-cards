import { describe, expect, it, vi } from "vitest";
import type { StyleSpecification } from "maplibre-gl";

import { readThemeColors, withLatinLabels } from "../src/map-theme";

describe("English names", () => {
    const style = {
        version: 8,
        sources: {},
        layers: [
            { id: "place", type: "symbol", source: "x", layout: { "text-field": ["get", "name"] } },
            { id: "street", type: "symbol", source: "x", layout: { "text-field": ["get", "name"], "symbol-placement": "line" } },
            { id: "number", type: "symbol", source: "x", layout: { "text-field": ["get", "housenumber"] } },
            { id: "land", type: "fill", source: "x" },
        ],
    } as unknown as StyleSpecification;

    it("adds them under names, in brackets on streets, and leaves other labels and layers alone", () => {
        const [place, street, number, land] = withLatinLabels(style).layers as unknown as Array<{ layout?: Record<string, unknown> }>;
        const placeField = JSON.stringify(place!.layout!["text-field"]);
        expect(placeField).toContain('"format"');
        expect(placeField).toContain('"name_en"');
        expect(JSON.stringify(street!.layout!["text-field"])).toContain('" ("');
        expect(number!.layout!["text-field"]).toEqual(["get", "housenumber"]);
        expect(land!.layout).toBeUndefined();
    });
});

describe("a theme's map colours", () => {
    const themed = (tokens: string) => {
        const card = document.createElement("div");
        card.style.cssText = tokens;
        document.body.append(card);
        const colors = readThemeColors(card);
        card.remove();
        return colors;
    };

    /** What is read when a browser computes the water's colour to this, as the tests' DOM knows no more than plain colours. */
    const computed = (color: string) => {
        const style = { getPropertyValue: (name: string) => (name === "--ha-color-map-water" ? "set" : ""), color };
        const spy = vi.spyOn(window, "getComputedStyle").mockReturnValue(style as unknown as CSSStyleDeclaration);
        const colors = themed("");
        spy.mockRestore();
        return colors;
    };

    it("are none when the theme sets none", () => {
        expect(themed("")).toBeNull();
        expect(themed("--primary-color: red")).toBeNull();
    });

    it("leave out one that isn't a colour, for which the probe keeps its own", () => {
        expect(computed("rgb(1, 2, 3)")).toBeNull();
    });

    it("paint all that one of them covers, and keep what is see-through so", () => {
        expect(themed("--ha-color-map-land: rgb(10, 20, 30)")).toEqual({ background: "rgba(10,20,30,1)", land: "rgba(10,20,30,1)" });
        expect(themed("--ha-color-map-label-halo: rgba(10, 20, 30, 0.5)")).toEqual({ labelHalo: "rgba(10,20,30,0.4)" });
    });

    it("are read from what a browser makes of color-mix()", () => {
        expect(computed("color(srgb 0.2 0.4 0.6 / 0.5)")).toEqual({ water: "rgba(51,102,153,0.5)" });
    });
});
