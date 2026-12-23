/** The routes card's visual editor. The rows or height the card is held to where there is no layout tab are set in YAML only. */
import { LitElement, html, nothing } from "lit";
import type { TemplateResult } from "lit";
import { property, state } from "lit/decorators.js";

import { dropdown, helperOf } from "./editor-parts";
import { sayer } from "./format";
import type { HomeAssistant } from "./hass";
import { DEFAULT_MAP_STYLE, MAP_STYLES, MAX_PEOPLE } from "./options";

type Config = Record<string, unknown>;

export class PeopleRoutesCardEditor extends LitElement {
    @property({ attribute: false }) public hass?: HomeAssistant;
    @state() private config: Config = {};

    public setConfig(config: Config): void {
        this.config = config;
    }

    protected render(): TemplateResult | typeof nothing {
        if (!this.hass) return nothing;
        const text = sayer(this.hass);
        const schema = [
            { name: "people", selector: { entity: { multiple: true, reorder: true, filter: { domain: "person" } } } },
            dropdown("map_style", MAP_STYLES, text),
        ];
        return html`<ha-form
            .hass=${this.hass}
            .data=${{ map_style: DEFAULT_MAP_STYLE, ...this.config }}
            .schema=${schema}
            .computeLabel=${({ name }: { name: string }) => text(`editor.${name}`)}
            .computeHelper=${({ name }: { name: string }) => (name === "people" ? text("editor.people_helper", { max: MAX_PEOPLE }) : helperOf(text, name))}
            @value-changed=${this.changed}
        ></ha-form>`;
    }

    private readonly changed = (event: CustomEvent<{ value: Config }>): void => {
        event.stopPropagation();
        const { map_style, people, ...rest } = event.detail.value;
        this.config = {
            ...rest,
            ...(Array.isArray(people) && people.length ? { people } : {}),
            ...(map_style === DEFAULT_MAP_STYLE ? {} : { map_style }),
        };
        this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this.config }, bubbles: true, composed: true }));
    };
}

if (!customElements.get("people-routes-card-editor")) customElements.define("people-routes-card-editor", PeopleRoutesCardEditor);
