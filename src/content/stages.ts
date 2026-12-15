import type { StageId } from "../core/stages";

/**
 * Explanation text for each stage, kept out of components so a new UX can reuse it.
 * Milestone 1 only fills stage 0; the rest are placeholders until milestone 3.
 */
export const stageText: Record<StageId, { summary: string; body: string[] }> = {
  scene: {
    summary: "Everything starts as lists of numbers.",
    body: [
      "Each object is stored as a list of vertices (corner points) and a list of triangles that connect them. A vertex is just x, y and z, measured from the object's own origin: this is called model space.",
      "On the left you see the scene from the outside, including the camera that will take the picture. The pyramid-shaped wireframe in front of the camera is its frustum: only what is inside it can end up in the final frame.",
      "Click an object to see its vertex list. Drag to orbit, scroll to zoom.",
    ],
  },
  model: { summary: "Coming in a later milestone.", body: [] },
  view: { summary: "Coming in a later milestone.", body: [] },
  projection: { summary: "Coming in a later milestone.", body: [] },
  vertexShader: { summary: "Coming in a later milestone.", body: [] },
  assembly: { summary: "Coming in a later milestone.", body: [] },
  clipping: { summary: "Coming in a later milestone.", body: [] },
  divide: { summary: "Coming in a later milestone.", body: [] },
  viewport: { summary: "Coming in a later milestone.", body: [] },
  rasterize: { summary: "Coming in a later milestone.", body: [] },
  fragment: { summary: "Coming in a later milestone.", body: [] },
  final: { summary: "Coming in a later milestone.", body: [] },
};
