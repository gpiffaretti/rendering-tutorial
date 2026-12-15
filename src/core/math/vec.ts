/** A point or direction in 3D. Plain tuples keep every number easy to print. */
export type Vec3 = readonly [number, number, number];
/** A homogeneous coordinate (x, y, z, w). */
export type Vec4 = readonly [number, number, number, number];

export const vec3 = (x: number, y: number, z: number): Vec3 => [x, y, z];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => {
  const len = length(a);
  return len === 0 ? [0, 0, 0] : scale(a, 1 / len);
};

export const toPoint4 = (p: Vec3): Vec4 => [p[0], p[1], p[2], 1];
export const fromPoint4 = (p: Vec4): Vec3 => [p[0] / p[3], p[1] / p[3], p[2] / p[3]];

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
