/** How a place and a person look on both cards: the words, the icon and the picture. */
import type { Say } from "./format";
import { entityName, type HomeAssistant } from "./hass";
import type { Stay } from "./track";

const ICONS: Record<Stay["kind"], string> = {
    home: "mdi:home",
    zone: "mdi:map-marker-radius",
    away: "mdi:map-marker",
    travel: "mdi:car",
};

/** Without a stay it isn't known where the person was. */
export function placeText(stay: Stay | undefined, say: Say): string {
    return stay?.kind === "zone" ? stay.zone : say(`place.${stay?.kind ?? "unknown"}`);
}

/** The zone's own icon, or the kind's. A person's state in a zone is the zone's name, so it is found by that. */
export function placeIcon({ kind, zone }: Pick<Stay, "kind" | "zone">, hass: HomeAssistant): string {
    const id =
        kind === "home"
            ? "zone.home"
            : kind === "zone"
              ? Object.keys(hass.states).find((id) => id.startsWith("zone.") && entityName(hass, id) === zone)
              : undefined;
    const icon = id && hass.states[id]?.attributes.icon;
    return typeof icon === "string" && icon ? icon : ICONS[kind];
}

/** The person's own picture in Home Assistant, or "". */
export function pictureOf(hass: HomeAssistant, person: string): string {
    const picture = hass.states[person]?.attributes.entity_picture;
    return typeof picture === "string" ? picture : "";
}

/** What stands for a person with no picture: the first letters of their first two names, or fewer. */
export function initials(name: string, letters = 2): string {
    return name
        .split(/\s+/)
        .slice(0, letters)
        .map((part) => [...part][0]?.toUpperCase() ?? "")
        .join("");
}
