import {
  activePhase,
  frustumCorners,
  MODEL_PHASES,
  modelMatrixAt,
  projectionMatrixAt,
  STAGES,
  toPoint4,
  toScreen,
  transform,
  transformPoint,
  viewMatrixAt,
  type Color,
  type Trace,
  type Vec3,
  type Vec4,
} from "../core";
import type { JourneyState } from "../journey";
import { currentDrawCall, drawCallObject, inDrawCall, slice, toRgba } from "./drawCalls";
import { inspectedObject } from "./transforms";
import { REJECTED } from "./world";

/**
 * The picture for every stage: a few flat 2D panels described as plain shapes. The
 * presentation layer only has to draw lines, dots, text and pixel grids, so what each stage
 * shows is decided here, from the trace, and stays testable without a DOM.
 *
 * Stage 0 shows the whole scene. Stages 1 to 11 run once per draw call, so their pictures
 * only show the current draw call's object, plus the framebuffer as earlier draw calls left it.
 */

/** A 2D point in a panel's own units (for example NDC, or pixels). */
export type P2 = readonly [number, number];

export type Shape =
  | {
      readonly kind: "path";
      readonly points: readonly P2[];
      readonly closed?: boolean;
      readonly stroke?: string;
      readonly fill?: string;
      readonly width?: number;
      readonly dashed?: boolean;
    }
  | { readonly kind: "dot"; readonly at: P2; readonly color: string; readonly radius?: number }
  | { readonly kind: "text"; readonly at: P2; readonly text: string; readonly color?: string; readonly size?: number }
  /** An RGBA image (row 0 at the top) stretched over x 0..width, y 0..height. */
  | { readonly kind: "pixels"; readonly width: number; readonly height: number; readonly rgba: readonly number[] };

export interface PicturePanel {
  readonly label: string;
  /** The area the panel shows, in its own units: [minX, minY, maxX, maxY]. */
  readonly bounds: readonly [number, number, number, number];
  /** True when y grows downward (pixel rows), false when it grows upward (maths axes). */
  readonly yDown: boolean;
  readonly shapes: readonly Shape[];
}

export interface StagePictureVM {
  readonly stageId: (typeof STAGES)[number]["id"];
  readonly panels: readonly PicturePanel[];
  /** One line under the picture saying what is on it. */
  readonly caption: string;
  /** Show the GPU render through the same camera beside the picture (the final frame). */
  readonly showGpuPreview: boolean;
}

const css = (c: Color, alpha = 1) => {
  const [r, g, b] = c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255));
  return alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
};
const GRID = "rgba(255, 255, 255, 0.08)";
const FRAME = "#f5b942";
const MUTED = "#8b90a3";
const AXES: readonly [Vec3, string][] = [
  [[1, 0, 0], "#e5533d"],
  [[0, 1, 0], "#3ccf6e"],
  [[0, 0, 1], "#4f8cff"],
];

/** Each object's average vertex colour, used to tell objects apart in wireframes. */
const objectColors = (trace: Trace): Record<string, Color> =>
  Object.fromEntries(
    trace.scene.objects.map((o) => {
      const sum = o.mesh.colors.reduce<Vec3>((s, c) => [s[0] + c[0], s[1] + c[1], s[2] + c[2]], [0, 0, 0]);
      const n = o.mesh.colors.length || 1;
      return [o.id, [sum[0] / n, sum[1] / n, sum[2] / n] as Color];
    }),
  );

/** Each edge of a triangle list once. */
const meshEdges = (indices: readonly number[]): [number, number][] => {
  const seen = new Set<string>();
  const edges: [number, number][] = [];
  for (let t = 0; t < indices.length; t += 3) {
    for (const [a, b] of [[indices[t], indices[t + 1]], [indices[t + 1], indices[t + 2]], [indices[t + 2], indices[t]]]) {
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push([a, b]);
      }
    }
  }
  return edges;
};

/** A fixed three-quarter view for drawing 3D points flat (orthographic, turned 35° and tilted 25°). */
const oblique = (p: Vec3): P2 => {
  const [a, b] = [(-35 * Math.PI) / 180, (25 * Math.PI) / 180];
  const x = p[0] * Math.cos(a) + p[2] * Math.sin(a);
  const z = -p[0] * Math.sin(a) + p[2] * Math.cos(a);
  return [x, p[1] * Math.cos(b) - z * Math.sin(b)];
};

