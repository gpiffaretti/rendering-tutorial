import type { Mat4 } from "../math/mat4";
import type { Vec3, Vec4 } from "../math/vec";
import type { Color, ShadingKind } from "../scene/types";

/**
 * Snapshot types for the CPU teaching pipeline. Each stage returns plain data, so every
 * intermediate number can be printed, inspected and followed by the UI.
 */

/**
 * Values the vertex shader hands to later stages ("varyings" in GLSL). The rasterizer
 * blends them across each triangle, so the fragment shader gets one value per pixel.
 */
export interface Varyings {
  readonly color: Color;
  /** Surface normal in world space (not normalized after interpolation). */
  readonly normal: Vec3;
  /** Position in world space. */
  readonly world: Vec3;
  /** Texture coordinates; only the checkerboard ground plane uses them. */
  readonly uv: readonly [number, number];
}

/** The matrices one object is drawn with. */
export interface ObjectMatrices {
  readonly objectId: string;
  /** Model → World. */
  readonly model: Mat4;
  /** Inverse-transpose of the Model matrix, for normals. */
  readonly normal: Mat4;
  /** P · V · M: Model → Clip in one step, what the vertex shader really uses. */
  readonly mvp: Mat4;
}

/** One vertex followed through stages 0 to 4 (the vertex shader). */
export interface ShadedVertex {
  readonly objectId: string;
  /** Index into the object's vertex buffer. */
  readonly index: number;
  /** Stage 0: as stored in the mesh. */
  readonly model: Vec3;
  /** Stage 1: after the Model matrix. */
  readonly world: Vec3;
  /** Stage 2: after the View matrix; the camera sits at the origin looking down −Z. */
  readonly eye: Vec3;
  /** Stage 3: after the Projection matrix. w = −eye.z, the distance in front of the camera. */
  readonly clip: Vec4;
  /** Stage 4: the vertex shader's other outputs. */
  readonly varyings: Varyings;
}

/** Stage 5: a triangle assembled from three indices, before or after culling. */
export interface AssembledTriangle {
  /** Position in the whole draw order (all objects, in scene order). */
  readonly id: number;
  readonly objectId: string;
  /** Triangle number within its mesh. */
  readonly index: number;
  /** The three vertex-buffer indices, as read from the index buffer. */
  readonly vertices: readonly [number, number, number];
  /** Front-facing triangles have their front (counter-clockwise) side toward the camera. */
  readonly facing: "front" | "back";
  readonly culled: boolean;
}

/** The six sides of the clip volume: −w ≤ x, y, z ≤ w. */
export type ClipPlane = "near" | "far" | "left" | "right" | "bottom" | "top";

/** A vertex after clipping: an original one, or a new one made where an edge crossed a plane. */
export interface ClipVertex {
  readonly clip: Vec4;
  readonly varyings: Varyings;
  readonly origin:
    | { readonly kind: "original"; readonly vertex: number }
    | {
        readonly kind: "intersection";
        readonly plane: ClipPlane;
        /** The edge that crossed the plane, and how far along it (0 = from, 1 = to). */
        readonly from: ClipVertex;
        readonly to: ClipVertex;
        readonly t: number;
      };
}

/** Stage 6: what clipping did to one assembled (not culled) triangle. */
export interface ClippedTriangle {
  readonly triangleId: number;
  readonly objectId: string;
  /** inside: kept as is. outside: thrown away. clipped: cut into a smaller polygon. */
  readonly status: "inside" | "outside" | "clipped";
  /** Planes that actually cut the triangle, in clipping order. */
  readonly cutBy: readonly ClipPlane[];
  /** The polygon left inside the clip volume (3 to 9 corners), empty if outside. */
  readonly polygon: readonly ClipVertex[];
  /** The polygon split back into triangles (a fan from its first corner). */
  readonly triangles: readonly (readonly [ClipVertex, ClipVertex, ClipVertex])[];
}

/** Stage 7: after the perspective divide. */
export interface NdcVertex extends ClipVertex {
  /** x, y, z divided by w: every visible point is inside the −1..1 cube. */
  readonly ndc: Vec3;
  /** 1 / w, kept for perspective-correct interpolation. */
  readonly invW: number;
}

/** Stage 8: after the viewport transform. */
export interface ScreenVertex extends NdcVertex {
  /**
   * x and y in pixels, measured from the top-left corner of the frame (y grows downward);
   * pixel (i, j) covers i..i+1, j..j+1 and its centre is (i + 0.5, j + 0.5).
   * z is depth in 0..1: 0 on the near plane, 1 on the far plane.
   */
  readonly screen: Vec3;
}

/** A triangle ready to rasterize: one per triangle left after clipping. */
export interface ScreenTriangle {
  /** Position in the rasterizer's draw order. */
  readonly id: number;
  /** The assembled triangle it came from (clipping can turn one into several). */
  readonly sourceTriangleId: number;
  readonly objectId: string;
  readonly shading: ShadingKind;
  readonly vertices: readonly [ScreenVertex, ScreenVertex, ScreenVertex];
  /** Twice the signed area in pixels²; positive for front-facing triangles. */
  readonly doubleArea: number;
}

/** Stage 9: one pixel covered by one triangle. */
export interface Fragment {
  /** Position in the order fragments are produced (triangle by triangle, row by row). */
  readonly id: number;
  readonly triangleId: number;
  readonly objectId: string;
  /** Pixel column and row (row 0 is the top). */
  readonly x: number;
  readonly y: number;
  /** Screen-space barycentric weights of the pixel centre; they sum to 1. */
  readonly bary: Vec3;
  /** The same weights corrected for perspective (each divided by its vertex's w, then renormalized). */
  readonly baryPerspective: Vec3;
  /** Depth in 0..1, interpolated linearly in screen space (which is exact for depth). */
  readonly depth: number;
}

/** Stage 11: what the fragment shader computed (only for fragments that passed the depth test). */
export interface ShadedFragment {
  readonly fragmentId: number;
  /** The interpolated varyings the shader received. */
  readonly inputs: Varyings;
  readonly color: Color;
  /** The numbers behind the colour, so the UI can show the formula. */
  readonly detail:
    | { readonly kind: "vertexColor" }
    | { readonly kind: "lambert"; readonly base: Color; readonly nDotL: number; readonly light: number }
    | {
        readonly kind: "checker";
        readonly cell: readonly [number, number];
        readonly base: Color;
        readonly nDotL: number;
        readonly light: number;
      };
}

/** Stage 10: the early depth test for one fragment, before any shading. */
export interface DepthTestResult {
  readonly fragmentId: number;
  /** What the depth buffer held at this pixel before the test. */
  readonly depthBefore: number;
  readonly depth: number;
  /** Passed fragments write their depth and go on to be shaded; the rest are never shaded. */
  readonly passed: boolean;
}

/** Stage 12: the finished frame. Arrays are row-major, row 0 at the top. */
export interface Framebuffer {
  readonly width: number;
  readonly height: number;
  readonly color: readonly Color[];
  readonly depth: readonly number[];
  /** The fragment that wrote each pixel, or −1 for background. */
  readonly writer: readonly number[];
}
