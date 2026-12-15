import {
  activePhase,
  at,
  DEPTH_FLIP,
  identity,
  isTransitionStage,
  modelMatrix,
  modelMatrixAt,
  multiply,
  multiplyAll,
  phaseProgress,
  DIVIDE_PHASES,
  VIEWPORT_PHASES,
  projectionMatrixAt,
  scaling,
  STAGES,
  transitionPhases,
  viewMatrix,
  viewMatrixAt,
  type Mat4,
  type Scene,
  type SceneObject,
  type Trace,
  type Vec3,
} from "../core";
import { OBJECT_LIMITS, type JourneyState } from "../journey";
import { drawCallObject, inDrawCall } from "./drawCalls";

/**
 * View models for the transformations chapter (stages 1 to 4): where things are drawn
 * part-way through a transformation, and the matrix inspector.
 */

const stageId = (state: JourneyState) => STAGES[state.stageIndex].id;

export const num = (v: number, digits = 2): string => {
  const s = (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits);
  return s.startsWith("-") ? `−${s.slice(1)}` : s;
};
export const vecText = (v: readonly number[], digits = 2) => `(${v.map((c) => num(c, digits)).join(", ")})`;

const objectModel = (o: SceneObject): Mat4 => modelMatrix(o.transform.position, o.transform.rotationDeg, o.transform.scale);

/**
 * How the world view and stage pictures place things at the current stage and scrub:
 * `world` is applied to everything already in world space (camera, frustum), and
 * `object(o)` takes an object from model space to where it is drawn.
 */
export interface DisplaySpace {
  readonly name: string;
  readonly world: Mat4;
  readonly object: (o: SceneObject) => Mat4;
  /** True when only the current object is shown, in its own model space (no camera, no other objects). */
  readonly modelSpace?: boolean;
  /**
   * True when the view shows clip space after the divide by w (NDC), or on the way there.
   * The camera itself has no place there: its position goes off to infinity.
   */
  readonly projective?: boolean;
  /**
   * Where NDC (x, y, z) is drawn: each axis times this, with z also negated so depth points
   * away from the viewer. From the viewport stage on, x is stretched to the frame's shape and
   * depth is flattened, so the box becomes the pixel grid.
   */
  readonly ndcScale?: Vec3;
  /** 0..1: how far the box has turned into the pixel grid (viewport stage and after). */
  readonly screen?: number;
  /**
   * 0..1: how far the world-view camera should have moved in on the −1..1 box. The box is drawn
   * at its true size, small next to the scene, so the view closes in as the frustum squashes.
   */
  readonly focus?: number;
  /** 0..1: how far x, y and z have been divided by w (0 = clip space drawn as is, 1 = NDC). */
  readonly divided?: number;
}

/** How thick the depth range is drawn once the box has become the pixel grid. */
export const SCREEN_DEPTH_THICKNESS = 0.6;

/** The world view draws NDC at its true size: the −1..1 box is 2 units across (the camera moves in instead). */
export const NDC_DISPLAY_SCALE = 1;

/** Stages whose results live in clip space or NDC: from the Projection matrix to the depth test. */
/**
 * A matrix with its w row blended from (0, 0, 0, 1) to its own by `d`: at 0 the point keeps
 * w = 1 (clip space drawn as x, y, z, nothing divided), at 1 it is the full projective matrix.
 */
const withDivide = (m: Mat4, d: number): Mat4 => m.map((v, i) => (i % 4 === 3 ? (i === 15 ? 1 : 0) + (v - (i === 15 ? 1 : 0)) * d : v));

const CLIP_SPACE_STAGES = new Set(["projection", "vertexShader", "assembly", "clipping", "divide", "viewport", "rasterize", "depthTest", "fragment"]);

