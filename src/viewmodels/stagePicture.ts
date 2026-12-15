import {
  frustumCorners,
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
import { activeModelObject, inspectedObject, objectStep, objectStepLabel } from "./transforms";

/**
 * Milestone 3's "basic picture" for every stage: a few flat 2D panels described as plain
 * shapes. The presentation layer only has to draw lines, dots, text and pixel grids, so
 * what each stage shows is decided here, from the trace, and stays testable without a DOM.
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

/** Wireframes of every object, with positions picked from one space by `pick`. */
const wireframes = (trace: Trace, state: JourneyState, pick: (v: Trace["vertices"][string][number]) => P2): Shape[] => {
  const colors = objectColors(trace);
  return trace.scene.objects.flatMap((o) => {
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

const toRgba = (colors: readonly Color[]) =>
  colors.flatMap((c) => [...c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)), 255]);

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
    const panels = trace.scene.objects.map((o): PicturePanel => {
      const pts = o.mesh.positions.map(oblique);
      const axes = AXES.map(([d, c]) => line(oblique([0, 0, 0]), oblique([d[0] * 1.2, d[1] * 1.2, d[2] * 1.2]), c, 1.5));
      const selected = o.id === state.selectedObjectId;
      const edges = meshEdges(o.mesh.indices).map(([a, b]) => line(pts[a], pts[b], css(colors[o.id]), selected ? 2 : 1));
      const follow = state.followed?.objectId === o.id ? followedMarker(trace, state, (_, p) => oblique(p)) : [];
      return { label: o.name, bounds: fit([...pts, ...axes.flatMap((s) => (s.kind === "path" ? s.points : []))]), yDown: false, shapes: [...axes, ...edges, ...follow] };
    });
    return { panels, caption: "Each object on its own, centred on its own origin (red x, green y, blue z)." };
  },

  model: (trace, state) => {
    const { scene } = trace;
    const colors = objectColors(trace);
    const inspected = inspectedObject(scene, state);
    const active = activeModelObject(scene, state);
    const shapes: Shape[] = AXES.map(([d, c]) => line(oblique([0, 0, 0]), oblique([d[0] * 2, d[1] * 2, d[2] * 2]), c, 1.5));
    // Objects are drawn one after another: waiting ones are not there yet, the current one fades in and moves.
    for (const o of scene.objects) {
      const step = objectStep(scene, state, o);
      if (step.opacity <= 0) continue;
      const m = modelMatrixAt(o.transform, step.progress);
      const pts = o.mesh.positions.map((p) => oblique(transformPoint(m, p)));
      const strong = o === active || (!active && o.id === state.selectedObjectId);
      const alpha = step.opacity * (strong ? 1 : 0.6);
      shapes.push(...meshEdges(o.mesh.indices).map(([a, b]) => line(pts[a], pts[b], css(colors[o.id], alpha), strong ? 2 : 1)));
    }
    // Hovering the matrix inspector shows what that part of M does to the inspected object.
    const m = modelMatrixAt(inspected.transform, objectStep(scene, state, inspected).progress);
    const origin = transformPoint(m, [0, 0, 0]);
    if (state.hoveredMatrixGroup === "translation") {
      shapes.push(line(oblique([0, 0, 0]), oblique(origin), FOLLOW, 2.5, true), { kind: "dot", at: oblique(origin), color: FOLLOW, radius: 4 });
    }
    if (state.hoveredMatrixGroup === "linear") {
      AXES.forEach(([, c], i) => shapes.push(line(oblique(origin), oblique(transformPoint(m, [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0])), c, 3)));
    }
    shapes.push({ kind: "dot", at: oblique(scene.camera.position), color: FRAME, radius: 5 }, { kind: "text", at: oblique(scene.camera.position), text: "  camera", color: FRAME });
    shapes.push(
      ...followedMarker(trace, state, (o, p) => {
        const step = objectStep(scene, state, o);
        return step.opacity > 0 ? oblique(transformPoint(modelMatrixAt(o.transform, step.progress), p)) : null;
      }),
    );

    // Frame the finished scene and the camera; the big ground plane may run off the edges.
    const near = (p: Vec3) => p.every((c) => Math.abs(c) <= 5.5);
    const pts = Object.values(trace.vertices).flatMap((vs) => vs.filter((v) => near(v.world)).map((v) => oblique(v.world)));
    const bounds = fit([...pts, oblique(scene.camera.position)], 0.1);

    // The draw loop, top left: which objects are done, which is being placed, which are waiting.
    const [x0, , x1, y1] = bounds;
    const lineH = (bounds[3] - bounds[1]) * 0.05;
    const at = (row: number): P2 => [x0 + (x1 - x0) * 0.02, y1 - lineH * (row + 1)];
    shapes.push({ kind: "text", at: at(0), text: "for each object:", color: MUTED });
    scene.objects.forEach((o, i) => {
      const step = objectStep(scene, state, o);
      const [mark, color] = step.state === "done" ? ["✓", "#3ccf6e"] : step.state === "waiting" ? ["○", MUTED] : ["▶", FRAME];
      const label = step.state === "done" || step.state === "waiting" ? o.name : `${o.name} · ${objectStepLabel(step)}`;
      shapes.push({ kind: "text", at: at(i + 1), text: `  ${mark} ${label}`, color });
    });

    let caption = "Every object scaled, turned and moved into one shared world, one draw call at a time.";
    if (active) {
      const step = objectStep(scene, state, active);
      const name = active.name.toLowerCase();
      caption =
        step.state === "fading"
          ? `Next draw call: the ${name} appears at its own origin, in model space.`
          : {
              scale: `Scaling: the ${name} grows or shrinks around its own origin.`,
              rotate: `Rotating: the ${name} turns around its own origin.`,
              translate: `Translating: the ${name} slides from the origin to its place in the world.`,
            }[objectStepLabel(step)] ?? caption;
    }
    return { panels: [{ label: "World space", bounds, yDown: false, shapes }], caption };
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
    for (const o of trace.scene.objects) {
      const pts = trace.vertices[o.id].map((v) => draw(v.eye));
      const strong = o.id === state.selectedObjectId;
      for (const [a, b] of meshEdges(o.mesh.indices)) shapes.push(...seg(pts[a], pts[b], css(colors[o.id], strong ? 1 : 0.75), strong ? 2 : 1));
    }
    const fv = state.followed && trace.vertices[state.followed.objectId]?.[state.followed.index];
    const fp = fv ? draw(fv.eye) : null;
    if (fp) shapes.push(...marker(fp));

    // Frame the objects (not the far end of the frustum) at the start, and the box at the end.
    const start = Object.values(trace.vertices).flatMap((vs) => vs.filter((v) => v.eye[2] < -0.2 && v.eye[2] > -9 && Math.abs(v.eye[0]) < 6).map((v) => oblique([v.eye[0], v.eye[1], v.eye[2]])));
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
    const dots: Shape[] = Object.values(trace.vertices).flatMap((vs) =>
      vs.flatMap((v) => {
        const p = ndcXY(v.clip);
        return p ? [{ kind: "dot", at: p, color: css(v.varyings.color), radius: 3 } as Shape] : [];
      }),
    );
    const count = Object.values(trace.vertices).reduce((s, v) => s + v.length, 0);
    return {
      panels: [
        {
          label: "Where every vertex lands",
          bounds: [-1.6, -1.6, 1.6, 1.6],
          yDown: false,
          shapes: [
            ndcBox(),
            ...dots,
            ...followedMarker(trace, state, (_, __, v) => ndcXY(v.clip)),
            { kind: "text", at: [-1.55, 1.5], text: "gl_Position = P · V · M · position;", color: FRAME, size: 13 },
            { kind: "text", at: [-1.55, 1.36], text: `run ${count} times, once per vertex`, color: MUTED },
          ],
        },
      ],
      caption: "Stages 1 to 3 are one small program, the vertex shader, run once for every vertex. Dots use each vertex's colour.",
    };
  },

  assembly: (trace) => {
    const colors = objectColors(trace);
    const shapes: Shape[] = [ndcBox()];
    for (const t of trace.triangles) {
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
    const culled = trace.triangles.filter((t) => t.culled).length;
    return {
      panels: [{ label: "Triangles (grey dashed = facing away, culled)", bounds: [-1.6, -1.4, 1.6, 1.4], yDown: false, shapes }],
      caption: `${trace.triangles.length} triangles built from the index buffer; ${culled} face away from the camera and are dropped.`,
    };
  },

  clipping: (trace) => {
    const colors = objectColors(trace);
    const shapes: Shape[] = [ndcBox()];
    const dots: Shape[] = [];
    for (const c of trace.clipped) {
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
    const n = (s: string) => trace.clipped.filter((c) => c.status === s).length;
    return {
      panels: [{ label: "Clipped against the view volume (yellow dots = new vertices)", bounds: [-2.2, -2, 2.2, 2], yDown: false, shapes: [...shapes, ...dots] }],
      caption: `${n("inside")} triangles fully inside, ${n("clipped")} cut at the edges (outlined yellow), ${n("outside")} thrown away (red dashed).`,
    };
  },

  divide: (trace) => {
    const colors = objectColors(trace);
    const tris = (pick: (v: Vec3) => P2): Shape[] =>
      trace.screenTriangles.map((t) => ({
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
            ...trace.screenTriangles.map(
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

  rasterize: (trace) => {
    const { width, height } = trace.scene.frame;
    const colors = objectColors(trace);
    const cover: Color[] = Array.from({ length: width * height }, () => trace.scene.background);
    for (const f of trace.fragments) cover[f.y * width + f.x] = colors[f.objectId].map((v) => v * 0.7) as unknown as Color;
    return {
      panels: [
        {
          label: "Pixels whose centre a triangle covers",
          bounds: [-1, -1, width + 1, height + 1],
          yDown: true,
          shapes: [
            { kind: "pixels", width, height, rgba: toRgba(cover) },
            ...pixelGrid(width, height),
            ...trace.screenTriangles.map(
              (t): Shape => ({ kind: "path", points: t.vertices.map((v) => [v.screen[0], v.screen[1]] as P2), closed: true, stroke: "rgba(255, 255, 255, 0.35)" }),
            ),
          ],
        },
      ],
      caption: `${trace.fragments.length} fragments: one for every pixel centre inside a triangle, tinted by object.`,
    };
  },

  fragment: (trace) => {
    const { width, height } = trace.scene.frame;
    const lastDrawn: Color[] = Array.from({ length: width * height }, () => trace.scene.background);
    for (const f of trace.fragments) lastDrawn[f.y * width + f.x] = trace.shaded[f.id].color;
    const depth: Color[] = trace.framebuffer.depth.map((d, i) => {
      if (trace.framebuffer.writer[i] < 0) return [0, 0, 0];
      const v = 1 - d ** 8 * 0.85; // depth bunches up near 1, so spread it out to be visible
      return [v, v, v];
    });
    const hidden = trace.depthTests.filter((d) => !d.passed).length;
    return {
      panels: [
        { label: "Shaded, no depth test (last drawn wins)", bounds: [0, 0, width, height], yDown: true, shapes: [{ kind: "pixels", width, height, rgba: toRgba(lastDrawn) }] },
        { label: "Depth buffer (lighter = nearer)", bounds: [0, 0, width, height], yDown: true, shapes: [{ kind: "pixels", width, height, rgba: toRgba(depth) }] },
      ],
      caption: `Every fragment gets a colour from the fragment shader; the depth test hides ${hidden} that are behind something already drawn.`,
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
