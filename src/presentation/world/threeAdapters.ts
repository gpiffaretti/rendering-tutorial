import * as THREE from "three";
import type { Mat4 } from "../../core";
import type { WorldObjectVM } from "../../viewmodels";

/** Our matrices are column-major like three.js, so elements copy straight across. */
export const toMatrix4 = (m: Mat4): THREE.Matrix4 => new THREE.Matrix4().fromArray(m as number[]);

/** Builds an indexed BufferGeometry from model-space arrays. */
export const toGeometry = (o: WorldObjectVM): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(o.positions.flat(), 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(o.normals.flat(), 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(o.colors.flat(), 3));
  if (o.checker) {
    // Checker UVs from the plane's model-space x/z (it spans -0.5..0.5).
    g.setAttribute("uv", new THREE.Float32BufferAttribute(o.positions.flatMap((p) => [p[0] + 0.5, p[2] + 0.5]), 2));
  }
  g.setIndex([...o.indices]);
  return g;
};

export const checkerTexture = (repeatX: number, repeatY: number): THREE.Texture => {
  const size = 2;
  const data = new Uint8Array([200, 200, 205, 255, 120, 120, 130, 255, 120, 120, 130, 255, 200, 200, 205, 255]);
  const tex = new THREE.DataTexture(data, size, size);
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX / 2, repeatY / 2);
  tex.needsUpdate = true;
  return tex;
};
