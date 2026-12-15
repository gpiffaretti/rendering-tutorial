import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { modelMatrix, multiply, transformPoint, type Mat4 } from "./math/mat4";
import { defaultScene } from "./scene/defaultScene";
import { projectionMatrix, viewMatrix } from "./scene/camera";
import {
  activePhase,
  DEPTH_FLIP,
  matrixFromQuat,
  MODEL_PHASES,
  modelMatrixAt,
  projectionMatrixAt,
  quatFromMatrix,
  viewMatrixAt,
} from "./transitions";

const close = (a: Mat4, b: Mat4) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9));
const I: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const cam = defaultScene.camera;

describe("transitions", () => {
  it("blend each stage's matrix from nothing to the real one", () => {
    for (const o of defaultScene.objects) {
      const t = o.transform;
      close(modelMatrixAt(t, 0), I);
      close(modelMatrixAt(t, 1), modelMatrix(t.position, t.rotationDeg, t.scale));
    }
    close(viewMatrixAt(cam, 0), I);
    close(viewMatrixAt(cam, 1), viewMatrix(cam));
    close(projectionMatrixAt(cam, 0), DEPTH_FLIP);
    close(projectionMatrixAt(cam, 1), projectionMatrix(cam));
  });

  it("finishes scaling before rotating, and rotating before translating", () => {
    const pyramid = defaultScene.objects.find((o) => o.id === "pyramid")!.transform;
    // At the end of the scale phase the object is scaled but still at the origin, unturned.
    close(modelMatrixAt(pyramid, 1 / 3), modelMatrix([0, 0, 0], [0, 0, 0], pyramid.scale));
    close(modelMatrixAt(pyramid, 2 / 3), modelMatrix([0, 0, 0], pyramid.rotationDeg, pyramid.scale));
    expect(MODEL_PHASES[activePhase(MODEL_PHASES, 0.5)].name).toBe("Rotate");
  });

  it("puts the camera at the origin halfway through the View transition, then turns it", () => {
    const half = viewMatrixAt(cam, 0.5);
    transformPoint(half, cam.position).forEach((v) => expect(v).toBeCloseTo(0, 9));
    close([half[0], half[1], half[2], half[4], half[5], half[6], half[8], half[9], half[10]], [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    // Every in-between View matrix is a rigid motion: it keeps distances.
    const v = viewMatrixAt(cam, 0.73);
    const d = (m: Mat4, a: [number, number, number], b: [number, number, number]) => {
      const [p, q] = [transformPoint(m, a), transformPoint(m, b)];
      return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    };
    expect(d(v, [1, 2, 3], [-4, 0, 2])).toBeCloseTo(d(I, [1, 2, 3], [-4, 0, 2]), 9);
  });

  it("round-trips rotations through quaternions, matching three.js", () => {
    const view = viewMatrix(cam);
    const q = quatFromMatrix(view);
    const three = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().fromArray(view as number[]));
    const sign = Math.sign(three.w) || 1;
    [three.x, three.y, three.z, three.w].forEach((v, i) => expect(v * sign).toBeCloseTo(q[i], 9));
    const r = matrixFromQuat(q);
    // Rotation part matches; translation is dropped.
    close(multiply(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]).slice(0, 11), view.slice(0, 11));
  });
});
