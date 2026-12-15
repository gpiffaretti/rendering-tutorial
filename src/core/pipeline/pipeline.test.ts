import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { defaultScene } from "../scene/defaultScene";
import type { Scene, SceneObject } from "../scene/types";
import { CLIP_PLANES, clipTriangle, insideClipVolume, planeDistance } from "./clip";
import { rasterizeTriangle } from "./rasterize";
import { followPixel, followVertex, runPipeline } from "./trace";
import type { ClipVertex, ScreenTriangle, ScreenVertex, Varyings } from "./types";

/**
 * The teaching pipeline cross-checked against three.js: a three.js camera and meshes are built
 * from the same scene data, and every stage's numbers must agree with what three.js computes.
 */
const threeCamera = (scene: Scene) => {
  const c = scene.camera;
  const cam = new THREE.PerspectiveCamera(c.fovYDeg, c.aspect, c.near, c.far);
  cam.position.set(...c.position);
  cam.up.set(...c.up);
  cam.lookAt(...c.target);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
};

const threeMesh = (o: SceneObject) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(o.mesh.positions.flat(), 3));
  g.setIndex([...o.mesh.indices]);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.FrontSide }));
  const r = o.transform.rotationDeg.map(THREE.MathUtils.degToRad) as [number, number, number];
  mesh.position.set(...o.transform.position);
  mesh.rotation.set(...r, "XYZ");
  mesh.scale.set(...o.transform.scale);
  mesh.userData.objectId = o.id;
  mesh.updateMatrixWorld();
  return mesh;
};

const scene = defaultScene;
const trace = runPipeline(scene);
const camera = threeCamera(scene);
const meshes = scene.objects.map(threeMesh);
const { width: W, height: H } = scene.frame;

describe("vertex stages (1–4) match three.js", () => {
  it.each(scene.objects.map((o, i) => [o.id, i] as const))("%s: world, eye, clip and screen positions", (id, i) => {
    const mesh = meshes[i];
    for (const v of trace.vertices[id]) {
      const p = new THREE.Vector3(...v.model);
      const world = p.clone().applyMatrix4(mesh.matrixWorld);
      const eye = world.clone().applyMatrix4(camera.matrixWorldInverse);
      const clip = new THREE.Vector4(eye.x, eye.y, eye.z, 1).applyMatrix4(camera.projectionMatrix);
      v.world.forEach((x, k) => expect(x).toBeCloseTo(world.getComponent(k), 9));
      v.eye.forEach((x, k) => expect(x).toBeCloseTo(eye.getComponent(k), 9));
      v.clip.forEach((x, k) => expect(x).toBeCloseTo(clip.getComponent(k), 9));
      // w holds the distance in front of the camera.
      expect(v.clip[3]).toBeCloseTo(-v.eye[2], 9);

      const journey = followVertex(trace, id, v.index)!;
      if (v.clip[3] > 0) {
        const ndc = world.clone().project(camera);
        journey.ndc!.forEach((x, k) => expect(x).toBeCloseTo(ndc.getComponent(k), 9));
        expect(journey.screen![0]).toBeCloseTo(((ndc.x + 1) / 2) * W, 9);
        expect(journey.screen![1]).toBeCloseTo(((1 - ndc.y) / 2) * H, 9);
      }
    }
  });

  it("transforms normals with the normal matrix", () => {
    scene.objects.forEach((o, i) => {
      const nm = new THREE.Matrix3().getNormalMatrix(meshes[i].matrixWorld);
      trace.vertices[o.id].forEach((v, k) => {
        const expected = new THREE.Vector3(...o.mesh.normals[k]).applyMatrix3(nm).normalize();
        v.varyings.normal.forEach((x, c) => expect(x).toBeCloseTo(expected.getComponent(c), 9));
      });
    });
  });
});

