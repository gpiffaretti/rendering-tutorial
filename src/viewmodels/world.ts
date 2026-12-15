import {
  cameraWorldMatrix,
  frustumCorners,
  modelMatrix,
  type Color,
  type Mat4,
  type Scene,
  type Vec3,
} from "../core";
import type { JourneyState } from "../journey";

export interface WorldObjectVM {
  readonly id: string;
  readonly name: string;
  /** Model-space data, handed to the renderer as-is. */
  readonly positions: readonly Vec3[];
  readonly colors: readonly Color[];
  readonly normals: readonly Vec3[];
  readonly indices: readonly number[];
  /** Model → World, column-major. */
  readonly modelMatrix: Mat4;
  readonly selected: boolean;
  /** Draw a checkerboard instead of the vertex colour (the ground plane). */
  readonly checker: boolean;
}

export interface WorldViewVM {
  readonly objects: readonly WorldObjectVM[];
  readonly camera: {
    /** Camera → World, column-major: places the camera gizmo. */
    readonly worldMatrix: Mat4;
    readonly position: Vec3;
  };
  /** Line segments (pairs of world-space points) outlining the view frustum. */
  readonly frustumEdges: readonly (readonly [Vec3, Vec3])[];
  /** The near-plane rectangle, drawn filled to show where the image is formed. */
  readonly nearPlane: readonly [Vec3, Vec3, Vec3, Vec3];
  readonly light: { readonly direction: Vec3 };
}

/** What the world view should draw for the current scene and journey state. */
export const worldViewModel = (scene: Scene, state: JourneyState): WorldViewVM => {
  const f = frustumCorners(scene.camera);
  const edges: [Vec3, Vec3][] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    edges.push([f.near[i], f.near[j]], [f.far[i], f.far[j]], [f.near[i], f.far[i]], [f.apex, f.near[i]]);
  }
  return {
    objects: scene.objects.map((o) => ({
      id: o.id,
      name: o.name,
      positions: o.mesh.positions,
      colors: o.mesh.colors,
      normals: o.mesh.normals,
      indices: o.mesh.indices,
      modelMatrix: modelMatrix(o.transform.position, o.transform.rotationDeg, o.transform.scale),
      selected: o.id === state.selectedObjectId,
      checker: o.shading === "checker",
    })),
    camera: { worldMatrix: cameraWorldMatrix(scene.camera), position: scene.camera.position },
    frustumEdges: edges,
    nearPlane: f.near,
    light: { direction: scene.light.direction },
  };
};
