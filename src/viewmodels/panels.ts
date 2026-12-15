import { CHAPTERS, STAGES, type Scene } from "../core";
import { stageText } from "../content/stages";
import { CAMERA_LIMITS, type JourneyState } from "../journey";

const fmt = (n: number) => (Math.abs(n) < 5e-4 ? "0.000" : n.toFixed(3));

export interface TimelineVM {
  readonly chapters: readonly {
    readonly title: string;
    /** Stages that run once per draw call are marked, so the timeline can show the loop. */
    readonly stages: readonly {
      index: number;
      title: string;
      /** What goes in, what comes out, such as "Camera → Clip". */
      space: string;
      /** One sentence on what the stage does, for the hover popup. */
      summary: string;
      current: boolean;
      done: boolean;
      inDrawCall: boolean;
    }[];
  }[];
  readonly canBack: boolean;
  readonly canNext: boolean;
  readonly label: string;
}

/**
 * The pipeline stages of one draw call (stages 1 to 12). The scene and the final frame sit a
 * level above, beside the draw calls, so they are not listed here.
 */
export const timelineViewModel = (state: JourneyState, scene?: Scene): TimelineVM => ({
  chapters: CHAPTERS.map((title, chapter) => ({
    title,
    stages: STAGES.flatMap((s, index) =>
      s.chapter === chapter && s.inDrawCall
        ? [{ index, title: s.title, space: s.space, summary: stageText[s.id].summary, current: index === state.stageIndex, done: index < state.stageIndex, inDrawCall: s.inDrawCall }]
        : [],
    ),
  })).filter((c) => c.stages.length > 0),
  canBack: state.stageIndex > 0,
  canNext: state.stageIndex < STAGES.length - 1,
  label:
    STAGES[state.stageIndex].inDrawCall && scene
      ? `Draw call ${state.drawCall + 1} of ${scene.objects.length} · stage ${state.stageIndex}`
      : `Stage ${state.stageIndex} of ${STAGES.length - 1}`,
});

export interface ExplanationVM {
  readonly heading: string;
  readonly space: string;
  readonly summary: string;
  readonly body: readonly string[];
}

export const explanationViewModel = (state: JourneyState, scene?: Scene): ExplanationVM => {
  const stage = STAGES[state.stageIndex];
  const text = stageText[stage.id];
  const obj = scene?.objects[state.drawCall];
  const space = stage.inDrawCall && obj && scene ? `${stage.space} · draw call ${state.drawCall + 1} of ${scene.objects.length}: ${obj.name}` : stage.space;
  return { heading: `${state.stageIndex} · ${stage.title}`, space, summary: text.summary, body: text.body };
};

export interface VertexTableVM {
  readonly objectName: string;
  readonly vertexCount: number;
  readonly triangleCount: number;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** Stage 0's vertex list for the selected object, in model space. */
export const vertexTableViewModel = (scene: Scene, state: JourneyState): VertexTableVM | null => {
  const obj = scene.objects.find((o) => o.id === state.selectedObjectId);
  if (!obj) return null;
  const m = obj.mesh;
  return {
    objectName: obj.name,
    vertexCount: m.positions.length,
    triangleCount: m.indices.length / 3,
    columns: ["#", "x", "y", "z", "r", "g", "b"],
    rows: m.positions.map((p, i) => [String(i), fmt(p[0]), fmt(p[1]), fmt(p[2]), ...m.colors[i].map((c) => c.toFixed(2))]),
  };
};

export interface CameraControlsVM {
  readonly sliders: readonly { key: "fovYDeg" | "near" | "far"; label: string; value: number; min: number; max: number; step: number; display: string }[];
}

export const cameraControlsViewModel = (state: JourneyState): CameraControlsVM => {
  const c = state.cameraSettings;
  return {
    sliders: [
      { key: "fovYDeg", label: "Field of view", value: c.fovYDeg, ...CAMERA_LIMITS.fovYDeg, step: 1, display: `${c.fovYDeg.toFixed(0)}°` },
      { key: "near", label: "Near plane", value: c.near, ...CAMERA_LIMITS.near, step: 0.05, display: c.near.toFixed(2) },
      { key: "far", label: "Far plane", value: c.far, ...CAMERA_LIMITS.far, step: 0.5, display: c.far.toFixed(1) },
    ],
  };
};
