import {
  cameraWorldMatrix,
  frustumCorners,
  multiply,
  transformDirection,
  transformPoint,
  viewMatrix,
  type Color,
  type Mat4,
  type SceneObject,
  STAGES,
  type Scene,
  type Trace,
  type Vec3,
} from "../core";
import type { JourneyState } from "../journey";
import { currentDrawCall, drawCallObject, inDrawCall, slice, toRgba } from "./drawCalls";
import { displaySpace, followedDisplayPosition } from "./transforms";

export interface WorldObjectVM {
  readonly id: string;
  readonly name: string;
  /** Model-space data, handed to the renderer as-is. */
  readonly positions: readonly Vec3[];
  readonly colors: readonly Color[];
  readonly normals: readonly Vec3[];
  readonly indices: readonly number[];
  /** Model space → where it is drawn (world space, or camera space in stages 2 and 3), column-major. */
  readonly modelMatrix: Mat4;
  readonly selected: boolean;
  /** 1 for the object being drawn (or every object outside the draw loop), 0 for the rest. */
  readonly opacity: number;
  /**
   * How the mesh is drawn: solid; only its vertices as dots (the vertex shader stages, before
   * any triangle exists); as triangle edges (assembly, clipping); or not at all, because the
   * draw-call overlay shows what is left of it after clipping.
   */
  readonly style: "solid" | "points" | "wire" | "none";
  /** Draw a checkerboard instead of the vertex colour (the ground plane). */
  readonly checker: boolean;
}

export interface WorldViewVM {
  readonly objects: readonly WorldObjectVM[];
  readonly camera: {
    /** Camera → World, column-major: places the camera gizmo. */
    readonly worldMatrix: Mat4;
    readonly position: Vec3;
  };
  /** Line segments (pairs of world-space points) outlining the view frustum. */
  readonly frustumEdges: readonly (readonly [Vec3, Vec3])[];
  /** The near-plane rectangle, drawn filled to show where the image is formed. */
  readonly nearPlane: readonly [Vec3, Vec3, Vec3, Vec3];
  readonly light: { readonly direction: Vec3 };
  /** The followed vertex, where it is drawn right now. */
  readonly followed: Vec3 | null;
  /** False when the camera body has no place in the space shown (model space, or after projection). */
  readonly showCamera: boolean;
  /** False in model space, where there is no camera to have a frustum. */
  readonly showFrustum: boolean;
  /** Edges of the −1..1 clip box (as drawn) while the Projection stage plays; empty otherwise. */
  readonly clipBoxEdges: readonly (readonly [Vec3, Vec3])[];
  /** Extra shapes for the current draw call, already in display space (null when there are none). */
  readonly overlay: DrawCallOverlayVM | null;
  /** The pixel grid the −1..1 box turns into at the viewport stage, and the pixels written on it. */
  readonly screen: ScreenGridVM | null;
  /** 0..1: how far the camera has moved in on the −1..1 box (from the Projection stage on). */
  readonly focus: number;
  /** Which space the world view is showing, such as "Camera space". */
  readonly spaceName: string;
  /** At the final stage the panel shows the finished CPU frame instead of the 3D view (null otherwise). */
  readonly finalFrame: { readonly width: number; readonly height: number; readonly rgba: readonly number[] } | null;
}

export interface OverlayTriangle {
  readonly points: readonly [Vec3, Vec3, Vec3];
  readonly colors: readonly [Color, Color, Color];
}

export interface DrawCallOverlayVM {
  /** Filled triangles: the assembled (front-facing) ones, or what is left after clipping. */
  readonly triangles: readonly OverlayTriangle[];
  /** 1 for solid triangles; lower to see the edges behind them. */
  readonly opacity: number;
  /** Vertices to mark, such as the new ones clipping makes on the edge of the view. */
  readonly dots: readonly Vec3[];
  /** Triangle edges to draw on top: only the triangles still in the pipeline at this stage. */
  readonly edges: readonly (readonly [Vec3, Vec3])[];
}

const triangleEdges = (tris: readonly (readonly [Vec3, Vec3, Vec3])[]): [Vec3, Vec3][] =>
  tris.flatMap(([a, b, c]): [Vec3, Vec3][] => [[a, b], [b, c], [c, a]]);

export interface ScreenGridVM {
  readonly width: number;
  readonly height: number;
  /** 0..1, how far the box has become the grid (fades the grid in). */
  readonly amount: number;
  /** The grid's corners in display space: x from −halfX to halfX, y from −halfY to halfY, at depth z. */
  readonly halfX: number;
  readonly halfY: number;
  readonly z: number;
  /** Pixels to show on the grid, 8-bit RGBA with row 0 at the top; null for an empty grid. */
  readonly rgba: readonly number[] | null;
}

/** Fragments the early depth test threw away, before shading. */
export const REJECTED: Color = [0.85, 0.12, 0.12];

