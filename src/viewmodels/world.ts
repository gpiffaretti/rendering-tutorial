import {
  cameraWorldMatrix,
  frustumCorners,
  multiply,
  transformDirection,
  transformPoint,
  viewMatrix,
  type Color,
  type Mat4,
  type Scene,
  type Vec3,
} from "../core";
import type { JourneyState } from "../journey";
import { drawCallObject, inDrawCall } from "./drawCalls";
import { displaySpace, followedDisplayPosition } from "./transforms";

/** How visible the objects that the current draw call is not drawing are in the world view. */
export const OTHER_OBJECT_OPACITY = 0.18;

export interface WorldObjectVM {
  readonly id: string;
  readonly name: string;
  /** Model-space data, handed to the renderer as-is. */
  readonly positions: readonly Vec3[];
  readonly colors: readonly Color[];
  readonly normals: readonly Vec3[];
  readonly indices: readonly number[];
  /** Model space → where it is drawn (world space, or camera space in stages 2 and 3), column-major. */
  readonly modelMatrix: Mat4;
  readonly selected: boolean;
  /** 1 for the object being drawn (or every object outside the draw loop); lower for the rest, 0 to hide. */
  readonly opacity: number;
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
  /** The followed vertex, where it is drawn right now. */
  readonly followed: Vec3 | null;
  /** False when the camera body has no place in the space shown (model space, or after projection). */
  readonly showCamera: boolean;
  /** False in model space, where there is no camera to have a frustum. */
  readonly showFrustum: boolean;
  /** Edges of the −1..1 clip box (as drawn), during and after the Projection stage; empty otherwise. */
  readonly clipBoxEdges: readonly (readonly [Vec3, Vec3])[];
  /** Which space the world view is showing, such as "Camera space". */
  readonly spaceName: string;
}

/** What the world view should draw for the current scene and journey state. */
export const worldViewModel = (scene: Scene, state: JourneyState): WorldViewVM => {
  const space = displaySpace(scene, state);
  const drawing = inDrawCall(state) ? drawCallObject(scene, state).id : null;
  const w = (p: Vec3) => transformPoint(space.world, p);
  const c = frustumCorners(scene.camera);
  const f = {
    apex: space.projective ? ([0, 0, 0] as Vec3) : w(c.apex),
    near: c.near.map(w) as unknown as readonly [Vec3, Vec3, Vec3, Vec3],
    far: c.far.map(w) as unknown as readonly [Vec3, Vec3, Vec3, Vec3],
  };
  const edges: [Vec3, Vec3][] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    edges.push([f.near[i], f.near[j]], [f.far[i], f.far[j]], [f.near[i], f.far[i]]);
    // After the Projection matrix the camera's own position goes off to infinity (w = 0).
    if (!space.projective) edges.push([f.apex, f.near[i]]);
  }
  // The −1..1 box the frustum squashes into, at the size the view draws it.
  const k = space.ndcScale ?? 1;
  const box: Vec3[] = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x * k, y * k, z * k] as Vec3)));
  const boxEdges: [Vec3, Vec3][] = [];
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) boxEdges.push([box[i], box[i | bit]]);
  return {
    objects: scene.objects.map((o) => ({
      id: o.id,
      name: o.name,
      positions: o.mesh.positions,
      colors: o.mesh.colors,
      normals: o.mesh.normals,
      indices: o.mesh.indices,
      modelMatrix: space.object(o),
      selected: o.id === state.selectedObjectId,
      // In model space only the draw call's own mesh exists; elsewhere the others fade back.
      opacity: drawing === null || drawing === o.id ? 1 : space.modelSpace ? 0 : OTHER_OBJECT_OPACITY,
      checker: o.shading === "checker",
    })),
    camera: { worldMatrix: multiply(space.world, cameraWorldMatrix(scene.camera)), position: f.apex },
    frustumEdges: edges,
    nearPlane: f.near,
    // Directions don't survive a projective matrix, so light clip space as camera space is lit.
    light: { direction: transformDirection(space.projective ? viewMatrix(scene.camera) : space.world, scene.light.direction) },
    followed: followedDisplayPosition(scene, state, space),
    showCamera: !space.modelSpace && !space.projective,
    showFrustum: !space.modelSpace,
    clipBoxEdges: space.projective ? boxEdges : [],
    spaceName: space.name,
  };
};