describe("primitive assembly and culling (5)", () => {
  it("reads every triangle from the index buffer, in draw order", () => {
    const total = scene.objects.reduce((n, o) => n + o.mesh.indices.length / 3, 0);
    expect(trace.triangles).toHaveLength(total);
    trace.triangles.forEach((t, i) => expect(t.id).toBe(i));
  });

  it("agrees with three.js on which triangles face the camera", () => {
    for (const t of trace.triangles) {
      const mesh = meshes[scene.objects.findIndex((o) => o.id === t.objectId)];
      const [a, b, c] = t.vertices.map((i) => new THREE.Vector3().fromBufferAttribute(mesh.geometry.getAttribute("position") as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld));
      const toTriangle = a.clone().sub(camera.position);
      expect(t.facing).toBe(THREE.Triangle.isFrontFacing(a, b, c, toTriangle) ? "front" : "back");
      expect(t.culled).toBe(t.facing === "back");
    }
  });

  it("culls about half of each closed object", () => {
    const culled = (id: string) => trace.triangles.filter((t) => t.objectId === id && t.culled).length;
    // A camera sees at most 3 of a cube's 6 faces (2 triangles each), so 6 to 10 of its 12 face away.
    expect(culled("cube")).toBeGreaterThanOrEqual(6);
    expect(culled("cube")).toBeLessThanOrEqual(10);
    expect(culled("ground")).toBe(0);
  });
});

const corner = (clip: [number, number, number, number], i: number): ClipVertex => ({
  clip,
  varyings: { color: [i, 0, 0], normal: [0, 1, 0], world: [0, 0, 0], uv: [0, 0] },
  origin: { kind: "original", vertex: i },
});

describe("clipping (6)", () => {
  it("keeps triangles inside the volume untouched and drops ones outside", () => {
    const inside = clipTriangle(0, "x", [corner([0, 0, 0, 1], 0), corner([0.5, 0, 0, 1], 1), corner([0, 0.5, 0, 1], 2)]);
    expect(inside.status).toBe("inside");
    expect(inside.triangles).toHaveLength(1);
    const outside = clipTriangle(0, "x", [corner([2, 0, 0, 1], 0), corner([3, 0, 0, 1], 1), corner([2, 1, 0, 1], 2)]);
    expect(outside.status).toBe("outside");
    expect(outside.triangles).toHaveLength(0);
  });

  it("cuts a triangle crossing the near plane into a quad (two triangles)", () => {
    // One corner behind the camera (w < 0), two in front.
    const r = clipTriangle(0, "x", [corner([0, 0, -3, -1], 0), corner([0.2, 0, 0.5, 2], 1), corner([-0.2, 0, 0.5, 2], 2)]);
    expect(r.status).toBe("clipped");
    expect(r.cutBy).toEqual(["near"]);
    expect(r.polygon).toHaveLength(4);
    expect(r.triangles).toHaveLength(2);
    const made = r.polygon.filter((v) => v.origin.kind === "intersection");
    expect(made).toHaveLength(2);
    for (const v of made) {
      expect(planeDistance("near", v.clip)).toBeCloseTo(0, 12);
      // Varyings are blended along the edge by the same t as the position.
      if (v.origin.kind === "intersection") {
        const { from, to, t } = v.origin;
        expect(v.varyings.color[0]).toBeCloseTo(from.varyings.color[0] + (to.varyings.color[0] - from.varyings.color[0]) * t, 12);
      }
    }
  });

  it("cuts the ground plane at the near plane in the default scene", () => {
    const ground = trace.clipped.filter((c) => c.objectId === "ground");
    expect(ground.some((c) => c.status === "clipped" && c.cutBy.includes("near"))).toBe(true);
  });

  it("leaves every corner of every output triangle inside the clip volume", () => {
    for (const c of trace.clipped) {
      for (const tri of c.triangles) {
        for (const v of tri) {
          for (const plane of CLIP_PLANES) expect(planeDistance(plane, v.clip)).toBeGreaterThan(-1e-9);
          if (v.origin.kind === "original") expect(insideClipVolume(v.clip)).toBe(true);
        }
      }
    }
  });
});

