import { isDrawCallStage, STAGES, type Color, type DrawCall, type Range, type SceneObject, type Trace } from "../core";
import type { JourneyState } from "../journey";

/**
 * The CPU's draw loop as the learner sees it: which draw call is running, which are done,
 * and the framebuffer as it stands, filling in one object at a time.
 */

/** True while the journey is inside the per-draw-call loop (stages 1 to 12). */
export const inDrawCall = (state: JourneyState): boolean => isDrawCallStage(state.stageIndex);

/** The draw call the loop stages show. */
export const currentDrawCall = (trace: Trace, state: JourneyState): DrawCall =>
  trace.drawCalls[Math.min(Math.max(0, state.drawCall), trace.drawCalls.length - 1)];

/** The object the current draw call draws. */
export const drawCallObject = (scene: { readonly objects: readonly SceneObject[] }, state: JourneyState): SceneObject =>
  scene.objects[Math.min(Math.max(0, state.drawCall), scene.objects.length - 1)];

/** The part of `items` that a draw call produced. */
export const slice = <T>(items: readonly T[], range: Range): readonly T[] => items.slice(range.start, range.end);

/** Colours as 8-bit RGBA, for pixel pictures. */
export const toRgba = (colors: readonly Color[]): number[] =>
  colors.flatMap((c) => [...c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), 255]);

export type DrawCallStatus = "done" | "current" | "waiting";

export interface DrawCallQueueVM {
  /** For example "Draw call 2 of 4: Pyramid". */
  readonly title: string;
  /** The frame-level steps around the draw calls: the scene before, the finished frame after. */
  readonly scene: { readonly current: boolean };
  readonly final: { readonly current: boolean };
  readonly items: readonly { readonly index: number; readonly name: string; readonly status: DrawCallStatus }[];
  /** The framebuffer so far, as 8-bit RGBA (row 0 at the top). */
  readonly frame: { readonly width: number; readonly height: number; readonly rgba: readonly number[]; readonly label: string };
  /** Label for the "skip" button, or null when there is nothing to skip to. */
  readonly skip: string | null;
}

/** The draw-call queue and the frame filling in, shown above the stage picture at every stage. */
export const drawCallQueueViewModel = (trace: Trace, state: JourneyState): DrawCallQueueVM => {
  const n = trace.drawCalls.length;
  const id = STAGES[state.stageIndex].id;
  const loop = inDrawCall(state);
  const dc = currentDrawCall(trace, state);
  const status = (i: number): DrawCallStatus => {
    if (id === "final") return "done";
    if (!loop) return "waiting";
    return i < dc.index ? "done" : i === dc.index ? "current" : "waiting";
  };
  const name = (i: number) => trace.scene.objects.find((o) => o.id === trace.drawCalls[i].objectId)?.name ?? trace.drawCalls[i].objectId;

  // The colour buffer only changes when a draw call's fragment shader writes (its last stage).
  let fb = trace.drawCalls[0].before;
  let label = "Framebuffer: cleared, nothing drawn yet";
  if (id === "final") {
    fb = trace.framebuffer;
    label = `Framebuffer after all ${n} draw calls`;
  } else if (loop && id === "fragment") {
    fb = dc.after;
    label = `Framebuffer after draw call ${dc.index + 1}`;
  } else if (loop) {
    fb = dc.before;
    label = dc.index === 0 ? "Framebuffer: cleared, nothing drawn yet" : `Framebuffer so far (draw calls 1–${dc.index})`;
  }

  return {
    title: loop ? `Draw call ${dc.index + 1} of ${n}: ${name(dc.index)}` : id === "final" ? `All ${n} draw calls done` : `${n} draw calls to come, one per object`,
    scene: { current: id === "scene" },
    final: { current: id === "final" },
    items: trace.drawCalls.map((d) => ({ index: d.index, name: name(d.index), status: status(d.index) })),
    frame: { width: fb.width, height: fb.height, rgba: toRgba(fb.color), label },
    skip: loop ? (dc.index < n - 1 ? `Skip to draw call ${dc.index + 2}` : "Skip to the final frame") : null,
  };
};
