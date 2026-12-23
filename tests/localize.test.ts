import { describe, expect, it } from "vitest";

import en from "../src/localize/languages/en.json";
import fi from "../src/localize/languages/fi.json";
import { LANGUAGE_CODES, translate } from "../src/localize/localize";

const FILES = import.meta.glob<Record<string, unknown>>("../src/localize/languages/*.json", { eager: true, import: "default" });

function keys(table: Record<string, unknown>, prefix = ""): string[] {
    return Object.entries(table).flatMap(([key, value]) =>
        value !== null && typeof value === "object" ? keys(value as Record<string, unknown>, `${prefix}${key}.`) : [`${prefix}${key}`],
    );
}

describe("the languages", () => {
    it("include English, which every other falls back to", () => {
        expect(LANGUAGE_CODES).toContain("en");
    });

    it.each(Object.entries(FILES))("%s has no texts that English lacks", (_path, table) => {
        const english = new Set(keys(en));
        expect(keys(table).filter((key) => !english.has(key))).toEqual([]);
    });

    it("are English and Finnish with the same texts, the two that ship complete", () => {
        expect(keys(fi).sort()).toEqual(keys(en).sort());
    });

    it("read a region's tag as the language alone when the region has no file, and as English when neither has", () => {
        expect(translate("fi-FI", "photo.name")).toBe(translate("fi", "photo.name"));
        expect(translate("fi_FI", "photo.name")).toBe(translate("fi", "photo.name"));
        expect(translate("xx-YY", "photo.name")).toBe(translate("en", "photo.name"));
    });
});