describe("divide and viewport (7–8)", () => {
  it("puts every vertex in the −1..1 cube and on the frame", () => {
    for (const t of trace.screenTriangles) {
      for (const v of t.vertices) {
        v.ndc.forEach((x) => expect(Math.abs(x)).toBeLessThanOrEqual(1 + 1e-9));
        expect(v.screen[0]).toBeGreaterThanOrEqual(-1e-9);
        expect(v.screen[0]).toBeLessThanOrEqual(W + 1e-9);
        expect(v.screen[1]).toBeGreaterThanOrEqual(-1e-9);
        expect(v.screen[1]).toBeLessThanOrEqual(H + 1e-9);
        expect(v.invW).toBeCloseTo(1 / v.clip[3], 12);
      }
      // Culling removed back faces, so every triangle left winds the front-facing way on screen.
      expect(t.doubleArea).toBeGreaterThanOrEqual(0);
    }
  });
});

const screenVertex = (x: number, y: number): ScreenVertex => ({
  ...corner([0, 0, 0, 1], 0),
  ndc: [0, 0, 0],
  invW: 1,
  screen: [x, y, 0.5],
});
const screenTri = (id: number, a: ScreenVertex, b: ScreenVertex, c: ScreenVertex): ScreenTriangle => ({
  id,
  sourceTriangleId: id,
  objectId: "x",
  shading: "vertexColor",
  vertices: [a, b, c],
  doubleArea: -((b.screen[0] - a.screen[0]) * (c.screen[1] - a.screen[1]) - (b.screen[1] - a.screen[1]) * (c.screen[0] - a.screen[0])),
});

describe("rasterization (9)", () => {
  it("covers each pixel of a split square exactly once (top-left rule)", () => {
    // Every edge, including the shared diagonal, runs exactly through pixel centres.
    const [tl, tr, br, bl] = [screenVertex(0.5, 0.5), screenVertex(4.5, 0.5), screenVertex(4.5, 4.5), screenVertex(0.5, 4.5)];
    // Counter-clockwise in NDC means counter-clockwise as seen with y up: tl → bl → br on a y-down screen.
    const t1 = screenTri(0, tl, bl, br);
    const t2 = screenTri(1, tl, br, tr);
    expect(t1.doubleArea).toBeGreaterThan(0);
    const frags = [...rasterizeTriangle(t1, 8, 8, 0), ...rasterizeTriangle(t2, 8, 8, 100)];
    const counts = new Map<string, number>();
    for (const f of frags) counts.set(`${f.x},${f.y}`, (counts.get(`${f.x},${f.y}`) ?? 0) + 1);
    expect([...counts.values()].every((n) => n === 1)).toBe(true);
    // A 4×4 square of pixels: the top and left edges are in, the bottom and right edges are out.
    expect(counts.size).toBe(16);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) expect(counts.has(`${x},${y}`)).toBe(true);
  });

  it("gives barycentric weights that sum to 1 and rebuild the pixel centre", () => {
    for (const f of trace.fragments) {
      const t = trace.screenTriangles[f.triangleId];
      expect(f.bary[0] + f.bary[1] + f.bary[2]).toBeCloseTo(1, 12);
      expect(f.baryPerspective[0] + f.baryPerspective[1] + f.baryPerspective[2]).toBeCloseTo(1, 12);
      f.bary.forEach((w) => expect(w).toBeGreaterThanOrEqual(-1e-12));
      const px = f.bary.reduce((s, w, k) => s + w * t.vertices[k].screen[0], 0);
      const py = f.bary.reduce((s, w, k) => s + w * t.vertices[k].screen[1], 0);
      expect(px).toBeCloseTo(f.x + 0.5, 9);
      expect(py).toBeCloseTo(f.y + 0.5, 9);
    }
  });

  it("perspective-correct weights find the real 3D point under the pixel; screen weights do not", () => {
    const raycaster = new THREE.Raycaster();
    const blend = (vs: readonly Varyings[], w: readonly number[]) =>
      [0, 1, 2].map((k) => vs.reduce((s, v, i) => s + w[i] * v.world[k], 0));
    let worstCorrect = 0;
    let worstNaive = 0;
    for (const f of trace.fragments.filter((fr) => fr.objectId === "ground")) {
      const t = trace.screenTriangles[f.triangleId];
      raycaster.setFromCamera(new THREE.Vector2(((f.x + 0.5) / W) * 2 - 1, 1 - ((f.y + 0.5) / H) * 2), camera);
      const hit = new THREE.Vector3();
      raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit);
      const vs = t.vertices.map((v) => v.varyings);
      const correct = blend(vs, f.baryPerspective);
      const naive = blend(vs, f.bary);
      worstCorrect = Math.max(worstCorrect, hit.distanceTo(new THREE.Vector3(...correct)));
      worstNaive = Math.max(worstNaive, hit.distanceTo(new THREE.Vector3(...naive)));
    }
    expect(worstCorrect).toBeLessThan(1e-9);
    expect(worstNaive).toBeGreaterThan(0.1);
  });
});

