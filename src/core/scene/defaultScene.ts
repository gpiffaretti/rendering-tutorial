import { cube, plane, pyramid, sphere } from "./meshes";
import type { Scene } from "./types";

/**
 * The one scene the tutorial walks through. Small on purpose: every number fits on screen.
 * The ground plane runs behind the camera so stage 6 has a natural near-plane clipping example.
 */
export const defaultScene: Scene = {
  objects: [
    {
      id: "cube",
      name: "Cube",
      mesh: cube([
        [0.91, 0.3, 0.24], // +X red
        [0.95, 0.61, 0.07], // -X orange
        [0.18, 0.8, 0.44], // +Y green
        [0.1, 0.42, 0.24], // -Y dark green
        [0.2, 0.6, 0.86], // +Z blue
        [0.56, 0.27, 0.68], // -Z purple
      ]),
      // Big, close to the camera and across the left edge of the view, so clipping visibly cuts it.
      transform: { position: [-1.8, 0.9, 1.8], rotationDeg: [0, 30, 0], scale: [1.8, 1.8, 1.8] },
      shading: "flat",
    },
    {
      id: "pyramid",
      name: "Pyramid",
      mesh: pyramid({
        apex: [1, 1, 1],
        base: [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0]],
      }),
      transform: { position: [0, 0, -1.2], rotationDeg: [0, 15, 0], scale: [1.2, 1.2, 1.2] },
      shading: "vertexColor",
    },
    {
      id: "sphere",
      name: "Sphere",
      mesh: sphere([0.85, 0.85, 0.9]),
      // Behind the cube from the camera's point of view, so the cube hides about a third of it:
      // the sphere is drawn after the cube, and the depth test throws those fragments away.
      transform: { position: [-0.9, 0.7, -0.5], rotationDeg: [0, 0, 0], scale: [1.4, 1.4, 1.4] },
      shading: "lambert",
    },
    {
      id: "ground",
      name: "Ground plane",
      mesh: plane([0.55, 0.55, 0.6]),
      transform: { position: [0, 0, 2], rotationDeg: [0, 0, 0], scale: [8, 1, 12] },
      shading: "checker",
    },
  ],
  camera: {
    position: [0, 2.2, 5],
    target: [0, 0.4, 0],
    up: [0, 1, 0],
    fovYDeg: 60,
    near: 0.5,
    far: 20,
    aspect: 128 / 96,
  },
  light: { direction: [-0.4, -1, -0.6], color: [1, 1, 1], ambient: 0.2 },
  frame: { width: 128, height: 96 },
  background: [0.047, 0.051, 0.067], // #0c0d11, the same as the GPU preview
};
