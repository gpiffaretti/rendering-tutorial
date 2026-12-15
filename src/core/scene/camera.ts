import { invert, lookAt, perspective, transformPoint, type Mat4 } from "../math/mat4";
import { degToRad, type Vec3 } from "../math/vec";
import type { Camera } from "./types";

export const viewMatrix = (camera: Camera): Mat4 => lookAt(camera.position, camera.target, camera.up);

export const projectionMatrix = (camera: Camera): Mat4 =>
  perspective(camera.fovYDeg, camera.aspect, camera.near, camera.far);

/** Camera-to-world: where the camera sits and how it is turned. The inverse of the View matrix. */
export const cameraWorldMatrix = (camera: Camera): Mat4 => invert(viewMatrix(camera));

export interface Frustum {
  /** Near plane corners in world space: bottom-left, bottom-right, top-right, top-left. */
  readonly near: readonly [Vec3, Vec3, Vec3, Vec3];
  /** Far plane corners in world space, same order. */
  readonly far: readonly [Vec3, Vec3, Vec3, Vec3];
  /** The camera position, where all four side edges meet. */
  readonly apex: Vec3;
}

/** The eight corners of the camera's view volume, in world space. */
export const frustumCorners = (camera: Camera): Frustum => {
  const toWorld = cameraWorldMatrix(camera);
  const corners = (dist: number): [Vec3, Vec3, Vec3, Vec3] => {
    const h = Math.tan(degToRad(camera.fovYDeg) / 2) * dist;
    const w = h * camera.aspect;
    // In camera space the camera looks down -Z.
    return [
      transformPoint(toWorld, [-w, -h, -dist]),
      transformPoint(toWorld, [w, -h, -dist]),
      transformPoint(toWorld, [w, h, -dist]),
      transformPoint(toWorld, [-w, h, -dist]),
    ];
  };
  return { near: corners(camera.near), far: corners(camera.far), apex: camera.position };
};