describe("early depth test, fragment shading and final frame (10–12)", () => {
  it("shows, at every pixel, the same object three.js's raycaster hits first", () => {
    const raycaster = new THREE.Raycaster();
    let agree = 0;
    const disagree: string[] = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        raycaster.setFromCamera(new THREE.Vector2(((x + 0.5) / W) * 2 - 1, 1 - ((y + 0.5) / H) * 2), camera);
        // Only hits between the near and far planes count, measured along the view direction.
        const hit = raycaster.intersectObjects(meshes, false).find((h) => {
          const depth = -h.point.clone().applyMatrix4(camera.matrixWorldInverse).z;
          return depth >= scene.camera.near && depth <= scene.camera.far;
        });
        const expected = hit ? (hit.object.userData.objectId as string) : null;
        const p = followPixel(trace, x, y)!;
        const ours = p.winner?.objectId ?? null;
        if (ours === expected) agree++;
        else disagree.push(`${x},${y}: ours ${ours}, three.js ${expected}`);
        if (hit && ours === expected) {
          // The depth buffer holds the hit point's depth, as the GPU would store it.
          expect(p.depth).toBeCloseTo((hit.point.clone().project(camera).z + 1) / 2, 6);
        }
      }
    }
    // Pixel centres that graze a silhouette edge may round either way; allow a handful.
    expect(disagree.length, disagree.join("\n")).toBeLessThanOrEqual(3);
    expect(agree).toBeGreaterThan(W * H - 4);
  });

  it("keeps the nearest fragment at every pixel", () => {
    for (let i = 0; i < W * H; i++) {
      const x = i % W, y = Math.floor(i / W);
      const p = followPixel(trace, x, y)!;
      if (p.fragments.length === 0) {
        expect(p.winner).toBeNull();
        expect(p.color).toEqual(scene.background);
        continue;
      }
      const nearest = Math.min(...p.fragments.map((f) => f.fragment.depth));
      expect(p.depth).toBe(nearest);
      expect(p.winner!.depth).toBe(nearest);
      expect(p.color).toEqual(trace.shaded[p.winner!.id]!.color);
    }
  });

  it("records each depth test against what the buffer held at that moment", () => {
    const seen = new Map<string, number>();
    for (const f of trace.fragments) {
      const key = `${f.x},${f.y}`;
      const before = seen.get(key) ?? 1;
      const d = trace.depthTests[f.id];
      expect(d.depthBefore).toBe(before);
      expect(d.passed).toBe(f.depth < before);
      if (d.passed) seen.set(key, f.depth);
    }
  });

  it("tests depth before shading: only fragments that pass are shaded", () => {
    expect(trace.shaded).toHaveLength(trace.fragments.length);
    trace.depthTests.forEach((d, i) => {
      if (d.passed) expect(trace.shaded[i]!.fragmentId).toBe(i);
      else expect(trace.shaded[i]).toBeNull();
    });
    expect(trace.depthTests.some((d) => !d.passed)).toBe(true);
  });

  it("shades each kind of object with its own formula", () => {
    const sample = (id: string) => trace.shaded.find((s) => s !== null && trace.fragments[s.fragmentId].objectId === id)!;
    expect(sample("pyramid").detail.kind).toBe("vertexColor");
    expect(sample("sphere").detail.kind).toBe("lambert");
    expect(sample("cube").detail.kind).toBe("lambert");
    expect(sample("ground").detail.kind).toBe("checker");
    // Ambient light keeps faces turned away from the light visible.
    for (const s of trace.shaded) if (s && s.detail.kind !== "vertexColor") expect(s.detail.light).toBeGreaterThanOrEqual(scene.light.ambient);
  });

  it("draws everything with culling off too, since the depth test hides the back faces", () => {
    const noCull = runPipeline(scene, { cullBackFaces: false, perspectiveCorrect: true });
    expect(noCull.fragments.length).toBeGreaterThan(trace.fragments.length);
    const changed = noCull.framebuffer.writer.filter((w, i) => (w < 0) !== (trace.framebuffer.writer[i] < 0)).length;
    expect(changed).toBe(0);
  });
});

