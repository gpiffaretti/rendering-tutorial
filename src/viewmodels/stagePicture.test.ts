import { describe, expect, it } from "vitest";
import { defaultScene, runPipeline, stageIndexOf, STAGES } from "../core";
import { stageText } from "../content/stages";
import { createJourney } from "../journey";
import { stagePictureViewModel, type Shape } from "./stagePicture";

const trace = runPipeline(defaultScene);
const stateAt = (i: number, drawCall = 0) => {
  const j = createJourney(defaultScene);
  j.goToStage(i);
  if (STAGES[i].inDrawCall) j.goToDrawCall(drawCall);
  return j.getState();
};
const at = (id: Parameters<typeof stageIndexOf>[0], drawCall = 0) => stateAt(stageIndexOf(id), drawCall);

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

  it("stage 0 shows the whole scene, and each draw call starts with its own mesh in model space", () => {
    expect(stagePictureViewModel(trace, stateAt(0)).panels).toHaveLength(1);
    defaultScene.objects.forEach((o, i) => expect(stagePictureViewModel(trace, at("drawCall", i)).panels[0].label).toContain(o.name.toLowerCase()));
  });

  it.each(defaultScene.objects.map((o, i) => [i, o.id] as const))("every stage of draw call %i (%s) has a picture with finite numbers", (dc) => {
    STAGES.forEach((s, i) => {
      if (!s.inDrawCall) return;
      for (const p of stagePictureViewModel(trace, stateAt(i, dc)).panels) {
        expect(p.shapes.length).toBeGreaterThan(0);
        for (const sh of p.shapes) expect(numbers(sh).every(Number.isFinite)).toBe(true);
      }
    });
  });

  it("the fragment stage shows the framebuffer exactly as the draw call left it", () => {
    trace.drawCalls.forEach((dc, i) => {
      const panels = stagePictureViewModel(trace, at("fragment", i)).panels;
      const after = panels[panels.length - 1].shapes[0];
      expect(after.kind === "pixels" && after.rgba.slice(0, 4 * 50)).toEqual(
        dc.after.color.slice(0, 50).flatMap((c) => [...c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), 255]),
      );
    });
  });

  it("pixel pictures match the frame size", () => {
    const { width, height } = defaultScene.frame;
    for (const i of [stageIndexOf("rasterize"), stageIndexOf("fragment"), stageIndexOf("final")]) {
      for (const p of stagePictureViewModel(trace, stateAt(i)).panels)
        for (const s of p.shapes) if (s.kind === "pixels") expect(s.rgba.length).toBe(width * height * 4);
    }
  });

  it("the final frame is the framebuffer and asks for the GPU preview beside it", () => {
    const vm = stagePictureViewModel(trace, at("final"));
    expect(vm.showGpuPreview).toBe(true);
    const px = vm.panels[0].shapes.find((s) => s.kind === "pixels");
    const c = trace.framebuffer.color[0];
    expect(px && px.kind === "pixels" && px.rgba.slice(0, 3)).toEqual(c.map((v) => Math.round(v * 255)));
    expect(stagePictureViewModel(trace, at("view")).showGpuPreview).toBe(false);
  });

  it("clipping marks the new vertices made at the edges, for the current draw call only", () => {
    let total = 0;
    trace.drawCalls.forEach((dc, i) => {
      const newVerts = trace.clipped.slice(dc.clipped.start, dc.clipped.end).reduce((s, c) => s + c.polygon.filter((v) => v.origin.kind === "intersection").length, 0);
      const dots = stagePictureViewModel(trace, at("clipping", i)).panels[0].shapes.filter((s) => s.kind === "dot").length;
      expect(dots).toBe(newVerts);
      total += newVerts;
    });
    expect(total).toBeGreaterThan(0);
  });
});