export const displaySpace = (scene: Scene, state: JourneyState): DisplaySpace => {
  const id = stageId(state);
  if (id === "drawCall") {
    // The mesh as the draw call hands it over: model space, around the object's own origin.
    const o = drawCallObject(scene, state);
    return { name: `Model space: the ${o.name.toLowerCase()}'s own coordinates`, world: identity(), object: () => identity(), modelSpace: true };
  }
  if (id === "model") {
    // Only the current draw call's object is being transformed; the rest of the scene stays put.
    const current = drawCallObject(scene, state).id;
    return { name: "World space", world: identity(), object: (o) => (o.id === current ? modelMatrixAt(o.transform, state.scrub) : objectModel(o)) };
  }
  if (CLIP_SPACE_STAGES.has(id)) {
    // Through the (blended) Projection matrix. The depth flip at the front turns clip space's
    // +z back into camera space's −z, so the picture never turns inside out: at the start of
    // the Projection stage this is exactly camera space.
    const t = id === "projection" ? state.scrub : 1;
    // Until the divide, w is set aside (x, y, z drawn as they are): the frustum is a 45° pyramid.
    // The Perspective divide stage brings w in, which squashes the pyramid into the −1..1 box.
    const before = (sid: string) => state.stageIndex < STAGES.findIndex((st) => st.id === sid);
    const [d, zoom] = before("divide") ? [0, 0] : id === "divide" ? phaseProgress(DIVIDE_PHASES, state.scrub) : [1, 1];
    const k = NDC_DISPLAY_SCALE;
    // From the viewport stage on, the box stretches to the frame's aspect and flattens in depth:
    // the pixel grid, with depth (0..1) kept as a thin slab behind it.
    const v = before("viewport") ? 0 : id === "viewport" ? phaseProgress(VIEWPORT_PHASES, state.scrub)[0] : 1;
    const { width, height } = scene.frame;
    const ax = 1 + (width / height - 1) * v;
    const az = 1 + (SCREEN_DEPTH_THICKNESS / (2 * NDC_DISPLAY_SCALE) - 1) * v;
    const world = multiplyAll(scaling([k * ax, k, k * az]), DEPTH_FLIP, withDivide(projectionMatrixAt(scene.camera, t), d), viewMatrix(scene.camera));
    const name =
      id === "projection" && t < 1
        ? "Camera → clip space (x, y, z; w set aside)"
        : d === 0
          ? "Clip space: x, y, z as they are (w set aside)"
          : d < 1
            ? "Clip space ÷ w → NDC"
            : v >= 1
              ? `Screen: ${width}×${height} pixels, depth kept (drawn thin)`
              : v > 0
                ? "NDC → screen pixels"
                : "NDC: the −1..1 box";
    return { name, world, object: (o) => multiply(world, objectModel(o)), projective: true, ndcScale: [k * ax, k, k * az], screen: v, focus: zoom, divided: d };
  }
  if (id === "view") {
    const v = viewMatrixAt(scene.camera, state.scrub);
    const name = state.scrub < 1 ? "World → camera space" : "Camera space";
    return { name, world: v, object: (o) => multiply(v, objectModel(o)) };
  }
  return { name: "World space", world: identity(), object: objectModel };
};

/**
 * The object the matrix inspector talks about: inside a draw call, the object being drawn;
 * otherwise the selected one, else the first.
 */
export const inspectedObject = (scene: Scene, state: JourneyState): SceneObject =>
  (inDrawCall(state) ? drawCallObject(scene, state) : undefined) ??
  scene.objects.find((o) => o.id === state.selectedObjectId) ??
  scene.objects[0];

// ---------------------------------------------------------------- scrub bar

export interface ScrubVM {
  readonly visible: boolean;
  readonly value: number;
  readonly playing: boolean;
  readonly percent: string;
  readonly phases: readonly { readonly name: string; readonly active: boolean; readonly from: number; readonly to: number }[];
}

