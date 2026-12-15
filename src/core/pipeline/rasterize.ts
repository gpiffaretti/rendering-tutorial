import type { Vec3 } from "../math/vec";
import type { Fragment, ScreenTriangle, ScreenVertex, Varyings } from "./types";

type P2 = readonly [number, number] | Vec3;

/**
 * The edge function: twice the signed area of the triangle (a, b, p). Its sign says which
 * side of the line a→b the point p is on, and it is 0 exactly on the line.
 */
export const edge = (a: P2, b: P2, p: P2): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/**
 * Twice the signed area of a screen triangle. With y pointing down, a triangle that was
 * counter-clockwise in NDC (front-facing) comes out positive.
 */
export const doubleArea = (v: readonly [ScreenVertex, ScreenVertex, ScreenVertex]): number =>
  -edge(v[0].screen, v[1].screen, v[2].screen);

/**
 * The top-left rule: a pixel centre lying exactly on an edge shared by two triangles must be
 * drawn by exactly one of them. It belongs to the triangle for which that edge is a "top"
 * edge (flat, with the triangle below) or a "left" edge.
 * Edges here are walked so the triangle is on their positive side (clockwise on screen).
 */
const isTopLeft = (a: P2, b: P2): boolean => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return dy < 0 || (dy === 0 && dx > 0);
};

/**
 * Stage 9, rasterization: find every pixel whose centre is inside the triangle.
 * For each pixel in the triangle's bounding box, three edge functions tell whether the centre
 * is inside, and divided by the area they become the barycentric weights (how much each
 * corner contributes at that point). Pixels are visited row by row, left to right.
 */
export const rasterizeTriangle = (tri: ScreenTriangle, width: number, height: number, firstId: number): Fragment[] => {
  const [v0, v1, v2] = tri.vertices;
  // Walk the corners clockwise on screen so "inside" means all edge functions are ≥ 0.
  const order: readonly [number, number, number] = tri.doubleArea < 0 ? [0, 1, 2] : [0, 2, 1];
  const v = [tri.vertices[order[0]], tri.vertices[order[1]], tri.vertices[order[2]]];
  const [a, b, c] = v.map((x) => x.screen);
  const area = edge(a, b, c);
  if (area === 0) return []; // degenerate: a line or a point covers no pixel centres

  const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
  const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
  const covers = (e: number, from: P2, to: P2) => e > 0 || (e === 0 && isTopLeft(from, to));

  const out: Fragment[] = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const p: P2 = [x + 0.5, y + 0.5];
      const wa = edge(b, c, p); // weight of a: the area opposite a
      const wb = edge(c, a, p);
      const wc = edge(a, b, p);
      if (!covers(wa, b, c) || !covers(wb, c, a) || !covers(wc, a, b)) continue;
      // Put the weights back in the triangle's own vertex order.
      const w = [0, 0, 0];
      w[order[0]] = wa / area;
      w[order[1]] = wb / area;
      w[order[2]] = wc / area;
      const bary: Vec3 = [w[0], w[1], w[2]];
      out.push({
        id: firstId + out.length,
        triangleId: tri.id,
        objectId: tri.objectId,
        x,
        y,
        bary,
        baryPerspective: perspectiveCorrect(bary, [v0.invW, v1.invW, v2.invW]),
        depth: bary[0] * v0.screen[2] + bary[1] * v1.screen[2] + bary[2] * v2.screen[2],
      });
    }
  }
  return out;
};

/**
 * Screen-space weights are wrong for anything painted on a surface that recedes from the
 * camera, because the divide by w squeezed the far part. Weighting each corner by 1/w and
 * renormalizing gives the weights the point really has on the 3D triangle.
 */
export const perspectiveCorrect = (bary: Vec3, invW: Vec3): Vec3 => {
  const p = [bary[0] * invW[0], bary[1] * invW[1], bary[2] * invW[2]];
  const sum = p[0] + p[1] + p[2];
  return [p[0] / sum, p[1] / sum, p[2] / sum];
};

const blend = <T extends readonly number[]>(a: T, b: T, c: T, w: Vec3): T =>
  a.map((_, i) => w[0] * a[i] + w[1] * b[i] + w[2] * c[i]) as unknown as T;

/** Blend three corners' varyings with barycentric weights: w0·a + w1·b + w2·c. */
export const interpolateVaryings = ([a, b, c]: readonly [Varyings, Varyings, Varyings], w: Vec3): Varyings => ({
  color: blend(a.color, b.color, c.color, w),
  normal: blend(a.normal, b.normal, c.normal, w),
  world: blend(a.world, b.world, c.world, w),
  uv: blend(a.uv, b.uv, c.uv, w),
});