const fit = (points: readonly P2[], pad = 0.15): PicturePanel["bounds"] => {
  if (points.length === 0) return [-1, -1, 1, 1];
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  const p = Math.max(x1 - x0, y1 - y0) * pad;
  return [x0 - p, y0 - p, x1 + p, y1 + p];
};

const line = (a: P2, b: P2, stroke: string, width = 1, dashed = false): Shape => ({ kind: "path", points: [a, b], stroke, width, dashed });

/** Wireframe of the current draw call's object, with positions picked from one space by `pick`. */
const wireframes = (trace: Trace, state: JourneyState, pick: (v: Trace["vertices"][string][number]) => P2): Shape[] => {
  const colors = objectColors(trace);
  return [drawCallObject(trace.scene, state)].flatMap((o) => {
    const pts = trace.vertices[o.id].map(pick);
    const selected = o.id === state.selectedObjectId;
    return meshEdges(o.mesh.indices).map(([a, b]) => line(pts[a], pts[b], css(colors[o.id], selected ? 1 : 0.75), selected ? 2 : 1));
  });
};

/** NDC x, y of a clip-space point, or null when it is behind the camera and cannot be divided. */
const ndcXY = (c: Vec4): P2 | null => (c[3] > 1e-6 ? [c[0] / c[3], c[1] / c[3]] : null);

const ndcBox = (): Shape => ({
  kind: "path",
  points: [[-1, -1], [1, -1], [1, 1], [-1, 1]],
  closed: true,
  stroke: FRAME,
  width: 1.5,
});

/** Darken a colour, for showing earlier draw calls' pixels behind the current one. */
const dim = (c: Color, k = 0.35): Color => [c[0] * k, c[1] * k, c[2] * k];

/** A depth buffer as greys: lighter is nearer, black where nothing was drawn. */
const depthPicture = (fb: Trace["framebuffer"]): Color[] =>
  fb.depth.map((d, i) => {
    if (fb.writer[i] < 0) return [0, 0, 0];
    const v = 1 - d ** 8 * 0.85; // depth bunches up near 1, so spread it out to be visible
    return [v, v, v];
  });

/** Faint lines between pixels, so single pixels can be counted. */
const pixelGrid = (width: number, height: number): Shape[] => [
  ...Array.from({ length: width + 1 }, (_, i) => line([i, 0], [i, height], GRID)),
  ...Array.from({ length: height + 1 }, (_, j) => line([0, j], [width, j], GRID)),
];

const FOLLOW = "#ff8a3d";

/** The followed vertex's marker: an orange dot with a pale ring, drawn on top. */
const marker = (at: P2): Shape[] => [
  { kind: "dot", at, color: "rgba(255, 255, 255, 0.85)", radius: 6.5 },
  { kind: "dot", at, color: FOLLOW, radius: 4.5 },
];

/** The followed vertex's marker at a position picked by the caller, or nothing. */
const followedMarker = (
  trace: Trace,
  state: JourneyState,
  pick: (o: Trace["scene"]["objects"][number], model: Vec3, v: Trace["vertices"][string][number]) => P2 | null,
): Shape[] => {
  const f = state.followed;
  const o = f && trace.scene.objects.find((ob) => ob.id === f.objectId);
  const v = f && trace.vertices[f.objectId]?.[f.index];
  if (!o || !v) return [];
  if (inDrawCall(state) && drawCallObject(trace.scene, state).id !== o.id) return [];
  const at = pick(o, v.model, v);
  return at ? marker(at) : [];
};

const flipZ = (p: Vec3): Vec3 => [p[0], p[1], -p[2]];

/** The 12 edges of a box whose corners are numbered x * 4 + y * 2 + z (each 0 or 1). */
const boxEdges = (): [number, number][] => {
  const edges: [number, number][] = [];
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) edges.push([i, i | bit]);
  return edges;
};

type Builder = (trace: Trace, state: JourneyState) => Omit<StagePictureVM, "stageId" | "showGpuPreview">;

