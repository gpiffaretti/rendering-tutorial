/**
 * The 14 stages of the journey, in order. Ids are stable; text lives in content/.
 *
 * The frame is drawn the way a real renderer draws it: the CPU walks the scene and issues one
 * draw call per object. `inDrawCall` marks the stages that run once per draw call, on that
 * object's mesh only; the journey loops through them for every object, and each loop ends with
 * that object's pixels written into the shared framebuffer.
 */
export const STAGES = [
  { id: "scene", chapter: 0, title: "The scene", space: "The whole scene", inDrawCall: false },
  { id: "drawCall", chapter: 0, title: "Draw call", space: "CPU → GPU, one object", inDrawCall: true },
  { id: "model", chapter: 1, title: "Model matrix", space: "Model → World", inDrawCall: true },
  { id: "view", chapter: 1, title: "View matrix", space: "World → Camera", inDrawCall: true },
  { id: "projection", chapter: 1, title: "Projection matrix", space: "Camera → Clip", inDrawCall: true },
  { id: "vertexShader", chapter: 1, title: "All in one line", space: "P · V · M", inDrawCall: true },
  { id: "assembly", chapter: 2, title: "Primitive assembly", space: "Vertices → Triangles", inDrawCall: true },
  { id: "clipping", chapter: 2, title: "Clipping", space: "Clip space", inDrawCall: true },
  { id: "divide", chapter: 2, title: "Perspective divide", space: "Clip → NDC", inDrawCall: true },
  { id: "viewport", chapter: 2, title: "Viewport transform", space: "NDC → Screen", inDrawCall: true },
  { id: "rasterize", chapter: 2, title: "Rasterization", space: "Triangles → Fragments", inDrawCall: true },
  { id: "depthTest", chapter: 3, title: "Early depth test", space: "Fragments → Survivors", inDrawCall: true },
  { id: "fragment", chapter: 3, title: "Fragment shader", space: "Survivors → Framebuffer", inDrawCall: true },
  { id: "final", chapter: 3, title: "Final frame", space: "Framebuffer", inDrawCall: false },
] as const;

export type StageId = (typeof STAGES)[number]["id"];

export const stageIndexOf = (id: StageId): number => STAGES.findIndex((s) => s.id === id);

/** The first and last stage of the per-draw-call loop. */
export const DRAW_CALL_FIRST = stageIndexOf("drawCall");
export const DRAW_CALL_LAST = stageIndexOf("fragment");

export const isDrawCallStage = (index: number): boolean => STAGES[index]?.inDrawCall ?? false;

export const CHAPTERS = [
  "On the CPU",
  "Vertex shader",
  "From shapes to pixels",
  "Writing pixels",
] as const;