describe("draw calls", () => {
  const t = runPipeline(defaultScene);

  it("issues one draw call per object, in scene order, whose slices cover the whole trace", () => {
    expect(t.drawCalls.map((d) => d.objectId)).toEqual(defaultScene.objects.map((o) => o.id));
    expect(t.drawCalls[0].fragments.start).toBe(0);
    expect(t.drawCalls[t.drawCalls.length - 1].fragments.end).toBe(t.fragments.length);
    for (const d of t.drawCalls) {
      for (const f of t.fragments.slice(d.fragments.start, d.fragments.end)) expect(f.objectId).toBe(d.objectId);
      for (const tri of t.triangles.slice(d.triangles.start, d.triangles.end)) expect(tri.objectId).toBe(d.objectId);
    }
  });

  it("builds the frame up: each draw call starts from the previous one's framebuffer", () => {
    expect(t.drawCalls[0].before.writer.every((w) => w === -1)).toBe(true);
    for (let i = 1; i < t.drawCalls.length; i++) expect(t.drawCalls[i].before).toEqual(t.drawCalls[i - 1].after);
    expect(t.drawCalls[t.drawCalls.length - 1].after).toEqual(t.framebuffer);
  });

  it("only changes pixels where its own fragments passed the depth test", () => {
    for (const d of t.drawCalls) {
      const passed = new Set(t.depthTests.slice(d.fragments.start, d.fragments.end).filter((r) => r.passed).map((r) => r.fragmentId));
      d.after.writer.forEach((w, i) => {
        if (w !== d.before.writer[i]) expect(passed.has(w)).toBe(true);
      });
    }
  });
});

describe("the default scene's teaching moments", () => {
  const t = runPipeline(defaultScene);
  const dc = (id: string) => t.drawCalls.find((d) => d.objectId === id)!;

  it("clipping cuts the cube at the edge of the view", () => {
    const cube = dc("cube");
    expect(t.clipped.slice(cube.clipped.start, cube.clipped.end).some((c) => c.status === "clipped")).toBe(true);
  });

  it("the cube, drawn first, hides part of the sphere, drawn later", () => {
    const sphere = dc("sphere");
    const hidden = t.depthTests.slice(sphere.fragments.start, sphere.fragments.end).filter((d) => {
      const f = t.fragments[d.fragmentId];
      const w = sphere.before.writer[f.y * t.framebuffer.width + f.x];
      return !d.passed && w >= 0 && t.fragments[w].objectId === "cube";
    }).length;
    const visible = t.framebuffer.writer.filter((w) => w >= 0 && t.fragments[w].objectId === "sphere").length;
    expect(hidden).toBeGreaterThan(10);
    expect(visible).toBeGreaterThan(hidden);
  });
});
