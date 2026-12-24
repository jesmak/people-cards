import { describe, expect, it } from "vitest";

import { COLORS, MAX_PEOPLE, parsePhoto, parseRoutes, PILLS } from "../src/options";
import { photoFromForm } from "../src/person-photo-card-editor";

describe("the photo card's options", () => {
    it("have defaults for everything but the person", () => {
        expect(parsePhoto({ entity: "person.matti" })).toEqual({
            entity: "person.matti",
            image: "",
            imageZoom: 100,
            imageX: 50,
            imageY: 50,
            showBattery: true,
            battery: "",
            showDistance: true,
            pills: "top",
        });
    });

    it("take each of the six places for the battery and the distance", () => {
        expect(PILLS.map((pills) => parsePhoto({ pills }).pills)).toEqual([...PILLS]);
        expect(() => parsePhoto({ pills: "middle" })).toThrow("top_left");
    });

    it("take a photo as an address or as the media picker gives it", () => {
        expect(parsePhoto({ image: "/local/matti.jpg" }).image).toBe("/local/matti.jpg");
        expect(parsePhoto({ image: { media_content_id: "media-source://image_upload/abc" } }).image).toBe(
            "media-source://image_upload/abc",
        );
        expect(() => parsePhoto({ image: 5 })).toThrow("image");
    });

    it("say what is wrong", () => {
        expect(() => parsePhoto({ entity: "device_tracker.matti" })).toThrow("person");
        expect(() => parsePhoto({ battery: "binary_sensor.matti" })).toThrow("battery");
        expect(() => parsePhoto({ image_x: 101 })).toThrow("image_x");
        expect(() => parsePhoto({ image_zoom: "110" })).toThrow("image_zoom");
    });

    it("are saved without the defaults the form shows, and the photo as its address", () => {
        const form = {
            type: "custom:person-photo-card",
            entity: "person.matti",
            image: { media_content_id: "/local/matti.jpg", media_content_type: "image/jpeg" },
            image_zoom: 110,
            image_x: 50,
            show_battery: true,
            show_distance: false,
            pills: "top",
        };
        expect(photoFromForm(form)).toEqual({
            type: "custom:person-photo-card",
            entity: "person.matti",
            image: "/local/matti.jpg",
            image_zoom: 110,
            show_distance: false,
        });
        expect(photoFromForm({ entity: "person.matti", image: undefined })).toEqual({ entity: "person.matti" });
    });
});

describe("the routes card's options", () => {
    it("take each person once, and show everything on a muted map unless told otherwise", () => {
        const defaults = { showMap: true, showPlayer: true, showTimeline: true, mapStyle: "muted" };
        expect(parseRoutes({ people: ["person.matti", "person.liisa", "person.matti"] })).toEqual({
            people: ["person.matti", "person.liisa"],
            ...defaults,
        });
        expect(parseRoutes({})).toEqual({ people: [], ...defaults });
    });

    it("hide any part, but not the map and the timeline both", () => {
        expect(parseRoutes({ show_map: false, show_player: false })).toMatchObject({
            showMap: false,
            showPlayer: false,
            showTimeline: true,
        });
        expect(parseRoutes({ show_timeline: false, show_player: false })).toMatchObject({ showMap: true, showTimeline: false });
        expect(() => parseRoutes({ show_map: false, show_timeline: false })).toThrow("show_timeline");
    });

    it("say what is wrong", () => {
        expect(() => parseRoutes({ people: "person.matti" })).toThrow("people");
        expect(() => parseRoutes({ people: ["zone.home"] })).toThrow("people");
        expect(() => parseRoutes({ people: [null] })).toThrow("people");
        expect(() => parseRoutes({ map_style: "pink" })).toThrow("muted");
        expect(() => parseRoutes({ people: Array.from({ length: MAX_PEOPLE + 1 }, (_, i) => `person.p${i}`) })).toThrow(String(MAX_PEOPLE));
    });

    it("have a colour for everyone on both themes", () => {
        expect(COLORS.light).toHaveLength(COLORS.dark.length);
    });
});
