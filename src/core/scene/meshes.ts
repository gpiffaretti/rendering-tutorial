import { normalize, type Vec3 } from "../math/vec";
import type { Color, Mesh } from "./types";

/**
 * Unit cube (side 1, centred on the origin) with one flat colour per face.
 * Each face has its own 4 vertices so colours and normals do not blend: 24 vertices, 12 triangles.
 */
export const cube = (faceColors: readonly Color[]): Mesh => {
  const faces: { normal: Vec3; corners: Vec3[] }[] = [
    { normal: [1, 0, 0], corners: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]] },
    { normal: [-1, 0, 0], corners: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]] },
    { normal: [0, 1, 0], corners: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
    { normal: [0, -1, 0], corners: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]] },
    { normal: [0, 0, 1], corners: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { normal: [0, 0, -1], corners: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]] },
  ];
  const positions: Vec3[] = [], colors: Color[] = [], normals: Vec3[] = [], indices: number[] = [];
  faces.forEach((face, i) => {
    const base = positions.length;
    for (const c of face.corners) {
      positions.push(c);
      colors.push(faceColors[i % faceColors.length]);
      normals.push(face.normal);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  return { positions, colors, normals, indices };
};

/**
 * Square-based pyramid with a different colour at every corner, so interpolation is visible.
 * 4 side triangles + 2 base triangles = 6 triangles. Faces have their own vertices for flat normals.
 */
export const pyramid = (cornerColors: { apex: Color; base: readonly [Color, Color, Color, Color] }): Mesh => {
  const apex: Vec3 = [0, 1, 0];
  const b: Vec3[] = [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5]];
  const positions: Vec3[] = [], colors: Color[] = [], normals: Vec3[] = [], indices: number[] = [];
  const tri = (pa: Vec3, ca: Color, pb: Vec3, cb: Color, pc: Vec3, cc: Color) => {
    const n = faceNormal(pa, pb, pc);
    const base = positions.length;
    positions.push(pa, pb, pc);
    colors.push(ca, cb, cc);
    normals.push(n, n, n);
    indices.push(base, base + 1, base + 2);
  };
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    tri(b[i], cornerColors.base[i], b[j], cornerColors.base[j], apex, cornerColors.apex);
  }
  const bc = cornerColors.base;
  tri(b[0], bc[0], b[3], bc[3], b[2], bc[2]);
  tri(b[0], bc[0], b[2], bc[2], b[1], bc[1]);
  return { positions, colors, normals, indices };
};

/**
 * Low-poly UV sphere of radius 0.5. With 8 segments and 6 rings it has
 * 8 + 8 cap triangles and 8 * 4 * 2 band triangles = 80 triangles.
 */
export const sphere = (color: Color, segments = 8, rings = 6): Mesh => {
  const positions: Vec3[] = [], colors: Color[] = [], normals: Vec3[] = [], indices: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const theta = (r / rings) * Math.PI; // 0 at the top pole
    for (let s = 0; s <= segments; s++) {
      const phi = (s / segments) * Math.PI * 2;
      const n: Vec3 = [Math.sin(theta) * Math.cos(phi), Math.cos(theta), -Math.sin(theta) * Math.sin(phi)];
      positions.push([n[0] * 0.5, n[1] * 0.5, n[2] * 0.5]);
      normals.push(n);
      colors.push(color);
    }
  }
  const row = segments + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * row + s, b = a + row, c = b + 1, d = a + 1;
      if (r !== 0) indices.push(a, b, d);
      if (r !== rings - 1) indices.push(d, b, c);
    }
  }
  return { positions, colors, normals, indices };
};

/** Flat square on the XZ plane, side 1, facing +Y: 2 triangles. */
export const plane = (color: Color): Mesh => ({
  positions: [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5], [-0.5, 0, -0.5]],
  colors: [color, color, color, color],
  normals: [[0, 1, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]],
  indices: [0, 1, 2, 0, 2, 3],
});

const faceNormal = (a: Vec3, b: Vec3, c: Vec3): Vec3 => {
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return normalize([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
};
