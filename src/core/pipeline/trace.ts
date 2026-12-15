import type { Mat4 } from "../math/mat4";
import type { Vec3 } from "../math/vec";
import { projectionMatrix, viewMatrix } from "../scene/camera";
import type { Color, Scene } from "../scene/types";
import { assemble } from "./assemble";
import { clipTriangle, insideClipVolume } from "./clip";
import { clearFramebuffer, depthTest, fragmentShader, writeColor } from "./fragment";
import { doubleArea, interpolateVaryings, rasterizeTriangle } from "./rasterize";
import { perspectiveDivide, toScreen, viewportTransform } from "./screen";
import type {
  AssembledTriangle,
  ClippedTriangle,
  ClipVertex,
  DepthTestResult,
  Fragment,
  Framebuffer,
  ObjectMatrices,
  ScreenTriangle,
  ShadedFragment,
  ShadedVertex,
} from "./types";
import { objectMatrices, vertexShader } from "./vertex";

export interface TraceOptions {
  /** Skip triangles facing away from the camera (stage 5). */
  readonly cullBackFaces: boolean;
  /** Interpolate varyings with perspective-correct weights (stage 11's "go deeper" toggle). */
  readonly perspectiveCorrect: boolean;
}

export const DEFAULT_TRACE_OPTIONS: TraceOptions = { cullBackFaces: true, perspectiveCorrect: true };

/**
 * Every stage's output for one run of the pipeline over the scene. The UI never recomputes
 * anything: it reads this, so the numbers, the text and the pictures always agree.
 */
export interface Trace {
  readonly scene: Scene;
  readonly options: TraceOptions;
  readonly view: Mat4;
  readonly projection: Mat4;
  /** Per object, in scene order. */
  readonly objects: readonly ObjectMatrices[];
  /** Stages 0–4: every vertex of every object, keyed by object id. */
  readonly vertices: Readonly<Record<string, readonly ShadedVertex[]>>;
  /** Stage 5: every triangle in draw order, culled ones included (flagged). */
  readonly triangles: readonly AssembledTriangle[];
  /** Stage 6: one entry per triangle that survived culling. */
  readonly clipped: readonly ClippedTriangle[];
  /** Stages 7–8: the triangles left after clipping, divided and mapped to pixels. */
  readonly screenTriangles: readonly ScreenTriangle[];
  /** Stage 9: every covered pixel of every triangle, in the order they were produced. */
  readonly fragments: readonly Fragment[];
  /** Stage 10: the early depth test for each fragment (same order as `fragments`). */
  readonly depthTests: readonly DepthTestResult[];
  /** Stage 11: the fragment shader's result for each fragment, or null if the depth test rejected it first. */
  readonly shaded: readonly (ShadedFragment | null)[];
  /** Stage 12. */
  readonly framebuffer: Framebuffer;
  /** One entry per draw call (one per object, in scene order): what it produced and the frame after it. */
  readonly drawCalls: readonly DrawCall[];
}

/** A half-open range [start, end) of positions in one of the trace's arrays. */
export interface Range {
  readonly start: number;
  readonly end: number;
}

/**
 * One draw call: the CPU binds one object's mesh, sets its uniforms (M, plus the shared V and P)
 * and asks the GPU to draw it. Everything it produced sits in a contiguous slice of the trace.
 */
export interface DrawCall {
  readonly index: number;
  readonly objectId: string;
  /** Slices of `triangles`, `clipped`, `screenTriangles` and `fragments` (also `shaded` and `depthTests`). */
  readonly triangles: Range;
  readonly clipped: Range;
  readonly screenTriangles: Range;
  readonly fragments: Range;
  /** The framebuffer as this draw call found it, and as it left it. */
  readonly before: Framebuffer;
  readonly after: Framebuffer;
}

const snapshot = (fb: Framebuffer): Framebuffer => ({ ...fb, color: [...fb.color], depth: [...fb.depth], writer: [...fb.writer] });