export const scrubViewModel = (state: JourneyState): ScrubVM => {
  const id = stageId(state);
  if (!isTransitionStage(id)) return { visible: false, value: 1, playing: false, percent: "", phases: [] };
  const phases = transitionPhases[id];
  const active = activePhase(phases, state.scrub);
  return {
    visible: true,
    value: state.scrub,
    playing: state.playing,
    percent: `${Math.round(state.scrub * 100)}%`,
    phases: phases.map((p, i) => ({ name: p.name, from: p.from, to: p.to, active: i === active })),
  };
};

// ---------------------------------------------------------------- matrix inspector

export interface MatrixCellVM {
  readonly value: string;
  readonly group: string;
  readonly highlighted: boolean;
}

export interface MatrixGroupVM {
  readonly id: string;
  readonly label: string;
  readonly hovered: boolean;
}

export interface SliderVM {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly display: string;
}

export interface MatrixInspectorVM {
  readonly title: string;
  /** For example "at 65%, rotating" or "final". */
  readonly status: string;
  /** How the matrix is built, like "M = T · R · S". */
  readonly formula: string;
  /** Row-major: cells[row * 4 + col]. */
  readonly cells: readonly MatrixCellVM[];
  readonly groups: readonly MatrixGroupVM[];
  /** What the hovered group does, or a hint to hover. */
  readonly note: string;
  /** Sliders that change the inspected object (stage 1 only). */
  readonly objectControls: { readonly objectId: string; readonly name: string; readonly sliders: readonly SliderVM[]; readonly changed: boolean } | null;
}

interface GroupDef {
  readonly id: string;
  readonly label: string;
  readonly note: string;
  readonly cells: (row: number, col: number) => boolean;
}

const linear = (r: number, c: number) => r < 3 && c < 3;
const translationCol = (r: number, c: number) => r < 3 && c === 3;
const bottomRow = (r: number) => r === 3;

const GROUPS: Record<"model" | "view" | "projection" | "vertexShader", readonly GroupDef[]> = {
  model: [
    { id: "linear", label: "Scale + rotation", cells: linear, note: "Scale and rotation. Each of the first three columns is where the object's own x, y or z axis ends up in the world, so long columns mean scaling and tilted columns mean turning." },
    { id: "translation", label: "Translation", cells: translationCol, note: "Translation. The last column is where the object's origin lands in the world: every vertex is moved by these three numbers." },
    { id: "bottom", label: "Bottom row", cells: bottomRow, note: "Always 0, 0, 0, 1 for a Model matrix, so a point that goes in with w = 1 comes out with w = 1." },
  ],
  view: [
    { id: "linear", label: "Rotation", cells: linear, note: "Rotation. The rows are the camera's right, up and back directions measured in world space. Multiplying by them turns the world so the camera's view lines up with the axes." },
    { id: "translation", label: "Translation", cells: translationCol, note: "Translation. Moves the camera's position to the origin; it is minus the camera position, measured along the camera's own right, up and back axes." },
    { id: "bottom", label: "Bottom row", cells: bottomRow, note: "Still 0, 0, 0, 1: the View matrix only moves and turns, so w stays 1." },
  ],
  projection: [
    { id: "xscale", label: "x scale", cells: (r, c) => r === 0 && c === 0, note: "f ÷ aspect, where f = 1 ÷ tan(fov ÷ 2). It squeezes x so the frustum's left and right sides end up at x = ±w." },
    { id: "yscale", label: "y scale", cells: (r, c) => r === 1 && c === 1, note: "f = 1 ÷ tan(fov ÷ 2). A narrower field of view gives a bigger f, which magnifies everything, like zooming in." },
    { id: "depth", label: "Depth", cells: (r, c) => r === 2 && c >= 2, note: "These two numbers remap depth so that, after dividing by w, the near plane lands on −1 and the far plane on +1." },
    { id: "w", label: "w = −z", cells: (r, c) => r === 3 && c === 2, note: "The −1 copies the distance in front of the camera (−z) into w. Dividing by w later is what makes far things smaller." },
    { id: "zero", label: "Zeros", cells: () => true, note: "Zeros: x and y are only scaled, never mixed with other coordinates, and w no longer gets the 1 it had before." },
  ],
  vertexShader: [
    { id: "mvp", label: "P · V · M", cells: () => true, note: "Model, View and Projection multiplied into one matrix. The vertex shader applies it to every vertex of the object in one step." },
  ],
};

