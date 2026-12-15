import { dot, normalize, scale, type Vec3 } from "../math/vec";
import type { Color, DirectionalLight, ShadingKind } from "../scene/types";
import type { DepthTestResult, ShadedFragment, Varyings } from "./types";

/** The ground plane's checkerboard: 8 × 12 squares, the same two greys as the GPU preview's texture. */
export const CHECKER = {
  cells: [8, 12] as const,
  light: [200 / 255, 200 / 255, 205 / 255] as Color,
  dark: [120 / 255, 120 / 255, 130 / 255] as Color,
};

/**
 * Lambert's law: a surface is as bright as the cosine of the angle between its normal and
 * the direction toward the light, never below 0. The ambient term stands in for light
 * bouncing around the room, so faces turned away are dim instead of black.
 */
export const lambert = (normal: Vec3, light: DirectionalLight) => {
  const nDotL = Math.max(0, dot(normalize(normal), normalize(scale(light.direction, -1))));
  return { nDotL, light: light.ambient + (1 - light.ambient) * nDotL };
};

const lit = (base: Color, light: DirectionalLight, intensity: number): Color => [
  base[0] * light.color[0] * intensity,
  base[1] * light.color[1] * intensity,
  base[2] * light.color[2] * intensity,
];

/**
 * Stage 11, the fragment shader: one small program run for every fragment that passed the early
 * depth test, deciding its colour from the interpolated varyings. Each object uses one of four shaders:
 * - vertexColor: the blended vertex colour, unlit (shows interpolation clearly);
 * - flat and lambert: colour × Lambert lighting (flat faces have one normal, so one shade);
 * - checker: a checkerboard looked up from the uv coordinates, then lit.
 */
export const fragmentShader = (
  fragmentId: number,
  shading: ShadingKind,
  inputs: Varyings,
  light: DirectionalLight,
): ShadedFragment => {
  if (shading === "vertexColor") return { fragmentId, inputs, color: inputs.color, detail: { kind: "vertexColor" } };
  if (shading === "checker") {
    const cell = [Math.floor(inputs.uv[0] * CHECKER.cells[0]), Math.floor(inputs.uv[1] * CHECKER.cells[1])] as const;
    const base = (cell[0] + cell[1]) % 2 === 0 ? CHECKER.light : CHECKER.dark;
    const l = lambert(inputs.normal, light);
    return { fragmentId, inputs, color: lit(base, light, l.light), detail: { kind: "checker", cell, base, ...l } };
  }
  const l = lambert(inputs.normal, light);
  return { fragmentId, inputs, color: lit(inputs.color, light, l.light), detail: { kind: "lambert", base: inputs.color, ...l } };
};

/** A cleared framebuffer: background colour everywhere, depth at its farthest (1). */
export const clearFramebuffer = (width: number, height: number, background: Color) => ({
  width,
  height,
  color: Array.from({ length: width * height }, () => background),
  depth: new Array<number>(width * height).fill(1),
  writer: new Array<number>(width * height).fill(-1),
});

type MutableFramebuffer = ReturnType<typeof clearFramebuffer>;

/**
 * Stage 10, the early depth test: before any shading, a fragment is compared with the depth
 * buffer, and only lands if it is nearer than whatever this pixel already holds (the "less
 * than" test). If it passes, its depth is written at once (so later fragments test against it)
 * and it goes on to the fragment shader; if not, it is thrown away without ever being shaded.
 *
 * The spec's order is shade first, then test. Real GPUs test early like this whenever the
 * shader can't change the outcome (it doesn't write its own depth or discard fragments), which
 * is true of every shader here, so both orders give the same picture; early saves the shading.
 */
export const depthTest = (
  fb: MutableFramebuffer,
  fragment: { readonly id: number; readonly x: number; readonly y: number; readonly depth: number },
): DepthTestResult => {
  const i = fragment.y * fb.width + fragment.x;
  const depthBefore = fb.depth[i];
  const passed = fragment.depth < depthBefore;
  if (passed) {
    fb.depth[i] = fragment.depth;
    fb.writer[i] = fragment.id;
  }
  return { fragmentId: fragment.id, depthBefore, depth: fragment.depth, passed };
};

/** Stage 11's output: the shaded colour goes into the colour buffer at the fragment's pixel. */
export const writeColor = (fb: MutableFramebuffer, fragment: { readonly x: number; readonly y: number }, color: Color) => {
  fb.color[fragment.y * fb.width + fragment.x] = color;
};
