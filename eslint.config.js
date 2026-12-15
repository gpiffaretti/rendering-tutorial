// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

/**
 * Layer rules (see README): dependencies only point downward.
 *   core         -> nothing app-specific (no three.js, no DOM, no UI)
 *   journey      -> core
 *   viewmodels   -> core, journey
 *   presentation -> everything
 * Tests may import three.js to cross-check our maths.
 */
const uiPackages = ["three", "three/*", "react", "react-*", "preact", "preact/*", "katex"];

/** @param {string[]} layers */
const forbidLayers = (layers) =>
  layers.map((layer) => ({
    group: [`**/${layer}`, `**/${layer}/**`],
    message: `This layer may not import from ${layer}/ (dependencies only point downward).`,
  }));

const forbidUi = {
  group: uiPackages,
  message: "three.js and UI frameworks belong in the presentation layer only.",
};

export default tseslint.config(
  { ignores: ["dist", "node_modules"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ["src/core/**/*.ts", "src/content/**/*.ts"],
    ignores: ["**/*.test.ts"],
    languageOptions: { globals: {} },
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [forbidUi, ...forbidLayers(["journey", "viewmodels", "presentation"])] },
      ],
    },
  },
  {
    files: ["src/journey/**/*.ts"],
    ignores: ["**/*.test.ts"],
    languageOptions: { globals: {} },
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [forbidUi, ...forbidLayers(["viewmodels", "presentation"])] },
      ],
    },
  },
  {
    files: ["src/viewmodels/**/*.ts"],
    ignores: ["**/*.test.ts"],
    languageOptions: { globals: {} },
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [forbidUi, ...forbidLayers(["presentation"])] },
      ],
    },
  },
);
