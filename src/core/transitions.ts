import { at, fromRows, multiplyAll, rotationEulerDeg, scaling, translation, type Mat4 } from "./math/mat4";
import { scale as scaleVec, type Vec3 } from "./math/vec";
import { projectionMatrix, viewMatrix } from "./scene/camera";
import type { Camera, Transform } from "./scene/types";

/**
 * Stages 1 to 3 as continuous transitions. Each stage's matrix is blended from "do nothing"
 * at progress 0 to the real matrix at progress 1, so the learner can scrub through the change
 * and every in-between picture is the result of a real 4×4 matrix.
 */

/** A named part of a transition, active between two progress values. */
export interface TransitionPhase {
  readonly name: string;
  readonly from: number;
  readonly to: number;
}

/** The Model matrix is built as T · R · S, so it is shown in that order: scale, then rotate, then translate. */
export const MODEL_PHASES: readonly TransitionPhase[] = [
  { name: "Scale", from: 0, to: 1 / 3 },
  { name: "Rotate", from: 1 / 3, to: 2 / 3 },
  { name: "Translate", from: 2 / 3, to: 1 },
];

/** The View matrix is R · T(−eye): first slide the camera to the origin, then turn it to look down −Z. */
export const VIEW_PHASES: readonly TransitionPhase[] = [
  { name: "Move camera to origin", from: 0, to: 0.5 },
  { name: "Turn to look down −Z", from: 0.5, to: 1 },
];

export const PROJECTION_PHASES: readonly TransitionPhase[] = [{ name: "Squash the frustum", from: 0, to: 1 }];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** How far along each phase is (0..1, eased) at overall progress `t`. */
export const phaseProgress = (phases: readonly TransitionPhase[], t: number): number[] =>
  phases.map((p) => smooth(clamp01((t - p.from) / (p.to - p.from))));

/** The phase that is running at progress `t` (the last one once finished). */
export const activePhase = (phases: readonly TransitionPhase[], t: number): number => {
  const i = phases.findIndex((p) => t < p.to);
  return i < 0 ? phases.length - 1 : i;
};

/** The Model matrix part-way through stage 1: M(t) = T(t) · R(t) · S(t). */
export const modelMatrixAt = (transform: Transform, t: number): Mat4 => {
  const [ps, pr, pt] = phaseProgress(MODEL_PHASES, t);
  const s = transform.scale.map((v) => lerp(1, v, ps)) as unknown as Vec3;
  return multiplyAll(translation(scaleVec(transform.position, pt)), rotationEulerDeg(scaleVec(transform.rotationDeg, pr)), scaling(s));
};

/** A unit quaternion [x, y, z, w]. */
type Quat = readonly [number, number, number, number];

/** The rotation held in a matrix's upper-left 3×3, as a quaternion (Shepperd's method). */
export const quatFromMatrix = (m: Mat4): Quat => {
  const [m00, m01, m02] = [at(m, 0, 0), at(m, 0, 1), at(m, 0, 2)];
  const [m10, m11, m12] = [at(m, 1, 0), at(m, 1, 1), at(m, 1, 2)];
  const [m20, m21, m22] = [at(m, 2, 0), at(m, 2, 1), at(m, 2, 2)];
  const trace = m00 + m11 + m22;
  let q: [number, number, number, number];
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
  }
  // Keep w ≥ 0 so blending from the identity takes the short way round.
  return q[3] < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q;
};

export const matrixFromQuat = ([x, y, z, w]: Quat): Mat4 =>
  fromRows(
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0],
    [0, 0, 0, 1],
  );

/** Spherical blend from no rotation (t = 0) to `q` (t = 1), at constant angular speed. */
export const slerpFromIdentity = (q: Quat, t: number): Quat => {
  const angle = Math.acos(Math.min(1, q[3]));
  if (angle < 1e-6) return [0, 0, 0, 1];
  const a = Math.sin((1 - t) * angle) / Math.sin(angle);
  const b = Math.sin(t * angle) / Math.sin(angle);
  return [b * q[0], b * q[1], b * q[2], a + b * q[3]];
};

/** The View matrix part-way through stage 2: V(t) = R(t) · T(−eye · t). */
export const viewMatrixAt = (camera: Camera, t: number): Mat4 => {
  const [pm, pr] = phaseProgress(VIEW_PHASES, t);
  const rotation = matrixFromQuat(slerpFromIdentity(quatFromMatrix(viewMatrix(camera)), pr));
  return multiplyAll(rotation, translation(scaleVec(camera.position, -pm)));
};

/**
 * Camera space looks down −z, but clip space (and NDC) look down +z: the Projection matrix
 * flips depth as part of its job. The transition starts from that flip, so the picture never
 * turns inside out halfway through.
 */
export const DEPTH_FLIP: Mat4 = fromRows([1, 0, 0, 0], [0, 1, 0, 0], [0, 0, -1, 0], [0, 0, 0, 1]);

/** The Projection matrix part-way through stage 3: an element-by-element blend from DEPTH_FLIP to P. */
export const projectionMatrixAt = (camera: Camera, t: number): Mat4 => {
  const [p] = phaseProgress(PROJECTION_PHASES, t);
  const target = projectionMatrix(camera);
  return DEPTH_FLIP.map((v, i) => lerp(v, target[i], p));
};

/**
 * Stage 1 draws objects one at a time, like a renderer's draw loop: each object gets an
 * equal slice of the scrub. Within its slice it first fades in at its own origin, then its
 * Model matrix plays (scale, rotate, translate).
 */
export const MODEL_FADE_SHARE = 0.2;

export interface ObjectStep {
  /** Model-matrix progress for this object, 0..1 (feed it to modelMatrixAt). */
  readonly progress: number;
  /** 0 before its turn, rising to 1 while it fades in. */
  readonly opacity: number;
  readonly state: "waiting" | "fading" | "active" | "done";
}

/** Where object number `index` of `count` is at overall stage-1 progress `t`. */
export const modelStep = (t: number, index: number, count: number): ObjectStep => {
  if (t >= 1) return { progress: 1, opacity: 1, state: "done" };
  const raw = t * count - index;
  const u = clamp01(raw);
  const opacity = clamp01(u / MODEL_FADE_SHARE);
  const progress = clamp01((u - MODEL_FADE_SHARE) / (1 - MODEL_FADE_SHARE));
  const state = u >= 1 ? "done" : raw < 0 ? "waiting" : u < MODEL_FADE_SHARE ? "fading" : "active";
  return { progress, opacity, state };
};

/** Which object is being drawn at overall stage-1 progress `t` (the last once finished). */
export const activeObjectIndex = (t: number, count: number): number => Math.min(count - 1, Math.max(0, Math.floor(t * count)));

/** The matrix each transformation stage animates, keyed by stage id. */
export const TRANSITION_STAGES = ["model", "view", "projection"] as const;
export type TransitionStageId = (typeof TRANSITION_STAGES)[number];

export const isTransitionStage = (id: string): id is TransitionStageId =>
  (TRANSITION_STAGES as readonly string[]).includes(id);

export const transitionPhases: Record<TransitionStageId, readonly TransitionPhase[]> = {
  model: MODEL_PHASES,
  view: VIEW_PHASES,
  projection: PROJECTION_PHASES,
};
