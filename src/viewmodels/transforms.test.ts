import { describe, expect, it } from "vitest";
import { at, defaultScene, modelMatrix, runPipeline } from "../core";
import { createJourney } from "../journey";
import { stagePictureViewModel } from "./stagePicture";
import { followedVertexViewModel, matrixInspectorViewModel, num, scrubViewModel, vecText } from "./transforms";
import { worldViewModel } from "./world";

const setup = (stage: number, scrub = 1) => {
  const j = createJourney(defaultScene);
  j.goToStage(stage);
  j.setScrub(scrub);
  j.followVertex({ objectId: "pyramid", index: 2 });
  return j;
};
const trace = runPipeline(defaultScene);
const pyramid = defaultScene.objects.find((o) => o.id === "pyramid")!;

describe("matrix inspector", () => {
  it("shows the finished Model matrix of the followed vertex's object, and applies it to the vertex", () => {
    const vm = matrixInspectorViewModel(trace, setup(1).getState())!;
    const m = modelMatrix(pyramid.transform.position, pyramid.transform.rotationDeg, pyramid.transform.scale);
    expect(vm.title).toContain("Pyramid");
    expect(vm.status).toBe("final");
    vm.cells.forEach((c, i) => expect(c.value).toBe(num(at(m, Math.floor(i / 4), i % 4))));
    expect(vm.product?.output).toBe(vecText([...trace.vertices.pyramid[2].world, 1]));
    expect(vm.objectControls?.objectId).toBe("pyramid");
  });

  it("shows the identity at the start of a transformation and names the running phase", () => {
    const vm = matrixInspectorViewModel(trace, setup(1, 0).getState())!;
    expect(vm.cells.map((c) => c.value)).toEqual(["1.00", "0.00", "0.00", "0.00", "0.00", "1.00", "0.00", "0.00", "0.00", "0.00", "1.00", "0.00", "0.00", "0.00", "0.00", "1.00"]);
    expect(matrixInspectorViewModel(trace, setup(1, 0.4).getState())!.status).toBe("at 40%: pyramid rotate");
  });

  it("highlights the hovered group and explains it", () => {
    const j = setup(3);
    j.hoverMatrixGroup("w");
    const vm = matrixInspectorViewModel(trace, j.getState())!;
    expect(vm.cells.filter((c) => c.highlighted).length).toBe(1);
    expect(vm.cells[3 * 4 + 2]).toMatchObject({ value: "−1.00", highlighted: true });
    expect(vm.note).toMatch(/distance/);
    expect(vm.product?.output).toBe(vecText(trace.vertices.pyramid[2].clip));
  });

  it("is only shown for stages 1 to 4", () => {
    expect(matrixInspectorViewModel(trace, setup(0).getState())).toBeNull();
    expect(matrixInspectorViewModel(trace, setup(4).getState())!.title).toContain("P · V · M");
    expect(matrixInspectorViewModel(trace, setup(5).getState())).toBeNull();
  });
});

describe("followed vertex", () => {
  it("reveals one more space per stage, live while scrubbing", () => {
    const start = followedVertexViewModel(trace, setup(1, 0).getState())!;
    expect(start.rows[1]).toEqual({ space: "World", value: vecText([0, 1, 0, 1]), state: "current" });
    expect(start.rows[2].value).toBe("…");
    const end = followedVertexViewModel(trace, setup(8).getState())!;
    expect(end.rows.every((r) => r.value !== "…")).toBe(true);
    expect(end.rows[5].value).toMatch(/^pixel \(\d+, \d+\), depth/);
  });
});

describe("world view during the transformations", () => {
  it("puts the camera at the origin, looking down −z, at the end of the View transition", () => {
    const vm = worldViewModel(defaultScene, setup(2).getState());
    vm.camera.position.forEach((c) => expect(c).toBeCloseTo(0, 9));
    expect(vm.spaceName).toBe("Camera space");
    const p = vm.followed!;
    const expected = trace.vertices.pyramid[2].eye;
    p.forEach((c, i) => expect(c).toBeCloseTo(expected[i], 9));
  });

  it("starts every object at the origin when the Model transition starts", () => {
    const vm = worldViewModel(defaultScene, setup(1, 0.26).getState()); // the pyramid's turn has just begun
    expect(vm.followed).toEqual([0, 1, 0]);
  });
});

describe("transformation pictures", () => {
  it.each([1, 2, 3])("stage %i has finite numbers all through its scrub", (stage) => {
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const vm = stagePictureViewModel(trace, setup(stage, t).getState());
      for (const p of vm.panels) {
        p.bounds.forEach((b) => expect(Number.isFinite(b)).toBe(true));
        for (const s of p.shapes) if (s.kind === "path") s.points.flat().forEach((n) => expect(Number.isFinite(n)).toBe(true));
      }
    }
    const sv = scrubViewModel(defaultScene, setup(stage, 0.1).getState());
    expect(sv.visible).toBe(true);
    expect(sv.phases.filter((p) => p.active)).toHaveLength(1);
  });
});

describe("stage 1 draw loop in the views", () => {
  it("hides objects that are waiting, fades in the current one, and inspects it", () => {
    const state = setup(1, 0.25 + 0.25 * 0.1).getState(); // the pyramid's turn, half faded in
    const world = worldViewModel(defaultScene, state);
    const op = Object.fromEntries(world.objects.map((o) => [o.id, o.opacity]));
    expect(op.cube).toBe(1);
    expect(op.pyramid).toBeCloseTo(0.5);
    expect(op.sphere).toBe(0);
    expect(matrixInspectorViewModel(trace, state)!.title).toContain("Pyramid");
    const scrub = scrubViewModel(defaultScene, state);
    expect(scrub.phases.map((p) => p.name)).toEqual(defaultScene.objects.map((o) => o.name));
    expect(scrub.phases.find((p) => p.active)?.name).toBe("Pyramid");
    expect(scrub.percent).toContain("fading in");
    const picture = stagePictureViewModel(trace, state);
    expect(picture.caption).toMatch(/pyramid appears/);
  });

  it("hides the followed vertex until its object is drawn", () => {
    expect(worldViewModel(defaultScene, setup(1, 0.1).getState()).followed).toBeNull();
  });
});
