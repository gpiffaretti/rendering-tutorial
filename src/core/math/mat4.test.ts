import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { invert, lookAt, modelMatrix, multiply, perspective, transform, translation, type Mat4 } from "./mat4";

const expectMatClose = (ours: Mat4, theirs: THREE.Matrix4) => {
  theirs.elements.forEach((v, i) => expect(ours[i]).toBeCloseTo(v, 9));
};

describe("mat4 matches three.js", () => {
  it("builds the Model matrix as T * R * S", () => {
    const ours = modelMatrix([1, 2, 3], [10, 30, -20], [2, 0.5, 1.5]);
    const theirs = new THREE.Matrix4().compose(
      new THREE.Vector3(1, 2, 3),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(10), THREE.MathUtils.degToRad(30), THREE.MathUtils.degToRad(-20), "XYZ")),
      new THREE.Vector3(2, 0.5, 1.5),
    );
    expectMatClose(ours, theirs);
  });

  it("builds the View matrix like a three.js camera's matrixWorldInverse", () => {
    const eye = new THREE.Vector3(0, 2.2, 5);
    const cam = new THREE.PerspectiveCamera();
    cam.position.copy(eye);
    cam.lookAt(0, 0.4, 0);
    cam.updateMatrixWorld();
    expectMatClose(lookAt([0, 2.2, 5], [0, 0.4, 0], [0, 1, 0]), cam.matrixWorldInverse);
  });

  it("builds the Projection matrix like makePerspective", () => {
    const cam = new THREE.PerspectiveCamera(60, 4 / 3, 0.5, 20);
    cam.updateProjectionMatrix();
    expectMatClose(perspective(60, 4 / 3, 0.5, 20), cam.projectionMatrix);
  });

  it("transforms points like Vector4.applyMatrix4", () => {
    const m = perspective(60, 4 / 3, 0.5, 20);
    const v = new THREE.Vector4(0.3, -0.7, -4, 1).applyMatrix4(new THREE.Matrix4().fromArray(m as number[]));
    const ours = transform(m, [0.3, -0.7, -4, 1]);
    expect(ours).toEqual([v.x, v.y, v.z, v.w].map((x) => expect.closeTo(x, 9)));
  });

  it("multiplies in the right order and inverts", () => {
    const a = modelMatrix([1, -2, 0.5], [0, 45, 10], [1, 2, 1]);
    const ab = multiply(a, translation([3, 0, 0]));
    const expected = new THREE.Matrix4().fromArray(a as number[]).multiply(new THREE.Matrix4().makeTranslation(3, 0, 0));
    expectMatClose(ab, expected);
    expectMatClose(multiply(a, invert(a)), new THREE.Matrix4());
  });
});
