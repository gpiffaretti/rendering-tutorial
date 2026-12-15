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
