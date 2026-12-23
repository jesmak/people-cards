/** The photo card's visual editor. The rows or height the card is held to where there is no layout tab are set in YAML only. */
import { LitElement, html, nothing } from "lit";
import type { TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";

import { dropdown, helperOf, interactionsSection } from "./editor-parts";
import { sayer } from "./format";
import type { HomeAssistant } from "./hass";
import { DEFAULT_PILLS, IMAGE_NUMBERS, PILLS } from "./options";

type Config = Record<string, unknown>;

/** Shown in the form but left out of the configuration. */
const DEFAULTS: Config = {
    ...Object.fromEntries(Object.entries(IMAGE_NUMBERS).map(([name, { fallback }]) => [name, fallback])),
    show_battery: true,
    show_distance: true,
    pills: DEFAULT_PILLS,
};

/** A photo given as an address in YAML, in the form the media picker has it. */
function formData(config: Config): Config {
    const image = typeof config.image === "string" && config.image ? { media_content_id: config.image } : config.image;
    return { ...DEFAULTS, ...config, image };
}

/** The configuration from what the form gives, without its defaults and empty fields. */
export function photoFromForm(value: Config): Config {
    // Only the ID is kept of what the picker gives, so the YAML has the same address either way.
    const kept = (key: string, entry: unknown) =>
        key === "image" ? (entry as { media_content_id?: string } | undefined)?.media_content_id : entry;
    return Object.fromEntries(
        Object.entries(value)
            .map(([key, entry]) => [key, kept(key, entry)] as const)
            .filter(([key, entry]) => entry !== undefined && entry !== null && entry !== "" && DEFAULTS[key] !== entry),
    );
}

export class PersonPhotoCardEditor extends LitElement {
    @property({ attribute: false }) public hass?: HomeAssistant;
    @state() private config: Config = {};

    public setConfig(config: Config): void {
        this.config = config;
    }

    protected render(): TemplateResult | typeof nothing {
        if (!this.hass) return nothing;
        const text = sayer(this.hass);
        const data = formData(this.config);
        const slider = (name: keyof typeof IMAGE_NUMBERS) => ({
            name,
            selector: {
                number: { min: IMAGE_NUMBERS[name].min, max: IMAGE_NUMBERS[name].max, step: 1, mode: "slider", unit_of_measurement: "%" },
            },
        });
        const schema = [
            { name: "entity", required: true, selector: { entity: { filter: { domain: "person" } } } },
            { name: "image", selector: { media: { accept: ["image/*"], clearable: true, image_upload: true, hide_content_type: true } } },
            slider("image_zoom"),
            slider("image_x"),
            slider("image_y"),
            { name: "show_battery", selector: { boolean: {} } },
            ...(data.show_battery
                ? [{ name: "battery", selector: { entity: { filter: { domain: "sensor", device_class: "battery" } } } }]
                : []),
            { name: "show_distance", selector: { boolean: {} } },
            ...(data.show_battery || data.show_distance ? [dropdown("pills", PILLS, text)] : []),
            interactionsSection(),
        ];
        return html`<ha-form
            .hass=${this.hass}
            .data=${data}
            .schema=${schema}
            .computeLabel=${({ name }: { name: string }) => text(`editor.${name}`)}
            .computeHelper=${({ name }: { name: string }) => helperOf(text, name)}
            @value-changed=${this.changed}
        ></ha-form>`;
    }

    private readonly changed = (event: CustomEvent<{ value: Config }>): void => {
        event.stopPropagation();
        this.config = photoFromForm(event.detail.value);
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this.config }, bubbles: true, composed: true }));
    };
}

if (!customElements.get("person-photo-card-editor")) customElements.define("person-photo-card-editor", PersonPhotoCardEditor);
