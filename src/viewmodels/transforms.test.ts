import { describe, expect, it } from "vitest";
import { at, defaultScene, modelMatrix, multiply, runPipeline, STAGES, stageIndexOf, viewMatrix, type StageId } from "../core";
import { createJourney } from "../journey";
import { stagePictureViewModel } from "./stagePicture";
import { followedVertexViewModel, matrixInspectorViewModel, NDC_DISPLAY_SCALE, num, scrubViewModel, vecText } from "./transforms";
import { slice } from "./drawCalls";
import { REJECTED, worldViewModel } from "./world";

/** The journey at a stage of the pyramid's draw call (the second one), with the pyramid's tip followed. */
const setup = (stage: StageId, scrub = 1) => {
  const j = createJourney(defaultScene);
  j.goToStage(stageIndexOf(stage));
  j.goToDrawCall(1);
  j.setScrub(scrub);
  j.followVertex({ objectId: "pyramid", index: 2 });
  return j;
};
const trace = runPipeline(defaultScene);
const pyramid = defaultScene.objects.find((o) => o.id === "pyramid")!;

describe("matrix inspector", () => {
  it("shows the finished Model matrix of the followed vertex's object, and applies it to the vertex", () => {
    const vm = matrixInspectorViewModel(trace, setup("model").getState())!;
    const m = modelMatrix(pyramid.transform.position, pyramid.transform.rotationDeg, pyramid.transform.scale);
    expect(vm.title).toContain("Pyramid");
    expect(vm.status).toBe("final");
    vm.cells.forEach((c, i) => expect(c.value).toBe(num(at(m, Math.floor(i / 4), i % 4))));
    expect(vm.product?.output).toBe(vecText([...trace.vertices.pyramid[2].world, 1]));
    expect(vm.objectControls?.objectId).toBe("pyramid");
  });

  it("shows the identity at the start of a transformation and names the running phase", () => {
    const vm = matrixInspectorViewModel(trace, setup("model", 0).getState())!;
    expect(vm.cells.map((c) => c.value)).toEqual(["1.00", "0.00", "0.00", "0.00", "0.00", "1.00", "0.00", "0.00", "0.00", "0.00", "1.00", "0.00", "0.00", "0.00", "0.00", "1.00"]);
    expect(matrixInspectorViewModel(trace, setup("model", 0.5).getState())!.status).toBe("at 50%: rotate");
  });

  it("highlights the hovered group and explains it", () => {
    const j = setup("projection");
    j.hoverMatrixGroup("w");
    const vm = matrixInspectorViewModel(trace, j.getState())!;
    expect(vm.cells.filter((c) => c.highlighted).length).toBe(1);
    expect(vm.cells[3 * 4 + 2]).toMatchObject({ value: "−1.00", highlighted: true });
    expect(vm.note).toMatch(/distance/);
    expect(vm.product?.output).toBe(vecText(trace.vertices.pyramid[2].clip));
  });

  it("is only shown for the vertex shader's stages", () => {
    expect(matrixInspectorViewModel(trace, createJourney(defaultScene).getState())).toBeNull();
    expect(matrixInspectorViewModel(trace, setup("vertexShader").getState())!.title).toContain("P · V · M");
    expect(matrixInspectorViewModel(trace, setup("assembly").getState())).toBeNull();
  });
});

describe("followed vertex", () => {
  it("reveals one more space per stage, live while scrubbing", () => {
    const start = followedVertexViewModel(trace, setup("model", 0).getState())!;
    expect(start.rows[1]).toEqual({ space: "World", value: vecText([0, 1, 0, 1]), state: "current" });
    expect(start.rows[2].value).toBe("…");
    const end = followedVertexViewModel(trace, setup("viewport").getState())!;
    expect(end.rows.every((r) => r.value !== "…")).toBe(true);
    expect(end.rows[5].value).toMatch(/^pixel \(\d+, \d+\), depth/);
  });
});

