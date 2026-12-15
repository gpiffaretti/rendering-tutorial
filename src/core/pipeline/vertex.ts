import { modelMatrix, multiplyAll, normalMatrix, transform, transformDirection, transformPoint, type Mat4 } from "../math/mat4";
import { normalize, toPoint4, type Vec3, type Vec4 } from "../math/vec";
import type { SceneObject } from "../scene/types";
import type { ObjectMatrices, ShadedVertex, Varyings } from "./types";

/** The matrices an object is drawn with, given the camera's View and Projection matrices. */
export const objectMatrices = (object: SceneObject, view: Mat4, projection: Mat4): ObjectMatrices => {
  const t = object.transform;
  const model = modelMatrix(t.position, t.rotationDeg, t.scale);
  return { objectId: object.id, model, normal: normalMatrix(model), mvp: multiplyAll(projection, view, model) };
};

/** Stage 1, Model matrix: model space → world space. */
export const modelStage = (positions: readonly Vec3[], model: Mat4): Vec3[] =>
  positions.map((p) => transformPoint(model, p));

/** Stage 2, View matrix: world space → camera (eye) space. */
export const viewStage = (world: readonly Vec3[], view: Mat4): Vec3[] => world.map((p) => transformPoint(view, p));

/** Stage 3, Projection matrix: eye space → clip space. Here w stops being 1. */
export const projectionStage = (eye: readonly Vec3[], projection: Mat4): Vec4[] =>
  eye.map((p) => transform(projection, toPoint4(p)));

/**
 * Stage 4, the vertex shader: stages 1 to 3 are really one small program run once per vertex,
 *
 *     gl_Position = P * V * M * position;
 *
 * plus the extra outputs (varyings) the fragment shader will need. We keep every
 * intermediate space so the learner can follow a vertex through each one.
 */
export const vertexShader = (object: SceneObject, matrices: ObjectMatrices, view: Mat4, projection: Mat4): ShadedVertex[] => {
  const { positions, colors, normals } = object.mesh;
  const world = modelStage(positions, matrices.model);
  const eye = viewStage(world, view);
  const clip = projectionStage(eye, projection);
  return positions.map((p, i) => {
    const varyings: Varyings = {
      color: colors[i],
      normal: normalize(transformDirection(matrices.normal, normals[i])),
      world: world[i],
      // Planar mapping: the ground plane spans −0.5..0.5 in x and z, so this runs 0..1.
      uv: [p[0] + 0.5, p[2] + 0.5],
    };
    return { objectId: object.id, index: i, model: p, world: world[i], eye: eye[i], clip: clip[i], varyings };
  });
};
