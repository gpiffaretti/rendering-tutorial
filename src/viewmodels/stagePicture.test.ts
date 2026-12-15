import { describe, expect, it } from "vitest";
import { defaultScene, runPipeline, STAGES } from "../core";
import { stageText } from "../content/stages";
import { createJourney } from "../journey";
import { stagePictureViewModel, type Shape } from "./stagePicture";

const trace = runPipeline(defaultScene);
const stateAt = (i: number) => {
  const j = createJourney(defaultScene);
  j.goToStage(i);
  return j.getState();
};

const numbers = (s: Shape): readonly number[] => {
  switch (s.kind) {
    case "path":
      return s.points.flat();
    case "dot":
    case "text":
      return [...s.at];
    case "pixels":
      return s.rgba;
  }
};

describe("stage pictures", () => {
  it.each(STAGES.map((s, i) => [i, s.id] as const))("stage %i (%s) has a picture with finite numbers and a caption", (i, id) => {
    const vm = stagePictureViewModel(trace, stateAt(i));
    expect(vm.stageId).toBe(id);
    expect(vm.caption.length).toBeGreaterThan(0);
    expect(vm.panels.length).toBeGreaterThan(0);
    for (const p of vm.panels) {
      expect(p.shapes.length).toBeGreaterThan(0);
      const [x0, y0, x1, y1] = p.bounds;
      expect(x1).toBeGreaterThan(x0);
      expect(y1).toBeGreaterThan(y0);
      for (const s of p.shapes) expect(numbers(s).every(Number.isFinite)).toBe(true);
    }
  });

  it("every stage has its own text", () => {
    for (const s of STAGES) expect(stageText[s.id].summary).not.toMatch(/later milestone/);
  });

  it("stage 0 shows one panel per object", () => {
    expect(stagePictureViewModel(trace, stateAt(0)).panels.map((p) => p.label)).toEqual(defaultScene.objects.map((o) => o.name));
  });

  it("pixel pictures match the frame size", () => {
    const { width, height } = defaultScene.frame;
    for (const i of [9, 10, 11]) {
      for (const p of stagePictureViewModel(trace, stateAt(i)).panels)
        for (const s of p.shapes) if (s.kind === "pixels") expect(s.rgba.length).toBe(width * height * 4);
    }
  });

  it("the final frame is the framebuffer and asks for the GPU preview beside it", () => {
    const vm = stagePictureViewModel(trace, stateAt(11));
    expect(vm.showGpuPreview).toBe(true);
    const px = vm.panels[0].shapes.find((s) => s.kind === "pixels");
    const c = trace.framebuffer.color[0];
    expect(px && px.kind === "pixels" && px.rgba.slice(0, 3)).toEqual(c.map((v) => Math.round(v * 255)));
    expect(stagePictureViewModel(trace, stateAt(3)).showGpuPreview).toBe(false);
  });

  it("clipping marks the new vertices made at the edges", () => {
    const newVerts = trace.clipped.reduce((s, c) => s + c.polygon.filter((v) => v.origin.kind === "intersection").length, 0);
    const dots = stagePictureViewModel(trace, stateAt(6)).panels[0].shapes.filter((s) => s.kind === "dot").length;
    expect(newVerts).toBeGreaterThan(0);
    expect(dots).toBe(newVerts);
  });
});