const MATRIX_TITLES = {
  model: (name: string) => `Model matrix M · ${name}`,
  view: () => "View matrix V · the same in every draw call",
  projection: () => "Projection matrix P · the same in every draw call",
  vertexShader: (name: string) => `P · V · M · ${name}`,
} as const;

const FORMULAS = {
  model: "M = T · R · S (scale first, then rotate, then translate)",
  view: "V = R · T(−camera position): move the camera to the origin, then turn it",
  projection: "Starts from a depth flip (camera space looks down −z, clip space down +z) and blends into P",
  vertexShader: "gl_Position = P · V · M · position",
} as const;

/** The live 4×4 grid for stages 1 to 4, or null at other stages. */
export const matrixInspectorViewModel = (trace: Trace, state: JourneyState): MatrixInspectorVM | null => {
  const id = stageId(state);
  if (id !== "model" && id !== "view" && id !== "projection" && id !== "vertexShader") return null;
  const { scene } = trace;
  const obj = inspectedObject(scene, state);
  const objMatrices = trace.objects.find((m) => m.objectId === obj.id)!;
  const matrix: Mat4 = {
    model: () => modelMatrixAt(obj.transform, state.scrub),
    view: () => viewMatrixAt(scene.camera, state.scrub),
    projection: () => projectionMatrixAt(scene.camera, state.scrub),
    vertexShader: () => objMatrices.mvp,
  }[id]();

  const defs = GROUPS[id];
  const groupOf = (r: number, c: number) => defs.find((g) => g.cells(r, c))!.id;
  const cells: MatrixCellVM[] = [];
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      const group = groupOf(r, c);
      cells.push({ value: num(at(matrix, r, c)), group, highlighted: group === state.hoveredMatrixGroup });
    }
  const hovered = defs.find((g) => g.id === state.hoveredMatrixGroup);

  let status = "final";
  if (isTransitionStage(id) && state.scrub < 1) {
    const phases = transitionPhases[id];
    status = `at ${Math.round(state.scrub * 100)}%: ${phases[activePhase(phases, state.scrub)].name.toLowerCase()}`;
  }

  let objectControls: MatrixInspectorVM["objectControls"] = null;
  if (id === "model") {
    const t = obj.transform;
    const lim = OBJECT_LIMITS;
    objectControls = {
      objectId: obj.id,
      name: obj.name,
      changed: obj.id in state.objectTransforms,
      sliders: [
        { key: "position.0", label: "Move x", value: t.position[0], ...lim.position, step: 0.1, display: num(t.position[0], 1) },
        { key: "position.1", label: "Move y", value: t.position[1], ...lim.position, step: 0.1, display: num(t.position[1], 1) },
        { key: "position.2", label: "Move z", value: t.position[2], ...lim.position, step: 0.1, display: num(t.position[2], 1) },
        { key: "rotationDeg.1", label: "Turn (y)", value: t.rotationDeg[1], ...lim.rotationDeg, step: 1, display: `${num(t.rotationDeg[1], 0)}°` },
        { key: "scale", label: "Scale", value: t.scale[0], ...lim.scale, step: 0.05, display: num(t.scale[0], 2) },
      ],
    };
  }

  return {
    title: MATRIX_TITLES[id](obj.name),
    status,
    formula: FORMULAS[id],
    cells,
    groups: defs.filter((g) => g.id !== "zero" || cells.some((c) => c.group === "zero")).map((g) => ({ id: g.id, label: g.label, hovered: g.id === state.hoveredMatrixGroup })),
    note: hovered?.note ?? "Hover a coloured group of cells to see what it does.",
    objectControls,
  };
};

