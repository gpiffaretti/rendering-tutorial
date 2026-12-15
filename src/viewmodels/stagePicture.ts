import { STAGES, type Color, type Trace, type Vec3, type Vec4 } from "../core";
import type { JourneyState } from "../journey";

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

type Builder = (trace: Trace, state: JourneyState) => Omit<StagePictureVM, "stageId" | "showGpuPreview">;

const builders: Record<StagePictureVM["stageId"], Builder> = {
  scene: (trace, state) => {
    const colors = objectColors(trace);
    const panels = trace.scene.objects.map((o): PicturePanel => {
      const pts = o.mesh.positions.map(oblique);
      const axes = AXES.map(([d, c]) => line(oblique([0, 0, 0]), oblique([d[0] * 1.2, d[1] * 1.2, d[2] * 1.2]), c, 1.5));
      const selected = o.id === state.selectedObjectId;
      const edges = meshEdges(o.mesh.indices).map(([a, b]) => line(pts[a], pts[b], css(colors[o.id]), selected ? 2 : 1));
      return { label: o.name, bounds: fit([...pts, ...axes.flatMap((s) => (s.kind === "path" ? s.points : []))]), yDown: false, shapes: [...axes, ...edges] };
    });
    return { panels, caption: "Each object on its own, centred on its own origin (red x, green y, blue z)." };
  },

  model: (trace, state) => {
    const shapes = [
      ...AXES.map(([d, c]) => line(oblique([0, 0, 0]), oblique([d[0] * 2, d[1] * 2, d[2] * 2]), c, 1.5)),
      ...wireframes(trace, state, (v) => oblique(v.world)),
      { kind: "dot", at: oblique(trace.scene.camera.position), color: FRAME, radius: 5 } as Shape,
      { kind: "text", at: oblique(trace.scene.camera.position), text: "  camera", color: FRAME } as Shape,
    ];
    // Frame the objects and the camera; the big ground plane may run off the edges.
    const near = (p: Vec3) => p.every((c) => Math.abs(c) <= 5.5);
    const pts = Object.values(trace.vertices).flatMap((vs) => vs.filter((v) => near(v.world)).map((v) => oblique(v.world)));
    return {
      panels: [{ label: "World space", bounds: fit([...pts, oblique(trace.scene.camera.position)], 0.1), yDown: false, shapes }],
      caption: "Every object moved, turned and scaled into one shared world.",
    };
  },

  view: (trace, state) => {
    const { near, far, fovYDeg, aspect } = trace.scene.camera;
    const tanY = Math.tan((fovYDeg * Math.PI) / 360);
    const depth = Math.min(far, 12);
    const wedge = (half: number): Shape[] => [
      line([0, 0], [-half * depth, depth], FRAME, 1, true),
      line([0, 0], [half * depth, depth], FRAME, 1, true),
      line([-half * near, near], [half * near, near], FRAME, 2),
    ];
    const cam: Shape = { kind: "dot", at: [0, 0], color: FRAME, radius: 5 };
    return {
      panels: [
        {
          label: "From above (x across, distance ahead up)",
          bounds: [-7, -4, 7, depth],
          yDown: false,
          shapes: [...wedge(tanY * aspect), ...wireframes(trace, state, (v) => [v.eye[0], -v.eye[2]]), cam],
        },
        {
          label: "From the side (distance ahead across, y up)",
          bounds: [-4, -5, depth, 5],
          yDown: false,
          shapes: [
            ...wedge(tanY).map((s) => (s.kind === "path" ? { ...s, points: s.points.map(([x, y]) => [y, x] as P2) } : s)),
            ...wireframes(trace, state, (v) => [-v.eye[2], v.eye[1]]),
            cam,
          ],
        },
      ],
      caption: "The camera is now at the origin looking straight ahead; the dashed wedge is what it can see.",
    };
  },

  projection: (trace, state) => {
    const span = 14;
    const limits = (label: string, pick: (c: Vec4) => P2): PicturePanel => ({
      label,
      bounds: [-span, -3, span, span],
      yDown: false,
      shapes: [
        line([0, 0], [-span, span], FRAME, 1, true),
        line([0, 0], [span, span], FRAME, 1, true),
        ...wireframes(trace, state, (v) => pick(v.clip)),
      ],
    });
    return {
      panels: [limits("x against w (inside: −w ≤ x ≤ w)", (c) => [c[0], c[3]]), limits("z against w (inside: −w ≤ z ≤ w)", (c) => [c[2], c[3]])],
      caption: "Clip space: w now holds the distance ahead, and a point is visible when x, y and z all lie between −w and w.",
    };
  },

  vertexShader: (trace) => {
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

  viewport: (trace) => {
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
