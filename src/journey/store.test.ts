import { describe, expect, it, vi } from "vitest";
import { defaultScene, STAGES } from "../core";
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

describe("journey: transformations", () => {
  it("plays a transformation when stepping into it, and shows it finished when jumping", () => {
    const j = createJourney(defaultScene);
    j.next(); // into stage 1, the Model matrix
    expect(j.getState()).toMatchObject({ stageIndex: 1, scrub: 0, playing: true });
    j.tick(1);
    expect(j.getState().scrub).toBeCloseTo(1 / 12);
    j.tick(20);
    expect(j.getState()).toMatchObject({ scrub: 1, playing: false });
    j.goToStage(3);
    expect(j.getState()).toMatchObject({ scrub: 1, playing: false });
    j.next(); // stage 4 has no transformation of its own
    expect(j.getState()).toMatchObject({ stageIndex: 4, playing: false });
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
    expect(cube.transform.scale).toEqual([1, 1, 1]);
    j.resetObject("cube");
    expect(j.currentScene().objects.find((o) => o.id === "cube")!.transform).toEqual(defaultScene.objects[0].transform);
  });
});