describe("world view during the transformations", () => {
  it("puts the camera at the origin, looking down −z, at the end of the View transition", () => {
    const vm = worldViewModel(defaultScene, setup("view").getState());
    vm.camera.position.forEach((c) => expect(c).toBeCloseTo(0, 9));
    expect(vm.spaceName).toBe("Camera space");
    const p = vm.followed!;
    const expected = trace.vertices.pyramid[2].eye;
    p.forEach((c, i) => expect(c).toBeCloseTo(expected[i], 9));
  });

  it("starts the draw call's object at the origin when the Model transition starts, shown as vertices only", () => {
    const vm = worldViewModel(defaultScene, setup("model", 0).getState());
    expect(vm.followed).toEqual([0, 1, 0]);
    expect(vm.objects.find((o) => o.id === "pyramid")!.style).toBe("points");
  });

  it("builds triangles at assembly and keeps only the clipped ones afterwards", () => {
    const j = setup("assembly");
    j.goToDrawCall(0); // the cube, which crosses the left edge of the view
    const dc = trace.drawCalls[0];
    const asm = worldViewModel(defaultScene, j.getState(), trace);
    expect(asm.objects[0].style).toBe("wire");
    expect(asm.overlay!.triangles).toHaveLength(trace.triangles.slice(dc.triangles.start, dc.triangles.end).filter((t) => !t.culled).length);
    j.goToStage(stageIndexOf("clipping"));
    const clip = worldViewModel(defaultScene, j.getState(), trace);
    expect(clip.overlay!.triangles).toHaveLength(dc.screenTriangles.end - dc.screenTriangles.start);
    expect(clip.overlay!.dots.length).toBeGreaterThan(0);
    // From clipping on, culled triangles are gone: only the front-facing ones' edges are drawn.
    expect(clip.objects[0].style).toBe("none");
    expect(clip.overlay!.edges).toHaveLength(3 * asm.overlay!.triangles.length);
    // Clipping happens in clip space, drawn without dividing by w: every clipped triangle lies
    // inside the 45° pyramid, |x| ≤ w and |y| ≤ w.
    for (const t of slice(trace.screenTriangles, dc.screenTriangles))
      for (const v of t.vertices) for (const i of [0, 1]) expect(Math.abs(v.clip[i])).toBeLessThanOrEqual(v.clip[3] + 1e-6);
    for (const [ti, t] of clip.overlay!.triangles.entries())
      t.points.forEach((p, vi) => {
        const c = slice(trace.screenTriangles, dc.screenTriangles)[ti].vertices[vi].clip;
        expect(p[0]).toBeCloseTo(c[0], 9);
        expect(p[2]).toBeCloseTo(-c[2], 9);
      });
    // After the divide, they sit inside the −1..1 box.
    j.goToStage(stageIndexOf("viewport"));
    j.setScrub(0);
    for (const t of worldViewModel(defaultScene, j.getState(), trace).overlay!.triangles) for (const p of t.points) p.forEach((c) => expect(Math.abs(c)).toBeLessThanOrEqual(NDC_DISPLAY_SCALE + 1e-6));
    j.goToStage(stageIndexOf("rasterize"));
    const raster = worldViewModel(defaultScene, j.getState(), trace);
    expect(raster.objects[0].style).toBe("none");
    expect(raster.overlay!.edges).toHaveLength(3 * (dc.screenTriangles.end - dc.screenTriangles.start));
  });

  it("shows only the draw call's mesh, in model space, at the Draw call stage", () => {
    const vm = worldViewModel(defaultScene, setup("drawCall").getState());
    expect(vm.showCamera).toBe(false);
    expect(vm.spaceName).toMatch(/^Model space/);
    expect(vm.objects.map((o) => o.opacity)).toEqual(defaultScene.objects.map((o) => (o.id === "pyramid" ? 1 : 0)));
    expect(vm.objects.find((o) => o.id === "pyramid")!.modelMatrix).toEqual(modelMatrix([0, 0, 0], [0, 0, 0], [1, 1, 1]));
    expect(vm.followed).toEqual(pyramid.mesh.positions[2]);
  });

  it("stretches the frustum into the 45° clip-space pyramid at Projection, and divides it into the box at step 8", () => {
    const k = NDC_DISPLAY_SCALE;
    const cam = defaultScene.camera;
    const start = worldViewModel(defaultScene, setup("projection", 0).getState());
    const v = viewMatrix(cam);
    const cube = defaultScene.objects[0];
    // At the start it is plain camera space.
    expect(start.objects[0].modelMatrix.map((x) => +x.toFixed(9))).toEqual(
      multiply(v, modelMatrix(cube.transform.position, cube.transform.rotationDeg, cube.transform.scale)).map((x) => +x.toFixed(9)),
    );
    const end = worldViewModel(defaultScene, setup("projection", 1).getState());
    expect(end.showCamera).toBe(false);
    expect(end.clipBoxEdges).toHaveLength(0);
    // Clip space drawn as x, y, z: the far plane's corners sit at (±far, ±far, −far) (depth flipped back).
    const farCorners = end.frustumEdges.flat().filter((p) => p[2] < -cam.far + 1e-6);
    expect(farCorners.length).toBeGreaterThan(0);
    for (const p of farCorners) {
      expect(Math.abs(p[0])).toBeCloseTo(cam.far, 6);
      expect(Math.abs(p[1])).toBeCloseTo(cam.far, 6);
    }
    // The pyramid keeps its tip: four edges run to it.
    expect(end.frustumEdges).toHaveLength(16);
    // The followed vertex sits at its clip-space x, y, z, nothing divided.
    const c = trace.vertices.pyramid[2].clip;
    end.followed!.forEach((x, i) => expect(x).toBeCloseTo(c[i] * (i === 2 ? -1 : 1), 6));

    // Step 8: the dashed box shows while the pyramid squashes into it; then everything is in NDC.
    expect(worldViewModel(defaultScene, setup("divide", 0.3).getState()).clipBoxEdges).toHaveLength(12);
    const divided = worldViewModel(defaultScene, setup("divide", 1).getState());
    expect(divided.clipBoxEdges).toHaveLength(0);
    expect(divided.focus).toBe(1);
    for (const [a, b] of divided.frustumEdges) for (const p of [a, b]) p.forEach((x) => expect(Math.abs(x)).toBeCloseTo(k, 6));
    divided.followed!.forEach((x, i) => expect(x).toBeCloseTo((c[i] / c[3]) * k * (i === 2 ? -1 : 1), 6));
  });

  it("turns the box into the pixel grid during the viewport stage", () => {
    const k = NDC_DISPLAY_SCALE;
    const start = worldViewModel(defaultScene, setup("viewport", 0).getState(), trace);
    expect(start.screen).toBeNull();
    const end = worldViewModel(defaultScene, setup("viewport", 1).getState(), trace);
    const { width, height } = defaultScene.frame;
    expect(end.screen).toMatchObject({ width, height, amount: 1 });
    expect(end.screen!.halfX / end.screen!.halfY).toBeCloseTo(width / height, 9);
    expect(end.screen!.halfY).toBeCloseTo(k, 9);
    // The triangles still sit inside the grid's rectangle.
    for (const t of end.overlay!.triangles) for (const p of t.points) expect(Math.abs(p[0])).toBeLessThanOrEqual(end.screen!.halfX + 1e-6);
    const frag = worldViewModel(defaultScene, setup("fragment").getState(), trace);
    expect(frag.screen!.rgba).toHaveLength(width * height * 4);
    expect(scrubViewModel(setup("viewport", 0.5).getState()).visible).toBe(true);
  });

  it("marks the sphere's fragments that fail the early depth test in red, and shades only the rest", () => {
    const j = createJourney(defaultScene);
    j.goToStage(stageIndexOf("depthTest"));
    j.goToDrawCall(defaultScene.objects.findIndex((o) => o.id === "sphere"));
    expect(STAGES[j.getState().stageIndex].id).toBe("depthTest");
    const rgba = worldViewModel(defaultScene, j.getState(), trace).screen!.rgba!;
    const red = [0, 1, 2].map((i) => Math.round(REJECTED[i] * 255));
    let reds = 0;
    for (let i = 0; i < rgba.length; i += 4) if (rgba[i] === red[0] && rgba[i + 1] === red[1] && rgba[i + 2] === red[2]) reds++;
    expect(reds).toBeGreaterThan(10);
    const caption = stagePictureViewModel(trace, j.getState()).caption;
    expect(caption).toMatch(/thrown away without being shaded/);
  });

  it("shows the finished CPU frame in the world view at the final stage only", () => {
    const j = createJourney(defaultScene);
    j.goToStage(stageIndexOf("final"));
    const vm = worldViewModel(defaultScene, j.getState(), trace);
    expect(vm.finalFrame).toMatchObject({ width: trace.framebuffer.width, height: trace.framebuffer.height });
    expect(vm.finalFrame!.rgba).toHaveLength(trace.framebuffer.width * trace.framebuffer.height * 4);
    expect(worldViewModel(defaultScene, setup("fragment").getState(), trace).finalFrame).toBeNull();
  });

  it("hides the objects that are not in the current draw call", () => {
    const loop = worldViewModel(defaultScene, setup("assembly").getState());
    expect(loop.objects.map((o) => o.opacity)).toEqual(defaultScene.objects.map((o) => (o.id === "pyramid" ? 1 : 0)));
    expect(loop.showFrustum).toBe(true);
    const whole = worldViewModel(defaultScene, createJourney(defaultScene).getState()); // stage 0, the whole scene
    expect(whole.objects.every((o) => o.opacity === 1)).toBe(true);
  });

  it("hides the followed vertex while another object's draw call runs", () => {
    const j = setup("view");
    j.goToDrawCall(0);
    expect(worldViewModel(defaultScene, j.getState()).followed).toBeNull();
    expect(followedVertexViewModel(trace, j.getState())!.notes[0]).toMatch(/draw call 2/);
  });
});

describe("transformation pictures", () => {
  it.each(["model", "view", "projection"] as const)("stage %s has finite numbers all through its scrub", (stage) => {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const vm = stagePictureViewModel(trace, setup(stage, t).getState());
      for (const p of vm.panels) {
        p.bounds.forEach((b) => expect(Number.isFinite(b)).toBe(true));
        for (const s of p.shapes) if (s.kind === "path") s.points.flat().forEach((n) => expect(Number.isFinite(n)).toBe(true));
      }
    }
    const sv = scrubViewModel(setup(stage, 0.1).getState());
    expect(sv.visible).toBe(true);
    expect(sv.phases.filter((p) => p.active)).toHaveLength(1);
  });
});
