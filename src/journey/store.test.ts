import { describe, expect, it, vi } from "vitest";
import { defaultScene, stageIndexOf, STAGES } from "../core";
import { createJourney } from "./store";

describe("journey", () => {
  it("steps between stages and stays in range", () => {
    const j = createJourney(defaultScene);
    j.back();
    expect(j.getState().stageIndex).toBe(0);
    j.next();
    j.next();
    expect(j.getState().stageIndex).toBe(2);
    j.goToStage(99);
    expect(j.getState().stageIndex).toBe(STAGES.length - 1);
  });

  it("notifies subscribers and ignores unknown objects", () => {
    const j = createJourney(defaultScene);
    const listener = vi.fn();
    j.subscribe(listener);
    j.selectObject("cube");
    j.selectObject("nope");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(j.getState().selectedObjectId).toBe("cube");
  });

  it("clamps camera settings and applies them to the scene", () => {
    const j = createJourney(defaultScene);
    j.setCamera({ fovYDeg: 500, near: 2, far: 1 });
    const cam = j.currentScene().camera;
    expect(cam.fovYDeg).toBe(110);
    expect(cam.far).toBeGreaterThan(cam.near);
    j.resetCamera();
    expect(j.currentScene().camera.fovYDeg).toBe(defaultScene.camera.fovYDeg);
  });
});

describe("journey: draw calls", () => {
  const n = defaultScene.objects.length;

  it("loops stages 1 to 12 once per object, then shows the final frame", () => {
    const j = createJourney(defaultScene);
    const seen: string[] = [];
    while (j.canNext()) {
      j.next();
      const s = j.getState();
      seen.push(`${s.drawCall}:${STAGES[s.stageIndex].id}`);
    }
    const loop = STAGES.filter((s) => s.inDrawCall).map((s) => s.id);
    expect(seen).toEqual([...Array.from({ length: n }, (_, dc) => loop.map((id) => `${dc}:${id}`)).flat(), `${n - 1}:final`]);
    // And Back retraces the same path.
    const back: string[] = [];
    while (j.canBack()) {
      j.back();
      const s = j.getState();
      back.push(`${s.drawCall}:${STAGES[s.stageIndex].id}`);
    }
    expect(back.slice(0, -1).reverse()).toEqual(seen.slice(0, -1));
    expect(j.getState().stageIndex).toBe(0);
  });

  it("jumps between draw calls and skips ahead", () => {
    const j = createJourney(defaultScene);
    j.goToStage(stageIndexOf("clipping"));
    j.goToDrawCall(2);
    expect(j.getState()).toMatchObject({ stageIndex: stageIndexOf("clipping"), drawCall: 2 });
    j.skipDrawCall();
    expect(j.getState()).toMatchObject({ stageIndex: stageIndexOf("drawCall"), drawCall: 3 });
    j.skipDrawCall();
    expect(STAGES[j.getState().stageIndex].id).toBe("final");
    j.goToStage(0);
    j.goToDrawCall(1);
    expect(j.getState()).toMatchObject({ stageIndex: stageIndexOf("drawCall"), drawCall: 1 });
    j.goToDrawCall(99);
    expect(j.getState().drawCall).toBe(n - 1);
  });
});

describe("journey: transformations", () => {
  it("plays a transformation when stepping into it, and shows it finished when jumping", () => {
    const j = createJourney(defaultScene);
    j.next(); // into stage 1, the first draw call
    j.next(); // into stage 2, the Model matrix
    expect(j.getState()).toMatchObject({ stageIndex: 2, drawCall: 0, scrub: 0, playing: true });
    j.tick(1);
    expect(j.getState().scrub).toBeCloseTo(0.25);
    j.tick(10);
    expect(j.getState()).toMatchObject({ scrub: 1, playing: false });
    j.goToStage(4);
    expect(j.getState()).toMatchObject({ scrub: 1, playing: false });
    j.next(); // stage 5 has no transformation of its own
    expect(j.getState()).toMatchObject({ stageIndex: 5, playing: false });
  });

  it("stops playing when the learner scrubs, and replays from the start once finished", () => {
    const j = createJourney(defaultScene);
    j.goToStage(2);
    j.play();
    expect(j.getState()).toMatchObject({ playing: true, scrub: 0 });
    j.setScrub(0.4);
    expect(j.getState()).toMatchObject({ playing: false, scrub: 0.4 });
    j.togglePlay();
    expect(j.getState()).toMatchObject({ playing: true, scrub: 0.4 });
    j.goToStage(0);
    j.play();
    expect(j.getState().playing).toBe(false);
  });

  it("follows only vertices that exist, and picking one selects its object", () => {
    const j = createJourney(defaultScene);
    j.followVertex({ objectId: "cube", index: 999 });
    expect(j.getState().followed).toBeNull();
    j.pickVertex({ objectId: "pyramid", index: 2 });
    expect(j.getState()).toMatchObject({ selectedObjectId: "pyramid", followed: { objectId: "pyramid", index: 2 } });
  });

  it("applies clamped object changes to the scene and can undo them", () => {
    const j = createJourney(defaultScene);
    j.setObjectTransform("cube", { rotationDeg: [0, 400, 0], position: [1, 2, 3] });
    const cube = j.currentScene().objects.find((o) => o.id === "cube")!;
    expect(cube.transform.rotationDeg[1]).toBe(180);
    expect(cube.transform.position).toEqual([1, 2, 3]);
    expect(cube.transform.scale).toEqual(defaultScene.objects[0].transform.scale);
    j.resetObject("cube");
    expect(j.currentScene().objects.find((o) => o.id === "cube")!.transform).toEqual(defaultScene.objects[0].transform);
  });
});
