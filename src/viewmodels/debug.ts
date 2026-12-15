import { followVertex, STAGES, type Trace, type Vec3, type Vec4 } from "../core";
import type { JourneyState } from "../journey";

const n = (v: number) => (Math.abs(v) < 5e-4 ? "0.000" : v.toFixed(3));
const vec = (v: Vec3 | Vec4 | readonly number[]) => `(${v.map(n).join(", ")})`;

export interface DebugDumpVM {
  /** One line of counts per stage, so the whole pipeline run can be checked at a glance. */
  readonly stages: readonly { readonly title: string; readonly detail: string }[];
  /** The selected object's first vertex followed through every space, if an object is selected. */
  readonly vertex: { readonly label: string; readonly rows: readonly (readonly [string, string])[] } | null;
  /** The CPU pipeline's finished frame as 8-bit RGBA, row 0 at the top. */
  readonly frame: { readonly width: number; readonly height: number; readonly rgba: readonly number[] };
}

/** A plain readout of the teaching pipeline's trace; milestone 3 replaces it with real stage pictures. */
export const debugDumpViewModel = (trace: Trace, state: JourneyState): DebugDumpVM => {
  const vertexCount = Object.values(trace.vertices).reduce((s, v) => s + v.length, 0);
  const culled = trace.triangles.filter((t) => t.culled).length;
  const status = (s: string) => trace.clipped.filter((c) => c.status === s).length;
  const newVerts = trace.clipped.reduce((s, c) => s + c.polygon.filter((v) => v.origin.kind === "intersection").length, 0);
  const passed = trace.depthTests.filter((d) => d.passed).length;
  const written = trace.framebuffer.writer.filter((w) => w >= 0).length;
  const counts: Record<string, string> = {
    scene: `${trace.scene.objects.length} objects, ${vertexCount} vertices`,
    model: `${vertexCount} vertices moved to world space`,
    view: `${vertexCount} vertices moved to camera space`,
    projection: `${vertexCount} vertices in clip space`,
    vertexShader: `${vertexCount} vertex shader runs`,
    assembly: `${trace.triangles.length} triangles, ${culled} back faces culled`,
    clipping: `${status("inside")} inside, ${status("clipped")} clipped (${newVerts} new vertices), ${status("outside")} outside`,
    divide: `${trace.screenTriangles.length} triangles divided by w`,
    viewport: `${trace.screenTriangles.length} triangles on a ${trace.scene.frame.width}×${trace.scene.frame.height} grid`,
    rasterize: `${trace.fragments.length} fragments`,
    depthTest: `${passed} passed the early depth test, ${trace.depthTests.length - passed} rejected before shading`,
    fragment: `${passed} shaded and written`,
    final: `${written} of ${trace.framebuffer.color.length} pixels covered`,
  };

  const journey = state.selectedObjectId ? followVertex(trace, state.selectedObjectId, 0) : null;
  const vertex = journey && {
    label: `${state.selectedObjectId} vertex 0`,
    rows: [
      ["model", vec(journey.vertex.model)],
      ["world", vec(journey.vertex.world)],
      ["eye", vec(journey.vertex.eye)],
      ["clip", vec(journey.vertex.clip)],
      ["ndc", journey.ndc ? vec(journey.ndc) : "behind the camera"],
      ["screen", journey.screen ? `pixel (${Math.floor(journey.screen[0])}, ${Math.floor(journey.screen[1])}), depth ${n(journey.screen[2])}` : "—"],
      ["visible", journey.visible ? "yes" : "no (outside the view volume)"],
    ] as const,
  };

  const to8 = (c: number) => Math.round(Math.min(1, Math.max(0, c)) * 255);
  return {
    stages: STAGES.map((s, i) => ({ title: `${i} ${s.title}`, detail: counts[s.id] })),
    vertex,
    frame: {
      width: trace.framebuffer.width,
      height: trace.framebuffer.height,
      rgba: trace.framebuffer.color.flatMap((c) => [to8(c[0]), to8(c[1]), to8(c[2]), 255]),
    },
  };
};
