import type { Vec3 } from "../math/vec";
import type { ClipVertex, NdcVertex, ScreenVertex } from "./types";

/**
 * Stage 7, perspective divide: x, y and z are divided by w. Since w is the distance in front
 * of the camera, far things get divided by more and shrink. Everything visible lands in the
 * −1..1 cube (normalized device coordinates, NDC). Clipping has already made sure w > 0.
 */
export const perspectiveDivide = (v: ClipVertex): NdcVertex => {
  const [x, y, z, w] = v.clip;
  return { ...v, ndc: [x / w, y / w, z / w], invW: 1 / w };
};

/**
 * Stage 8, viewport transform: stretch the −1..1 square over the frame's pixels.
 * NDC y points up but pixel rows count down from the top, so y is flipped.
 * NDC z (−1..1) becomes depth in 0..1, which is what the depth buffer stores.
 */
export const toScreen = (ndc: Vec3, width: number, height: number): Vec3 => [
  ((ndc[0] + 1) / 2) * width,
  ((1 - ndc[1]) / 2) * height,
  (ndc[2] + 1) / 2,
];

export const viewportTransform = (v: NdcVertex, width: number, height: number): ScreenVertex => ({
  ...v,
  screen: toScreen(v.ndc, width, height),
});