const builders: Record<StagePictureVM["stageId"], Builder> = {
  scene: (trace, state) => {
    const colors = objectColors(trace);
    const { camera } = trace.scene;
    const shapes: Shape[] = AXES.map(([d, c]) => line(oblique([0, 0, 0]), oblique([d[0] * 1.5, d[1] * 1.5, d[2] * 1.5]), c, 1.5));
    for (const o of trace.scene.objects) {
      const pts = trace.vertices[o.id].map((v) => oblique(v.world));
      const selected = o.id === state.selectedObjectId;
      shapes.push(...meshEdges(o.mesh.indices).map(([a, b]) => line(pts[a], pts[b], css(colors[o.id], selected ? 1 : 0.8), selected ? 2 : 1)));
    }
    // The camera and the near end of its view pyramid.
    const f = frustumCorners(camera);
    const apex = oblique(f.apex);
    const near = f.near.map(oblique);
    shapes.push(...near.map((p) => line(apex, p, FRAME, 1, true)), { kind: "path", points: near, closed: true, stroke: FRAME, width: 1.5 });
    shapes.push({ kind: "dot", at: apex, color: FRAME, radius: 5 }, { kind: "text", at: apex, text: "  camera", color: FRAME });
    shapes.push(...followedMarker(trace, state, (_, __, v) => oblique(v.world)));

    const nearby = (p: Vec3) => p.every((c) => Math.abs(c) <= 5.5);
    const pts = Object.values(trace.vertices).flatMap((vs) => vs.filter((v) => nearby(v.world)).map((v) => oblique(v.world)));
    const n = trace.scene.objects.length;
    return {
      panels: [{ label: `The whole scene: ${n} objects and a camera`, bounds: fit([...pts, apex], 0.1), yDown: false, shapes }],
      caption: `The renderer cannot draw a scene in one go. The CPU walks it and issues one draw call per object: ${n} draw calls, each drawn on top of the last.`,
    };
  },

  drawCall: (trace, state) => {
    const colors = objectColors(trace);
    const o = drawCallObject(trace.scene, state);
    const dc = currentDrawCall(trace, state);
    const n = trace.drawCalls.length;
    const pts = o.mesh.positions.map(oblique);
    const axes = AXES.map(([d, c]) => line(oblique([0, 0, 0]), oblique([d[0] * 1.2, d[1] * 1.2, d[2] * 1.2]), c, 1.5));
    const edges = meshEdges(o.mesh.indices).map(([a, b]) => line(pts[a], pts[b], css(colors[o.id]), 1.5));
    const follow = followedMarker(trace, state, (_, p) => oblique(p));
    const mesh: PicturePanel = {
      label: `Vertex buffer: the ${o.name.toLowerCase()} in model space`,
      bounds: fit([...pts, ...axes.flatMap((sh) => (sh.kind === "path" ? sh.points : []))]),
      yDown: false,
      shapes: [...axes, ...edges, ...follow],
    };
    const tris = o.mesh.indices.length / 3;
    const lines: [string, string][] = [
      [`// draw call ${dc.index + 1} of ${n}`, MUTED],
      [`bindMesh(${o.id})`, "#e6e8ef"],
      [`  // ${o.mesh.positions.length} vertices, ${tris} triangles`, MUTED],
      [`uniform M = ${o.id}.model`, FRAME],
      ["uniform V = camera.view", "#e6e8ef"],
      ["uniform P = camera.projection", "#e6e8ef"],
      [`draw(TRIANGLES, ${tris * 3})`, "#3ccf6e"],
      ["", MUTED],
      ["// Only M changes from one", MUTED],
      ["// draw call to the next.", MUTED],
    ];
    const code: PicturePanel = {
      label: "What the CPU sends to the GPU",
      bounds: [0, 0, 18, 20],
      yDown: true,
      shapes: lines.map(([text, color], i): Shape => ({ kind: "text", at: [0.5, 1.5 + i * 1.8], text, color, size: 12 })),
    };
    return {
      panels: [mesh, code],
      caption: `The mesh stays in model space in GPU memory. This draw call hands it to the GPU with its own Model matrix; everything from here until its pixels are written happens to the ${o.name.toLowerCase()} alone.`,
    };
  },

  model: (trace, state) => {
    const t = state.scrub;
    const colors = objectColors(trace);
    const inspected = inspectedObject(trace.scene, state);
    const shapes: Shape[] = AXES.map(([d, c]) => line(oblique([0, 0, 0]), oblique([d[0] * 2, d[1] * 2, d[2] * 2]), c, 1.5));
    {
      // Only this draw call's object is transformed; the other objects are not in this draw call.
      const o = inspected;
      const m = modelMatrixAt(o.transform, t);
      const pts = o.mesh.positions.map((p) => oblique(transformPoint(m, p)));
      shapes.push(...meshEdges(o.mesh.indices).map(([a, b]) => line(pts[a], pts[b], css(colors[o.id]), 2)));
    }
    // Hovering the matrix inspector shows what that part of M does to the inspected object.
    const m = modelMatrixAt(inspected.transform, t);
    const origin = transformPoint(m, [0, 0, 0]);
    if (state.hoveredMatrixGroup === "translation") {
      shapes.push(line(oblique([0, 0, 0]), oblique(origin), FOLLOW, 2.5, true), { kind: "dot", at: oblique(origin), color: FOLLOW, radius: 4 });
    }
    if (state.hoveredMatrixGroup === "linear") {
      AXES.forEach(([, c], i) => shapes.push(line(oblique(origin), oblique(transformPoint(m, [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0])), c, 3)));
    }
    shapes.push({ kind: "dot", at: oblique(trace.scene.camera.position), color: FRAME, radius: 5 }, { kind: "text", at: oblique(trace.scene.camera.position), text: "  camera", color: FRAME });
    shapes.push(...followedMarker(trace, state, (o, p) => oblique(transformPoint(modelMatrixAt(o.transform, t), p))));

    // Frame the object's start and end and the camera, so the view stays still while it plays.
    // The big ground plane may run off the edges.
    const near = (p: Vec3) => p.every((c) => Math.abs(c) <= 5.5);
    const pts = trace.vertices[inspected.id].flatMap((v) => [v.world, v.model]).filter(near).map(oblique);
    const phase = MODEL_PHASES[activePhase(MODEL_PHASES, t)].name;
    const name = `The ${inspected.name.toLowerCase()}`;
    const caption =
      t >= 1
        ? `${name} is scaled, turned and moved to its place in the world.`
        : { Scale: `Scaling: ${name.toLowerCase()} grows or shrinks around its own origin.`, Rotate: `Rotating: ${name.toLowerCase()} turns around its own origin.`, Translate: `Translating: ${name.toLowerCase()} slides from the origin to its place in the world.` }[phase]!;
    return { panels: [{ label: `World space: the ${inspected.name.toLowerCase()} only`, bounds: fit([...pts, oblique(trace.scene.camera.position)], 0.1), yDown: false, shapes }], caption };
  },

  view: (trace, state) => {
    const { camera } = trace.scene;
    const v = viewMatrixAt(camera, state.scrub);
    const toEye = (p: Vec3) => transformPoint(v, p);
    const f = frustumCorners(camera);
    const frustum = (pick: (p: Vec3) => P2): Shape[] => {
      const [apex, near, far] = [pick(toEye(f.apex)), f.near.map((p) => pick(toEye(p))), f.far.map((p) => pick(toEye(p)))];
      return [
        ...far.map((p) => line(apex, p, FRAME, 1, true)),
        { kind: "path", points: near, closed: true, stroke: FRAME, width: 2 },
        { kind: "dot", at: apex, color: FRAME, radius: 5 },
      ];
    };
    const origin = (pick: (p: Vec3) => P2): Shape[] => [
      line(pick([-0.6, 0, 0]), pick([0.6, 0, 0]), MUTED),
      line(pick([0, -0.6, 0]), pick([0, 0.6, 0]), MUTED),
      line(pick([0, 0, -0.6]), pick([0, 0, 0.6]), MUTED),
    ];
    const panel = (label: string, bounds: PicturePanel["bounds"], pick: (p: Vec3) => P2): PicturePanel => ({
      label,
      bounds,
      yDown: false,
      shapes: [
        ...origin(pick),
        ...wireframes(trace, state, (vx) => pick(toEye(vx.world))),
        ...frustum(pick),
        ...followedMarker(trace, state, (_, __, vx) => pick(toEye(vx.world))),
      ],
    });
    const t = state.scrub;
    const caption =
      t >= 1
        ? "The camera is now at the origin looking straight down −z; the dashed wedge is what it can see."
        : t < 0.5
          ? "Moving: everything slides by minus the camera's position, so the camera ends up at the origin."
          : "Turning: everything rotates around the origin until the camera looks straight down −z.";
    return {
      panels: [
        panel("From above (x across, −z up)", [-8, -7, 8, 13], (p) => [p[0], -p[2]]),
        panel("From the side (−z across, y up)", [-7, -6, 13, 7], (p) => [-p[2], p[1]]),
      ],
      caption,
    };
  },

  projection: (trace, state) => {
    const { camera } = trace.scene;
    const t = state.scrub;
    const q = projectionMatrixAt(camera, t);
    // Where a camera-space point is drawn: through the blended matrix, then divided by w.
    // Depth points away from the viewer in both spaces, so the picture never turns inside out.
    const draw = (eye: Vec3): P2 | null => {
      const c = transform(q, toPoint4(eye));
      return c[3] > 0.05 ? oblique([c[0] / c[3], c[1] / c[3], -c[2] / c[3]]) : null;
    };
    const seg = (a: P2 | null, b: P2 | null, stroke: string, width = 1, dashed = false): Shape[] => (a && b ? [line(a, b, stroke, width, dashed)] : []);

    const colors = objectColors(trace);
    const shapes: Shape[] = [];
    // The target: the −1..1 box everything visible ends up in.
    const box: Vec3[] = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z] as Vec3)));
    for (const [a, b] of boxEdges()) shapes.push(line(oblique(flipZ(box[a])), oblique(flipZ(box[b])), "rgba(245, 185, 66, 0.35)", 1, true));
    // The frustum in camera space, squashed by the same matrix.
    const h = (d: number) => Math.tan((camera.fovYDeg * Math.PI) / 360) * d;
    const corners: Vec3[] = [camera.near, camera.far].flatMap((d) => [-1, 1].flatMap((sx) => [-1, 1].map((sy) => [sx * h(d) * camera.aspect, sy * h(d), -d] as Vec3)));
    // boxEdges() uses index = x * 4 + y * 2 + z; match it with depth as the last axis.
    const frustumPt = (i: number) => corners[(i & 1) * 4 + ((i >> 2) & 1) * 2 + ((i >> 1) & 1)];
    for (const [a, b] of boxEdges()) shapes.push(...seg(draw(frustumPt(a)), draw(frustumPt(b)), FRAME, 1.5));
    const o = drawCallObject(trace.scene, state);
    {
      const pts = trace.vertices[o.id].map((v) => draw(v.eye));
      for (const [a, b] of meshEdges(o.mesh.indices)) shapes.push(...seg(pts[a], pts[b], css(colors[o.id]), 1.5));
    }
    const fv = state.followed?.objectId === o.id ? trace.vertices[o.id][state.followed.index] : undefined;
    const fp = fv ? draw(fv.eye) : null;
    if (fp) shapes.push(...marker(fp));

    // Frame the objects (not the far end of the frustum) at the start, and the box at the end.
    const start = [trace.vertices[o.id]].flatMap((vs) => vs.filter((v) => v.eye[2] < -0.2 && v.eye[2] > -9 && Math.abs(v.eye[0]) < 6).map((v) => oblique([v.eye[0], v.eye[1], v.eye[2]])));
    const [b0, b1] = [fit([...start, oblique([0, 0, 0])], 0.1), fit(box.map((p) => oblique(p)), 0.25)];
    const k = t * t * (3 - 2 * t);
    const bounds = b0.map((v, i) => v + (b1[i] - v) * k) as unknown as PicturePanel["bounds"];

    const span = 14;
    const xw: PicturePanel = {
      label: "x against w (inside: −w ≤ x ≤ w)",
      bounds: [-span, -3, span, span],
      yDown: false,
      shapes: [
        line([0, 0], [-span, span], FRAME, 1, true),
        line([0, 0], [span, span], FRAME, 1, true),
        line([-span, 1], [span, 1], "rgba(255, 255, 255, 0.15)"),
        { kind: "text", at: [span * 0.55, 1.6], text: "w = 1", color: MUTED },
        ...wireframes(trace, state, (v) => {
          const c = transform(q, toPoint4(v.eye));
          return [c[0], c[3]];
        }),
        ...(fv ? marker(((c) => [c[0], c[3]] as P2)(transform(q, toPoint4(fv.eye)))) : []),
      ],
    };
    return {
      panels: [{ label: "Frustum squashing into a box (shown after ÷ w)", bounds, yDown: false, shapes }, xw],
      caption:
        t >= 1
          ? "Clip space: w now holds the distance ahead, and dividing by it squashes the frustum into the −1..1 box."
          : "The matrix blends into P: w grows from 1 to the distance ahead, and the frustum squashes into a box.",
    };
  },
  vertexShader: (trace, state) => {
    const o = drawCallObject(trace.scene, state);
    const dots: Shape[] = [trace.vertices[o.id]].flatMap((vs) =>
      vs.flatMap((v) => {
        const p = ndcXY(v.clip);
        return p ? [{ kind: "dot", at: p, color: css(v.varyings.color), radius: 3 } as Shape] : [];
      }),
    );
    const count = trace.vertices[o.id].length;
    return {
      panels: [
        {
          label: `Where each of the ${o.name.toLowerCase()}'s vertices lands`,
          bounds: [-1.6, -1.6, 1.6, 1.6],
          yDown: false,
          shapes: [
            ndcBox(),
            ...dots,
            ...followedMarker(trace, state, (_, __, v) => ndcXY(v.clip)),
            { kind: "text", at: [-1.55, 1.5], text: "gl_Position = P · V · M · position;", color: FRAME, size: 13 },
            { kind: "text", at: [-1.55, 1.36], text: `run ${count} times, once per vertex, all in parallel`, color: MUTED },
          ],
        },
      ],
      caption: `Stages 2 to 4 are really this one line of the vertex shader. The GPU never stores the world-space or camera-space positions: it goes straight from model space to clip space. Dots use each vertex's colour.`,
    };
  },

  assembly: (trace, state) => {
    const colors = objectColors(trace);
    const shapes: Shape[] = [ndcBox()];
    const triangles = slice(trace.triangles, currentDrawCall(trace, state).triangles);
    for (const t of triangles) {
      const pts = t.vertices.map((i) => ndcXY(trace.vertices[t.objectId][i].clip));
      if (pts.some((p) => p === null)) continue;
      shapes.push({
        kind: "path",
        points: pts as P2[],
        closed: true,
        stroke: t.culled ? "rgba(139, 144, 163, 0.35)" : css(colors[t.objectId]),
        fill: t.culled ? undefined : css(colors[t.objectId], 0.12),
        dashed: t.culled,
      });
    }
    const culled = triangles.filter((t) => t.culled).length;
    return {
      panels: [{ label: "Triangles (grey dashed = facing away, culled)", bounds: [-1.6, -1.4, 1.6, 1.4], yDown: false, shapes }],
      caption: `${triangles.length} triangles built from the ${drawCallObject(trace.scene, state).name.toLowerCase()}'s index buffer; ${culled} face away from the camera and are dropped.`,
    };
  },

  clipping: (trace, state) => {
    const colors = objectColors(trace);
    const shapes: Shape[] = [ndcBox()];
    const dots: Shape[] = [];
    const clipped = slice(trace.clipped, currentDrawCall(trace, state).clipped);
    for (const c of clipped) {
      const tri = trace.triangles[c.triangleId];
      const original = tri.vertices.map((i) => ndcXY(trace.vertices[c.objectId][i].clip));
      if (c.status === "outside") {
        if (original.every((p) => p)) shapes.push({ kind: "path", points: original as P2[], closed: true, stroke: "rgba(229, 83, 61, 0.6)", dashed: true });
        continue;
      }
      if (c.status === "clipped" && original.every((p) => p))
        shapes.push({ kind: "path", points: original as P2[], closed: true, stroke: "rgba(229, 83, 61, 0.5)", dashed: true });
      const poly = c.polygon.map((v) => ndcXY(v.clip)).filter((p): p is P2 => p !== null);
      shapes.push({
        kind: "path",
        points: poly,
        closed: true,
        stroke: c.status === "clipped" ? FRAME : css(colors[c.objectId], 0.8),
        fill: css(colors[c.objectId], c.status === "clipped" ? 0.35 : 0.12),
        width: c.status === "clipped" ? 1.5 : 1,
      });
      c.polygon.forEach((v, i) => {
        if (v.origin.kind === "intersection") dots.push({ kind: "dot", at: poly[i], color: FRAME, radius: 3 });
      });
    }
    const n = (s: string) => clipped.filter((c) => c.status === s).length;
    return {
      panels: [{ label: "Clipped against the view volume (yellow dots = new vertices)", bounds: [-2.2, -2, 2.2, 2], yDown: false, shapes: [...shapes, ...dots] }],
      caption: `${n("inside")} triangles fully inside, ${n("clipped")} cut at the edges (outlined yellow), ${n("outside")} thrown away (red dashed).`,
    };
  },

  divide: (trace, state) => {
    const colors = objectColors(trace);
    const tris = (pick: (v: Vec3) => P2): Shape[] =>
      slice(trace.screenTriangles, currentDrawCall(trace, state).screenTriangles).map((t) => ({
        kind: "path",
        points: t.vertices.map((v) => pick(v.ndc)),
        closed: true,
        stroke: css(colors[t.objectId], 0.9),
        fill: css(colors[t.objectId], 0.1),
      }));
    return {
      panels: [
        { label: "NDC from the front (x, y)", bounds: [-1.2, -1.2, 1.2, 1.2], yDown: false, shapes: [ndcBox(), ...tris((p) => [p[0], p[1]])] },
        { label: "NDC from above (x, z: −1 near, 1 far)", bounds: [-1.2, -1.2, 1.2, 1.2], yDown: false, shapes: [ndcBox(), ...tris((p) => [p[0], p[2]])] },
      ],
      caption: "x, y and z divided by w: everything visible now fits in the −1..1 cube, and far things have shrunk.",
    };
  },

  viewport: (trace, state) => {
    const { width, height } = trace.scene.frame;
    const colors = objectColors(trace);
    return {
      panels: [
        {
          label: `Screen: ${width}×${height} pixels, row 0 at the top`,
          bounds: [-1, -1, width + 1, height + 1],
          yDown: true,
          shapes: [
            ...pixelGrid(width, height),
            { kind: "path", points: [[0, 0], [width, 0], [width, height], [0, height]], closed: true, stroke: FRAME, width: 1.5 },
            ...slice(trace.screenTriangles, currentDrawCall(trace, state).screenTriangles).map(
              (t): Shape => ({ kind: "path", points: t.vertices.map((v) => [v.screen[0], v.screen[1]] as P2), closed: true, stroke: css(colors[t.objectId]) }),
            ),
            ...followedMarker(trace, state, (_, __, v) => {
              const c = v.clip;
              if (c[3] <= 1e-6) return null;
              const p = toScreen([c[0] / c[3], c[1] / c[3], c[2] / c[3]], width, height);
              return [p[0], p[1]];
            }),
          ],
        },
      ],
      caption: "The −1..1 square stretched over the pixel grid. Each vertex now has a pixel position and a depth.",
    };
  },

  rasterize: (trace, state) => {
    const { width, height } = trace.scene.frame;
    const colors = objectColors(trace);
    const dc = currentDrawCall(trace, state);
    const fragments = slice(trace.fragments, dc.fragments);
    // Earlier draw calls' pixels, dimmed, under this draw call's fragments.
    const cover: Color[] = dc.before.color.map((c) => dim(c));
    for (const f of fragments) cover[f.y * width + f.x] = colors[f.objectId].map((v) => v * 0.8) as unknown as Color;
    return {
      panels: [
        {
          label: "Pixels whose centre a triangle covers (earlier draw calls dimmed)",
          bounds: [-1, -1, width + 1, height + 1],
          yDown: true,
          shapes: [
            { kind: "pixels", width, height, rgba: toRgba(cover) },
            ...pixelGrid(width, height),
            ...slice(trace.screenTriangles, dc.screenTriangles).map(
              (t): Shape => ({ kind: "path", points: t.vertices.map((v) => [v.screen[0], v.screen[1]] as P2), closed: true, stroke: "rgba(255, 255, 255, 0.45)" }),
            ),
          ],
        },
      ],
      caption: `${fragments.length} fragments for the ${drawCallObject(trace.scene, state).name.toLowerCase()}: one for every pixel centre inside one of its triangles.`,
    };
  },

  depthTest: (trace, state) => {
    const { width, height } = trace.scene.frame;
    const colors = objectColors(trace);
    const dc = currentDrawCall(trace, state);
    const name = drawCallObject(trace.scene, state).name.toLowerCase();
    const tests = slice(trace.depthTests, dc.fragments);
    // Kept fragments in the object's colour, rejected ones in red, over the dimmed frame so far.
    const pic: Color[] = dc.before.color.map((c) => dim(c));
    const passedAt = new Set<number>();
    for (const t of tests) {
      const f = trace.fragments[t.fragmentId];
      const i = f.y * width + f.x;
      if (t.passed) passedAt.add(i);
      pic[i] = passedAt.has(i) ? (colors[f.objectId].map((v) => v * 0.8) as unknown as Color) : REJECTED;
    }
    const passed = tests.filter((d) => d.passed).length;
    const hidden = tests.length - passed;
    return {
      panels: [
        { label: `Depth test for the ${name}: kept, rejected (red)`, bounds: [0, 0, width, height], yDown: true, shapes: [{ kind: "pixels", width, height, rgba: toRgba(pic) }] },
        { label: "Depth buffer after (lighter = nearer)", bounds: [0, 0, width, height], yDown: true, shapes: [{ kind: "pixels", width, height, rgba: toRgba(depthPicture(dc.after)) }] },
      ],
      caption: `${tests.length} fragments tested before shading. ${passed} were nearer than what the depth buffer held and go on to the fragment shader; ${hidden} were behind something already there and were thrown away without being shaded.`,
    };
  },

  fragment: (trace, state) => {
    const { width, height } = trace.scene.frame;
    const dc = currentDrawCall(trace, state);
    const name = drawCallObject(trace.scene, state).name.toLowerCase();
    const shaded = slice(trace.shaded, dc.fragments).filter((s) => s !== null);
    // The fragment shader's colours, on top of the dimmed frame so far.
    const shadedPic: Color[] = dc.before.color.map((c) => dim(c));
    for (const s of shaded) {
      const f = trace.fragments[s.fragmentId];
      shadedPic[f.y * width + f.x] = s.color;
    }
    const rejected = dc.fragments.end - dc.fragments.start - shaded.length;
    const n = trace.drawCalls.length;
    return {
      panels: [
        { label: `Shaded: only the ${name}'s survivors`, bounds: [0, 0, width, height], yDown: true, shapes: [{ kind: "pixels", width, height, rgba: toRgba(shadedPic) }] },
        { label: `Framebuffer after draw call ${dc.index + 1} of ${n}`, bounds: [0, 0, width, height], yDown: true, shapes: [{ kind: "pixels", width, height, rgba: toRgba(dc.after.color) }] },
      ],
      caption: `${shaded.length} fragments shaded and written to the framebuffer. The ${rejected} rejected by the early depth test were never shaded.`,
    };
  },

  final: (trace) => {
    const { width, height } = trace.scene.frame;
    return {
      panels: [{ label: `Our CPU frame, ${width}×${height}`, bounds: [0, 0, width, height], yDown: true, shapes: [{ kind: "pixels", width, height, rgba: toRgba(trace.framebuffer.color) }] }],
      caption: "The finished frame. Beside it, the GPU's render of the same scene through the same matrices.",
    };
  },
};

/** What the stage view should draw for the current stage. */
export const stagePictureViewModel = (trace: Trace, state: JourneyState): StagePictureVM => {
  const stageId = STAGES[state.stageIndex].id;
  return { stageId, showGpuPreview: stageId === "final", ...builders[stageId](trace, state) };
};
