/** The 12 stages of the journey, in order. Ids are stable; text lives in content/. */
export const STAGES = [
  { id: "scene", chapter: 0, title: "The scene", space: "Model space" },
  { id: "model", chapter: 0, title: "Model matrix", space: "Model → World" },
  { id: "view", chapter: 0, title: "View matrix", space: "World → Camera" },
  { id: "projection", chapter: 1, title: "Projection matrix", space: "Camera → Clip" },
  { id: "vertexShader", chapter: 1, title: "Vertex shader", space: "Stages 1–3 together" },
  { id: "assembly", chapter: 2, title: "Primitive assembly", space: "Vertices → Triangles" },
  { id: "clipping", chapter: 2, title: "Clipping", space: "Clip space" },
  { id: "divide", chapter: 2, title: "Perspective divide", space: "Clip → NDC" },
  { id: "viewport", chapter: 2, title: "Viewport transform", space: "NDC → Screen" },
  { id: "rasterize", chapter: 2, title: "Rasterization", space: "Triangles → Fragments" },
  { id: "fragment", chapter: 3, title: "Fragment shader + depth", space: "Fragments → Colours" },
  { id: "final", chapter: 3, title: "Final frame", space: "Framebuffer" },
] as const;

export type StageId = (typeof STAGES)[number]["id"];

export const CHAPTERS = [
  "Where things are",
  "How the camera sees",
  "From shapes to pixels",
  "Choosing each colour",
] as const;
