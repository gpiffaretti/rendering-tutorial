import type { Vec3 } from "../math/vec";

/** RGB colour with components in 0..1. */
export type Color = Vec3;

/**
 * A mesh as plain arrays, exactly what a GPU vertex and index buffer would hold.
 * Vertices are in model space, centred on the object's own origin.
 */
export interface Mesh {
  readonly positions: readonly Vec3[];
  readonly colors: readonly Color[];
  readonly normals: readonly Vec3[];
  /** Three indices per triangle, counter-clockwise when seen from the front. */
  readonly indices: readonly number[];
}

/** How the fragment shader will colour this object (used from stage 10). */
export type ShadingKind = "flat" | "vertexColor" | "lambert" | "checker";

export interface Transform {
  readonly position: Vec3;
  /** Euler angles in degrees, combined as Rx * Ry * Rz (three.js "XYZ" order). */
  readonly rotationDeg: Vec3;
  readonly scale: Vec3;
}

export interface SceneObject {
  readonly id: string;
  readonly name: string;
  readonly mesh: Mesh;
  readonly transform: Transform;
  readonly shading: ShadingKind;
}

export interface Camera {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
  /** Vertical field of view in degrees. */
  readonly fovYDeg: number;
  readonly near: number;
  readonly far: number;
  /** Width / height of the output frame. */
  readonly aspect: number;
}

export interface DirectionalLight {
  /** Direction the light travels, in world space. */
  readonly direction: Vec3;
  readonly color: Color;
  readonly ambient: number;
}

export interface Scene {
  readonly objects: readonly SceneObject[];
  readonly camera: Camera;
  readonly light: DirectionalLight;
  /** Output frame size in pixels; kept small so each pixel is visible. */
  readonly frame: { readonly width: number; readonly height: number };
  /** Colour the framebuffer is cleared to before drawing. */
  readonly background: Color;
}
