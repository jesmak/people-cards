import { defineConfig } from "vitest/config";

export default defineConfig({
    // The build replaces this with the version from package.json; the tests don't care which.
    define: { __CARD_VERSION__: '"0.0.0-test"' },
    test: {
        // The cards are custom elements, so the tests need a DOM to render into.
        environment: "happy-dom",
        // The days are counted in the viewer's zone, so the tests have one. TZ takes effect only in a process of its own.
        env: { TZ: "Europe/Helsinki" },
        pool: "forks",
    },
});
