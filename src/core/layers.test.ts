import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

/** Proves the lint rule actually guards the layer boundaries, not just that it is configured. */
const lint = async (filePath: string, code: string) => {
  const eslint = new ESLint();
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId === "no-restricted-imports").length;
};

describe("layer boundaries", () => {
  it.each([
    ["src/core/x.ts", 'import * as THREE from "three"; export const a = THREE;'],
    ["src/core/x.ts", 'import { createJourney } from "../journey"; export const a = createJourney;'],
    ["src/journey/x.ts", 'import { worldViewModel } from "../viewmodels"; export const a = worldViewModel;'],
    ["src/viewmodels/x.ts", 'import { WorldView } from "../presentation/world/worldView"; export const a = WorldView;'],
    ["src/viewmodels/x.ts", 'import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"; export const a = OrbitControls;'],
  ])("blocks a forbidden import in %s", async (file, code) => {
    expect(await lint(file, code)).toBeGreaterThan(0);
  });

  it.each([
    ["src/journey/x.ts", 'import { STAGES } from "../core"; export const a = STAGES;'],
    ["src/viewmodels/x.ts", 'import { createJourney } from "../journey"; export const a = createJourney;'],
    ["src/presentation/x.ts", 'import * as THREE from "three"; export const a = THREE;'],
  ])("allows a downward import in %s", async (file, code) => {
    expect(await lint(file, code)).toBe(0);
  });
});