/** What the pixel grid shows: this draw call's fragments at rasterization, the depth test before shading, and the framebuffer after the fragment shader. */
const screenPixels = (trace: Trace, state: JourneyState): readonly number[] | null => {
  const id = STAGES[state.stageIndex].id;
  const dc = currentDrawCall(trace, state);
  if (id === "rasterize") {
    const { width } = trace.scene.frame;
    const cover: Color[] = dc.before.color.map((c) => [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35]);
    // Not shaded yet: covered pixels take the object's average colour, as in the stage picture.
    const colors = trace.scene.objects.find((o) => o.id === dc.objectId)!.mesh.colors;
    const avg = [0, 1, 2].map((i) => (colors.reduce((sum, c) => sum + c[i], 0) / colors.length) * 0.8) as unknown as Color;
    for (const f of slice(trace.fragments, dc.fragments)) cover[f.y * width + f.x] = avg;
    return toRgba(cover);
  }
  if (id === "depthTest") {
    // Before shading: fragments that pass keep the object's colour, rejected ones turn red.
    const { width } = trace.scene.frame;
    const cover: Color[] = dc.before.color.map((c) => [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35]);
    const colors = trace.scene.objects.find((o) => o.id === dc.objectId)!.mesh.colors;
    const avg = [0, 1, 2].map((i) => (colors.reduce((sum, c) => sum + c[i], 0) / colors.length) * 0.8) as unknown as Color;
    const passedAt = new Set<number>();
    for (const t of slice(trace.depthTests, dc.fragments)) {
      const f = trace.fragments[t.fragmentId];
      const i = f.y * width + f.x;
      if (t.passed) passedAt.add(i);
      cover[i] = passedAt.has(i) ? avg : REJECTED;
    }
    return toRgba(cover);
  }
  if (id === "fragment") return toRgba(dc.after.color);
  return null;
};

/** Stages of a draw call where only vertices exist yet: the vertex shader's. */
const POINT_STAGES = new Set(["drawCall", "model", "view", "projection", "vertexShader"]);
/** Stages after clipping: only the clipped triangles go on. */
const CLIPPED_STAGES = new Set(["divide", "viewport", "rasterize", "depthTest", "fragment"]);

/** What the current draw call's own triangles look like at assembly and after clipping. */
const drawCallOverlay = (trace: Trace, state: JourneyState, k: Vec3, divided: number, toDisplay: (p: Vec3) => Vec3): DrawCallOverlayVM | null => {
  const id = STAGES[state.stageIndex].id;
  const dc = currentDrawCall(trace, state);
  // Clip space as drawn: x, y, z over w, with w brought in as far as the divide has gone.
  const ndc = (v: { readonly clip: readonly number[] }): Vec3 => {
    const wd = 1 + (v.clip[3] - 1) * divided;
    return [(k[0] * v.clip[0]) / wd, (k[1] * v.clip[1]) / wd, (-k[2] * v.clip[2]) / wd];
  };
  // Nothing is divided before the divide stage, so every triangle can be drawn, even one reaching behind the camera.
  const drawable = (w: number) => divided === 0 || w > 1e-6;
  if (id === "assembly") {
    // Front-facing triangles filled; culled ones are left as bare edges.
    const vs = trace.vertices[dc.objectId];
    const triangles = slice(trace.triangles, dc.triangles)
      .filter((t) => !t.culled && t.vertices.every((i) => drawable(vs[i].clip[3])))
      .map((t): OverlayTriangle => ({
        points: t.vertices.map((i) => toDisplay(vs[i].model)) as unknown as OverlayTriangle["points"],
        colors: t.vertices.map((i) => vs[i].varyings.color) as unknown as OverlayTriangle["colors"],
      }));
    // Every edge, culled triangles included: this is the stage that drops them.
    return { triangles, opacity: 0.55, dots: [], edges: [] };
  }
  if (id === "clipping" || CLIPPED_STAGES.has(id)) {
    const triangles = slice(trace.screenTriangles, dc.screenTriangles).map(
      (t): OverlayTriangle => ({
        points: t.vertices.map(ndc) as unknown as OverlayTriangle["points"],
        colors: t.vertices.map((v) => v.varyings.color) as unknown as OverlayTriangle["colors"],
      }),
    );
    const dots =
      id === "clipping"
        ? slice(trace.clipped, dc.clipped).flatMap((c) => c.polygon.filter((v) => v.origin.kind === "intersection").map(ndc))
        : [];
    if (id === "clipping") {
      // The surviving (front-facing) triangles as they were before the cut, so the parts cut
      // away show as edges outside the box. Culled triangles are gone for good.
      const vs = trace.vertices[dc.objectId];
      const before = slice(trace.triangles, dc.triangles)
        .filter((t) => !t.culled && t.vertices.every((i) => drawable(vs[i].clip[3])))
        .map((t) => t.vertices.map((i) => toDisplay(vs[i].model)) as unknown as [Vec3, Vec3, Vec3]);
      return { triangles, opacity: 0.8, dots, edges: triangleEdges(before) };
    }
    // On the pixel grid the pixels are the point: from rasterization on, the triangles are only
    // a wireframe over them (as in the stage view), and the depth test and fragment stages show just the pixels.
    if (id === "depthTest" || id === "fragment") return null;
    const edges = triangleEdges(triangles.map((t) => t.points));
    return id === "rasterize" ? { triangles: [], opacity: 1, dots, edges } : { triangles, opacity: 1, dots, edges };
  }
  return null;
};

