import { cross, degToRad, dot, normalize, sub, type Vec3, type Vec4 } from "./vec";

/**
 * A 4x4 matrix stored column-major, the same layout as WebGL, GLSL and three.js.
 * Element (row r, column c) lives at index c * 4 + r.
 */
export type Mat4 = readonly number[];

export const at = (m: Mat4, row: number, col: number): number => m[col * 4 + row];

/** Build a matrix from rows, which reads like the maths on paper. */
export const fromRows = (
  r0: readonly number[],
  r1: readonly number[],
  r2: readonly number[],
  r3: readonly number[],
): Mat4 => {
  const rows = [r0, r1, r2, r3];
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c * 4 + r] = rows[r][c];
  return out;
};

export const identity = (): Mat4 =>
  fromRows([1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]);

/** a * b: applying the result to a point applies b first, then a. */
export const multiply = (a: Mat4, b: Mat4): Mat4 => {
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += at(a, r, k) * at(b, k, c);
      out[c * 4 + r] = sum;
    }
  }
  return out;
};

/** Multiply several matrices left to right: multiplyAll(P, V, M) = P * V * M. */
export const multiplyAll = (...ms: Mat4[]): Mat4 => ms.reduce((acc, m) => multiply(acc, m), identity());

export const translation = (t: Vec3): Mat4 =>
  fromRows([1, 0, 0, t[0]], [0, 1, 0, t[1]], [0, 0, 1, t[2]], [0, 0, 0, 1]);

export const scaling = (s: Vec3): Mat4 =>
  fromRows([s[0], 0, 0, 0], [0, s[1], 0, 0], [0, 0, s[2], 0], [0, 0, 0, 1]);

export const rotationX = (rad: number): Mat4 => {
  const c = Math.cos(rad), s = Math.sin(rad);
  return fromRows([1, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1]);
};
export const rotationY = (rad: number): Mat4 => {
  const c = Math.cos(rad), s = Math.sin(rad);
  return fromRows([c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1]);
};
export const rotationZ = (rad: number): Mat4 => {
  const c = Math.cos(rad), s = Math.sin(rad);
  return fromRows([c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]);
};

/** Rotation from Euler angles in degrees, R = Rx * Ry * Rz (three.js "XYZ" order). */
export const rotationEulerDeg = (deg: Vec3): Mat4 =>
  multiplyAll(rotationX(degToRad(deg[0])), rotationY(degToRad(deg[1])), rotationZ(degToRad(deg[2])));

/** The Model matrix: scale, then rotate, then translate, so M = T * R * S. */
export const modelMatrix = (t: Vec3, rotationDeg: Vec3, s: Vec3): Mat4 =>
  multiplyAll(translation(t), rotationEulerDeg(rotationDeg), scaling(s));

/**
 * The View matrix: moves the world so the camera sits at the origin looking down -Z.
 * Rows are the camera's right, up and back axes; the last column undoes the camera position.
 */
export const lookAt = (eye: Vec3, target: Vec3, up: Vec3): Mat4 => {
  const back = normalize(sub(eye, target)); // camera +Z points away from what it looks at
  const right = normalize(cross(up, back));
  const trueUp = cross(back, right);
  return fromRows(
    [right[0], right[1], right[2], -dot(right, eye)],
    [trueUp[0], trueUp[1], trueUp[2], -dot(trueUp, eye)],
    [back[0], back[1], back[2], -dot(back, eye)],
    [0, 0, 0, 1],
  );
};

/** OpenGL-style perspective projection: camera space -> clip space, NDC z in -1..1. */
export const perspective = (fovYDeg: number, aspect: number, near: number, far: number): Mat4 => {
  const f = 1 / Math.tan(degToRad(fovYDeg) / 2);
  return fromRows(
    [f / aspect, 0, 0, 0],
    [0, f, 0, 0],
    [0, 0, (far + near) / (near - far), (2 * far * near) / (near - far)],
    [0, 0, -1, 0],
  );
};

export const transform = (m: Mat4, v: Vec4): Vec4 => [
  at(m, 0, 0) * v[0] + at(m, 0, 1) * v[1] + at(m, 0, 2) * v[2] + at(m, 0, 3) * v[3],
  at(m, 1, 0) * v[0] + at(m, 1, 1) * v[1] + at(m, 1, 2) * v[2] + at(m, 1, 3) * v[3],
  at(m, 2, 0) * v[0] + at(m, 2, 1) * v[1] + at(m, 2, 2) * v[2] + at(m, 2, 3) * v[3],
  at(m, 3, 0) * v[0] + at(m, 3, 1) * v[1] + at(m, 3, 2) * v[2] + at(m, 3, 3) * v[3],
];

/** Transform a point (w = 1) and divide by w. */
export const transformPoint = (m: Mat4, p: Vec3): Vec3 => {
  const r = transform(m, [p[0], p[1], p[2], 1]);
  return [r[0] / r[3], r[1] / r[3], r[2] / r[3]];
};

/** General 4x4 inverse (cofactor expansion). Throws if the matrix is singular. */
export const invert = (m: Mat4): Mat4 => {
  const a = m;
  const inv = new Array<number>(16);
  inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
  inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
  inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
  inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
  inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
  inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
  inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
  inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
  inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
  inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
  inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
  inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
  inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
  inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
  inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
  inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
  const det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12];
  if (Math.abs(det) < 1e-12) throw new Error("Matrix is not invertible");
  return inv.map((v) => v / det);
};

export const transpose = (m: Mat4): Mat4 => {
  const out = new Array<number>(16);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) out[c * 4 + r] = at(m, c, r);
  return out;
};

/**
 * The Normal matrix: the inverse-transpose of the Model matrix. Normals must use it instead of
 * the Model matrix itself, or non-uniform scaling would tilt them off their surface.
 * Apply it to directions only (w = 0), then normalize.
 */
export const normalMatrix = (model: Mat4): Mat4 => transpose(invert(model));

/** Transform a direction (w = 0): translation has no effect. */
export const transformDirection = (m: Mat4, d: Vec3): Vec3 => {
  const r = transform(m, [d[0], d[1], d[2], 0]);
  return [r[0], r[1], r[2]];
};
