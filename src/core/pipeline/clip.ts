import type { Vec4 } from "../math/vec";
import type { ClipPlane, ClippedTriangle, ClipVertex, Varyings } from "./types";

/**
 * How far inside each plane of the clip volume a point is. Inside means −w ≤ x, y, z ≤ w,
 * so each plane gives a value that is ≥ 0 inside and < 0 outside.
 */
const PLANES: readonly (readonly [ClipPlane, (p: Vec4) => number])[] = [
  ["near", (p) => p[3] + p[2]],
  ["far", (p) => p[3] - p[2]],
  ["left", (p) => p[3] + p[0]],
  ["right", (p) => p[3] - p[0]],
  ["bottom", (p) => p[3] + p[1]],
  ["top", (p) => p[3] - p[1]],
];

export const CLIP_PLANES: readonly ClipPlane[] = PLANES.map(([name]) => name);

/** Signed distance-like value for one plane: ≥ 0 means inside. */
export const planeDistance = (plane: ClipPlane, p: Vec4): number => PLANES.find(([n]) => n === plane)![1](p);

/** Whether a clip-space point is inside the view volume. */
export const insideClipVolume = (p: Vec4): boolean => PLANES.every(([, d]) => d(p) >= 0);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpN = <T extends readonly number[]>(a: T, b: T, t: number): T => a.map((v, i) => lerp(v, b[i], t)) as unknown as T;

/**
 * Varyings blend linearly in clip space, because clip space is still a linear
 * (pre-divide) space: no perspective correction is needed here.
 */
export const lerpVaryings = (a: Varyings, b: Varyings, t: number): Varyings => ({
  color: lerpN(a.color, b.color, t),
  normal: lerpN(a.normal, b.normal, t),
  world: lerpN(a.world, b.world, t),
  uv: lerpN(a.uv, b.uv, t),
});

/** Cut a convex polygon by one plane (one step of Sutherland–Hodgman). */
const clipPolygon = (poly: readonly ClipVertex[], plane: ClipPlane, dist: (p: Vec4) => number): ClipVertex[] => {
  const out: ClipVertex[] = [];
  for (let i = 0; i < poly.length; i++) {
    const from = poly[i];
    const to = poly[(i + 1) % poly.length];
    const df = dist(from.clip);
    const dt = dist(to.clip);
    if (df >= 0) out.push(from);
    if ((df >= 0) !== (dt >= 0)) {
      // The edge crosses the plane: the new corner sits where the distance is exactly 0.
      const t = df / (df - dt);
      out.push({
        clip: lerpN(from.clip, to.clip, t),
        varyings: lerpVaryings(from.varyings, to.varyings, t),
        origin: { kind: "intersection", plane, from, to, t },
      });
    }
  }
  return out;
};

/**
 * Stage 6, clipping: keep only the part of a triangle inside the clip volume.
 * The triangle is cut by each of the six planes in turn; whatever is left is a convex
 * polygon, split back into triangles as a fan. Triangles fully inside pass untouched,
 * and triangles fully outside one plane are thrown away without any cutting.
 */
export const clipTriangle = (
  triangleId: number,
  objectId: string,
  corners: readonly [ClipVertex, ClipVertex, ClipVertex],
): ClippedTriangle => {
  const base = { triangleId, objectId };
  if (corners.every((v) => insideClipVolume(v.clip))) {
    return { ...base, status: "inside", cutBy: [], polygon: corners, triangles: [corners] };
  }
  if (PLANES.some(([, d]) => corners.every((v) => d(v.clip) < 0))) {
    return { ...base, status: "outside", cutBy: [], polygon: [], triangles: [] };
  }
  let poly: ClipVertex[] = [...corners];
  const cutBy: ClipPlane[] = [];
  for (const [plane, d] of PLANES) {
    if (poly.every((v) => d(v.clip) >= 0)) continue;
    cutBy.push(plane);
    poly = clipPolygon(poly, plane, d);
    if (poly.length < 3) return { ...base, status: "outside", cutBy, polygon: [], triangles: [] };
  }
  const triangles: [ClipVertex, ClipVertex, ClipVertex][] = [];
  for (let i = 1; i + 1 < poly.length; i++) triangles.push([poly[0], poly[i], poly[i + 1]]);
  return { ...base, status: "clipped", cutBy, polygon: poly, triangles };
};
