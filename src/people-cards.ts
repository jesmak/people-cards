/** The bundle's entry: both cards, registered with Home Assistant's card picker. */
import { browserLanguage, translate } from "./localize/localize";
import "./people-routes-card";
import "./person-photo-card";

/** Replaced at build time with the version in package.json. */
declare const __CARD_VERSION__: string;

console.info(
    `%c  PEOPLE-CARDS \n%c  ${__CARD_VERSION__}    `,
    "color: orange; font-weight: bold; background: black",
    "color: white; font-weight: bold; background: dimgray",
);

const registry = window as unknown as { customCards?: Array<Record<string, unknown>> };
registry.customCards = registry.customCards ?? [];
for (const [type, key] of [
    ["person-photo-card", "photo"],
    ["people-routes-card", "routes"],
]) {
    if (registry.customCards.some((card) => card.type === type)) continue;
    registry.customCards.push({
        type,
        name: translate(browserLanguage(), `${key}.name`),
        description: translate(browserLanguage(), `${key}.description`),
        documentationURL: "https://github.com/jesmak/people-cards",
        preview: true,
    });
}