/** Run the whole teaching pipeline once and keep every intermediate result. */
export const runPipeline = (scene: Scene, options: TraceOptions = DEFAULT_TRACE_OPTIONS): Trace => {
  const { width, height } = scene.frame;
  const view = viewMatrix(scene.camera);
  const projection = projectionMatrix(scene.camera);

  const objects: ObjectMatrices[] = [];
  const vertices: Record<string, ShadedVertex[]> = {};
  const triangles: AssembledTriangle[] = [];
  const clipped: ClippedTriangle[] = [];
  const screenTriangles: ScreenTriangle[] = [];
  const fragments: Fragment[] = [];
  const shaded: (ShadedFragment | null)[] = [];
  const depthTests: DepthTestResult[] = [];
  const fb = clearFramebuffer(width, height, scene.background);
  const drawCalls: DrawCall[] = [];

  // The CPU's draw loop: one draw call per object, all writing into the same framebuffer.
  for (const object of scene.objects) {
    const before = snapshot(fb);
    const starts = [triangles.length, clipped.length, screenTriangles.length, fragments.length];

    // Stages 1–4: the vertex shader, once per vertex.
    const matrices = objectMatrices(object, view, projection);
    objects.push(matrices);
    const vs = vertexShader(object, matrices, view, projection);
    vertices[object.id] = vs;

    // Stage 5: assemble triangles and cull back faces.
    const assembled = assemble(object.id, object.mesh.indices, vs, triangles.length, options.cullBackFaces);
    triangles.push(...assembled);

    for (const tri of assembled) {
      if (tri.culled) continue;
      // Stage 6: clip against the view volume.
      const corners = tri.vertices.map(
        (i): ClipVertex => ({ clip: vs[i].clip, varyings: vs[i].varyings, origin: { kind: "original", vertex: i } }),
      ) as unknown as readonly [ClipVertex, ClipVertex, ClipVertex];
      const result = clipTriangle(tri.id, object.id, corners);
      clipped.push(result);

      for (const piece of result.triangles) {
        // Stages 7–8: perspective divide and viewport transform.
        const sv = piece.map((v) => viewportTransform(perspectiveDivide(v), width, height)) as unknown as ScreenTriangle["vertices"];
        const screenTri: ScreenTriangle = {
          id: screenTriangles.length,
          sourceTriangleId: tri.id,
          objectId: object.id,
          shading: object.shading,
          vertices: sv,
          doubleArea: doubleArea(sv),
        };
        screenTriangles.push(screenTri);

        // Stage 9: rasterize. Stage 10: early depth test. Stage 11: shade only the fragments
        // that passed, and write their colour.
        for (const frag of rasterizeTriangle(screenTri, width, height, fragments.length)) {
          fragments.push(frag);
          const test = depthTest(fb, frag);
          depthTests.push(test);
          if (!test.passed) {
            shaded.push(null);
            continue;
          }
          const weights = options.perspectiveCorrect ? frag.baryPerspective : frag.bary;
          const inputs = interpolateVaryings([sv[0].varyings, sv[1].varyings, sv[2].varyings], weights);
          const s = fragmentShader(frag.id, object.shading, inputs, scene.light);
          shaded.push(s);
          writeColor(fb, frag, s.color);
        }
      }
    }

    drawCalls.push({
      index: drawCalls.length,
      objectId: object.id,
      triangles: { start: starts[0], end: triangles.length },
      clipped: { start: starts[1], end: clipped.length },
      screenTriangles: { start: starts[2], end: screenTriangles.length },
      fragments: { start: starts[3], end: fragments.length },
      before,
      after: snapshot(fb),
    });
  }

  return { scene, options, view, projection, objects, vertices, triangles, clipped, screenTriangles, fragments, shaded, depthTests, framebuffer: fb, drawCalls };
};

/** One vertex's journey through every space, for "follow one vertex". */
export interface VertexJourney {
  readonly vertex: ShadedVertex;
  /** Whether the point itself lies inside the view volume. */
  readonly visible: boolean;
  /** Only defined in front of the camera (w > 0); outside the volume the values exceed −1..1. */
  readonly ndc: Vec3 | null;
  readonly screen: Vec3 | null;
  /** The triangles that use this vertex, and what happened to them. */
  readonly triangles: readonly { readonly id: number; readonly facing: "front" | "back"; readonly culled: boolean; readonly clipStatus: ClippedTriangle["status"] | null }[];
}

export const followVertex = (trace: Trace, objectId: string, index: number): VertexJourney | null => {
  const vertex = trace.vertices[objectId]?.[index];
  if (!vertex) return null;
  const [x, y, z, w] = vertex.clip;
  const ndc: Vec3 | null = w > 0 ? [x / w, y / w, z / w] : null;
  const { width, height } = trace.scene.frame;
  return {
    vertex,
    visible: insideClipVolume(vertex.clip),
    ndc,
    screen: ndc && toScreen(ndc, width, height),
    triangles: trace.triangles
      .filter((t) => t.objectId === objectId && t.vertices.includes(index))
      .map((t) => ({
        id: t.id,
        facing: t.facing,
        culled: t.culled,
        clipStatus: trace.clipped.find((c) => c.triangleId === t.id)?.status ?? null,
      })),
  };
};

/** Everything that happened at one pixel, for "follow one pixel". */
export interface PixelJourney {
  readonly x: number;
  readonly y: number;
  /** Every fragment that landed here, in draw order, with its depth test and, if it passed, its shading. */
  readonly fragments: readonly { readonly fragment: Fragment; readonly shaded: ShadedFragment | null; readonly depthTest: DepthTestResult }[];
  /** The fragment whose colour is in the final frame, or null for background. */
  readonly winner: Fragment | null;
  readonly color: Color;
  readonly depth: number;
}

export const followPixel = (trace: Trace, x: number, y: number): PixelJourney | null => {
  const fb = trace.framebuffer;
  if (x < 0 || y < 0 || x >= fb.width || y >= fb.height) return null;
  const i = y * fb.width + x;
  // Fragment ids are their index in `fragments`, `shaded` and `depthTests`.
  const here = trace.fragments.filter((f) => f.x === x && f.y === y);
  return {
    x,
    y,
    fragments: here.map((f) => ({ fragment: f, shaded: trace.shaded[f.id], depthTest: trace.depthTests[f.id] })),
    winner: fb.writer[i] >= 0 ? trace.fragments[fb.writer[i]] : null,
    color: fb.color[i],
    depth: fb.depth[i],
  };
};