/** What the world view should draw for the current scene and journey state. */
export const worldViewModel = (scene: Scene, state: JourneyState, trace?: Trace): WorldViewVM => {
  const space = displaySpace(scene, state);
  const drawing = inDrawCall(state) ? drawCallObject(scene, state).id : null;
  const w = (p: Vec3) => transformPoint(space.world, p);
  const c = frustumCorners(scene.camera);
  // Divided by w, the camera's own position goes off to infinity (w = 0); before that it is the pyramid's tip.
  const divided = space.divided ?? 0;
  const drawApex = !space.modelSpace && (!space.projective || divided === 0);
  const f = {
    apex: drawApex ? w(c.apex) : ([0, 0, 0] as Vec3),
    near: c.near.map(w) as unknown as readonly [Vec3, Vec3, Vec3, Vec3],
    far: c.far.map(w) as unknown as readonly [Vec3, Vec3, Vec3, Vec3],
  };
  const edges: [Vec3, Vec3][] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    edges.push([f.near[i], f.near[j]], [f.far[i], f.far[j]], [f.near[i], f.far[i]]);
    if (drawApex) edges.push([f.apex, f.near[i]]);
  }
  // The −1..1 box the frustum squashes into, at the size the view draws it.
  const k: Vec3 = space.ndcScale ?? [1, 1, 1];
  const box: Vec3[] = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x * k[0], y * k[1], z * k[2]] as Vec3)));
  const boxEdges: [Vec3, Vec3][] = [];
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) boxEdges.push([box[i], box[i | bit]]);
  const stageId = STAGES[state.stageIndex].id;
  const style = (o: SceneObject): WorldObjectVM["style"] => {
    if (o.id !== drawing) return "solid";
    if (POINT_STAGES.has(stageId)) return "points";
    if (stageId === "assembly") return "wire";
    if (stageId === "clipping") return trace ? "none" : "wire";
    if (CLIPPED_STAGES.has(stageId)) return trace ? "none" : "solid";
    return "solid";
  };
  const current = drawing === null ? null : scene.objects.find((o) => o.id === drawing)!;
  const overlay = trace && current ? drawCallOverlay(trace, state, k, divided, (p) => transformPoint(space.object(current), p)) : null;
  const screen: ScreenGridVM | null =
    space.screen && space.screen > 0
      ? {
          width: scene.frame.width,
          height: scene.frame.height,
          amount: space.screen,
          halfX: k[0],
          halfY: k[1],
          z: -k[2] - 0.02,
          rgba: trace ? screenPixels(trace, state) : null,
        }
      : null;
  const finalFrame =
    trace && STAGES[state.stageIndex].id === "final"
      ? { width: trace.framebuffer.width, height: trace.framebuffer.height, rgba: toRgba(trace.framebuffer.color) }
      : null;
  return {
    objects: scene.objects.map((o) => ({
      id: o.id,
      name: o.name,
      positions: o.mesh.positions,
      colors: o.mesh.colors,
      normals: o.mesh.normals,
      indices: o.mesh.indices,
      modelMatrix: space.object(o),
      selected: o.id === state.selectedObjectId,
      // A draw call only ever sees its own mesh, so the other objects are hidden.
      opacity: drawing === null || drawing === o.id ? 1 : 0,
      checker: o.shading === "checker",
      style: style(o),
    })),
    overlay,
    screen,
    focus: space.focus ?? 0,
    camera: { worldMatrix: multiply(space.world, cameraWorldMatrix(scene.camera)), position: f.apex },
    frustumEdges: edges,
    nearPlane: f.near,
    // Directions don't survive a projective matrix, so light clip space as camera space is lit.
    light: { direction: transformDirection(space.projective ? viewMatrix(scene.camera) : space.world, scene.light.direction) },
    followed: followedDisplayPosition(scene, state, space),
    showCamera: !space.modelSpace && !space.projective,
    showFrustum: !space.modelSpace,
    // The dashed box is the target the frustum squashes into; once it has, the frustum is the box.
    clipBoxEdges: space.projective && divided > 0 && divided < 1 ? boxEdges : [],
    spaceName: finalFrame ? `The finished frame: ${finalFrame.width}×${finalFrame.height} pixels` : space.name,
    finalFrame,
  };
};
