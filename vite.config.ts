import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative base so the build also works from a GitHub Pages sub-path.
  base: "./",
  // three.js alone is ~600 kB minified; one chunk is fine for this app.
  build: { chunkSizeWarningLimit: 800 },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
