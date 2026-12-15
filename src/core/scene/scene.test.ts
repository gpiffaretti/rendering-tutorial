import { describe, expect, it } from "vitest";
import { cross, dot, sub, type Vec3 } from "../math/vec";
import { lookAt, transformPoint } from "../math/mat4";
import { frustumCorners } from "./camera";
import { defaultScene } from "./defaultScene";

describe("scene meshes", () => {
  it.each(defaultScene.objects.map((o) => [o.name, o] as const))("%s has consistent buffers and outward triangles", (_, o) => {
    const { positions, colors, normals, indices } = o.mesh;
    expect(colors).toHaveLength(positions.length);
    expect(normals).toHaveLength(positions.length);
    expect(indices.length % 3).toBe(0);
    for (const i of indices) expect(i).toBeLessThan(positions.length);
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [positions[indices[t]], positions[indices[t + 1]], positions[indices[t + 2]]];
      const faceN = cross(sub(b, a), sub(c, a));
      const vertexN = normals[indices[t]];
      // Counter-clockwise winding means the geometric normal agrees with the stored normal.
      expect(dot(faceN, vertexN)).toBeGreaterThan(0);
    }
  });

  it("has the triangle counts the plan promises", () => {
    const tris = Object.fromEntries(defaultScene.objects.map((o) => [o.id, o.mesh.indices.length / 3]));
    expect(tris).toEqual({ cube: 12, pyramid: 6, sphere: 80, ground: 2 });
  });

  it("extends the ground plane behind the near plane, for the clipping stage", () => {
    const view = lookAt(defaultScene.camera.position, defaultScene.camera.target, defaultScene.camera.up);
    const ground = defaultScene.objects.find((o) => o.id === "ground")!;
    const { position: t, scale: s } = ground.transform;
    const zs = ground.mesh.positions.map((p) => transformPoint(view, [p[0] * s[0] + t[0], p[1] * s[1] + t[1], p[2] * s[2] + t[2]])[2]);
    expect(Math.max(...zs)).toBeGreaterThan(-defaultScene.camera.near); // some corner in front of the near plane (toward the camera)
    expect(Math.min(...zs)).toBeLessThan(-defaultScene.camera.near);
  });
});

describe("frustum", () => {
  it("puts near and far corners at the right distance along the view direction", () => {
    const cam = defaultScene.camera;
    const f = frustumCorners(cam);
    const view = lookAt(cam.position, cam.target, cam.up);
    const depth = (p: Vec3) => -transformPoint(view, p)[2];
    f.near.forEach((p) => expect(depth(p)).toBeCloseTo(cam.near, 9));
    f.far.forEach((p) => expect(depth(p)).toBeCloseTo(cam.far, 9));
    // Far rectangle has the camera's aspect ratio.
    const width = Math.hypot(...sub(f.far[1], f.far[0]));
    const height = Math.hypot(...sub(f.far[3], f.far[0]));
    expect(width / height).toBeCloseTo(cam.aspect, 9);
  });
});
