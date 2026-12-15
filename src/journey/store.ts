import { DRAW_CALL_FIRST, DRAW_CALL_LAST, isDrawCallStage, isTransitionStage, stageIndexOf, STAGES, type Camera, type Scene, type Transform, type Vec3 } from "../core";

export type ViewMode = "byStage" | "byObject";

/** Camera settings the learner can change; everything else about the camera is fixed. */
export type CameraSettings = Pick<Camera, "fovYDeg" | "near" | "far">;

/** A vertex the learner pinned, to see it in every space. */
export interface VertexRef {
  readonly objectId: string;
  readonly index: number;
}

export interface JourneyState {
  readonly stageIndex: number;
  /**
   * Which draw call (one per object, in scene order) the per-draw-call stages are showing.
   * Stages outside the loop (the scene, the final frame) ignore it.
   */
  readonly drawCall: number;
  /** 0..1 progress through the current stage's transformation (stages 1 to 3). */
  readonly scrub: number;
  /** True while the current transformation plays by itself. */
  readonly playing: boolean;
  /** The vertex followed through every space, if any. */
  readonly followed: VertexRef | null;
  /** The matrix inspector's cell group under the pointer, such as "translation". */
  readonly hoveredMatrixGroup: string | null;
  /** Object transforms the learner changed, by object id; others keep the scene's. */
  readonly objectTransforms: Readonly<Record<string, Transform>>;
  readonly mode: ViewMode;
  readonly selectedObjectId: string | null;
  readonly cameraSettings: CameraSettings;
}

export type Listener = (state: JourneyState) => void;

export const CAMERA_LIMITS = {
  fovYDeg: { min: 20, max: 110 },
  near: { min: 0.1, max: 3 },
  far: { min: 4, max: 30 },
} as const;

/** Ranges for the object sliders in the matrix inspector. */
export const OBJECT_LIMITS = {
  position: { min: -4, max: 4 },
  rotationDeg: { min: -180, max: 180 },
  scale: { min: 0.2, max: 3 },
} as const;

/** How long one transformation takes to play from 0% to 100%. */
export const TRANSITION_SECONDS = 4;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const clampVec = (v: Vec3, lim: { min: number; max: number }): Vec3 =>
  [clamp(v[0], lim.min, lim.max), clamp(v[1], lim.min, lim.max), clamp(v[2], lim.min, lim.max)];

/**
 * The tutorial's state and the only ways to change it. Plain TypeScript, no UI:
 * the presentation layer calls these actions and re-renders from the state.
 */
export const createJourney = (scene: Scene) => {
  let state: JourneyState = {
    stageIndex: 0,
    drawCall: 0,
    scrub: 1,
    playing: false,
    followed: null,
    hoveredMatrixGroup: null,
    objectTransforms: {},
    mode: "byStage",
    selectedObjectId: null,
    cameraSettings: { fovYDeg: scene.camera.fovYDeg, near: scene.camera.near, far: scene.camera.far },
  };
  const listeners = new Set<Listener>();
  const set = (patch: Partial<JourneyState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l(state));
  };
  const lastDrawCall = scene.objects.length - 1;
  /** Jumping to a stage shows its finished result; stepping forward into a transformation plays it. */
  const goToStage = (index: number, play = false, drawCall = state.drawCall) => {
    const stageIndex = clamp(Math.round(index), 0, STAGES.length - 1);
    const dc = clamp(Math.round(drawCall), 0, lastDrawCall);
    const moved = stageIndex !== state.stageIndex || dc !== state.drawCall;
    const animate = play && moved && isTransitionStage(STAGES[stageIndex].id);
    set({ stageIndex, drawCall: dc, scrub: animate ? 0 : 1, playing: animate, hoveredMatrixGroup: null });
  };
  /**
   * Next and Back walk the frame the way the renderer does: the per-draw-call stages repeat
   * once for every object before the final frame.
   */
  const next = () => {
    const { stageIndex: i, drawCall: dc } = state;
    if (i === DRAW_CALL_LAST && dc < lastDrawCall) goToStage(DRAW_CALL_FIRST, true, dc + 1);
    else if (i === DRAW_CALL_FIRST - 1) goToStage(DRAW_CALL_FIRST, true, 0);
    else goToStage(i + 1, true);
  };
  const back = () => {
    const { stageIndex: i, drawCall: dc } = state;
    if (i === DRAW_CALL_FIRST && dc > 0) goToStage(DRAW_CALL_LAST, false, dc - 1);
    else if (i === DRAW_CALL_LAST + 1) goToStage(DRAW_CALL_LAST, false, lastDrawCall);
    else goToStage(i - 1);
  };
  /** Play the current transformation, from the start if it had finished. */
  const play = () => {
    if (!isTransitionStage(STAGES[state.stageIndex].id)) return;
    set({ playing: true, scrub: state.scrub >= 1 ? 0 : state.scrub });
  };
  const pause = () => {
    if (state.playing) set({ playing: false });
  };
  const hasVertex = (ref: VertexRef) => {
    const obj = scene.objects.find((o) => o.id === ref.objectId);
    return !!obj && Number.isInteger(ref.index) && ref.index >= 0 && ref.index < obj.mesh.positions.length;
  };

  return {
    scene,
    getState: (): JourneyState => state,
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The scene with the learner's camera settings and object changes applied. */
    currentScene(): Scene {
      const changed = state.objectTransforms;
      return {
        ...scene,
        objects: scene.objects.map((o) => (changed[o.id] ? { ...o, transform: changed[o.id] } : o)),
        camera: { ...scene.camera, ...state.cameraSettings },
      };
    },
    goToStage: (index: number) => goToStage(index),
    next,
    back,
    /** True when Next/Back have somewhere to go. */
    canNext: () => state.stageIndex < STAGES.length - 1,
    canBack: () => state.stageIndex > 0,
    /**
     * Show draw call `index`. Inside the loop the current stage is kept, so the learner can
     * compare one stage across objects; from outside it, the draw call starts at its beginning.
     */
    goToDrawCall(index: number) {
      goToStage(isDrawCallStage(state.stageIndex) ? state.stageIndex : DRAW_CALL_FIRST, false, index);
    },
    /** Skip the rest of this draw call: start the next one, or show the final frame after the last. */
    skipDrawCall() {
      if (state.drawCall < lastDrawCall) goToStage(DRAW_CALL_FIRST, false, state.drawCall + 1);
      else goToStage(stageIndexOf("final"));
    },
    setScrub(progress: number) {
      set({ scrub: clamp(progress, 0, 1), playing: false });
    },
    play,
    pause,
    togglePlay: () => (state.playing ? pause() : play()),
    /** Advance playback by `seconds` of wall time; stops at 100%. */
    tick(seconds: number) {
      if (!state.playing) return;
      const scrub = Math.min(1, state.scrub + seconds / TRANSITION_SECONDS);
      set({ scrub, playing: scrub < 1 });
    },
    followVertex(ref: VertexRef | null) {
      if (ref && !hasVertex(ref)) return;
      set({ followed: ref });
    },
    /** A click on a vertex in the world view: select its object and follow that vertex. */
    pickVertex(ref: VertexRef) {
      if (!hasVertex(ref)) return;
      set({ selectedObjectId: ref.objectId, followed: ref });
    },
    hoverMatrixGroup(group: string | null) {
      if (group !== state.hoveredMatrixGroup) set({ hoveredMatrixGroup: group });
    },
    setObjectTransform(id: string, patch: Partial<Transform>) {
      const obj = scene.objects.find((o) => o.id === id);
      if (!obj) return;
      const t = { ...(state.objectTransforms[id] ?? obj.transform), ...patch };
      const next: Transform = {
        position: clampVec(t.position, OBJECT_LIMITS.position),
        rotationDeg: clampVec(t.rotationDeg, OBJECT_LIMITS.rotationDeg),
        scale: clampVec(t.scale, OBJECT_LIMITS.scale),
      };
      set({ objectTransforms: { ...state.objectTransforms, [id]: next } });
    },
    resetObject(id: string) {
      if (!(id in state.objectTransforms)) return;
      const rest = { ...state.objectTransforms };
      delete rest[id];
      set({ objectTransforms: rest });
    },
    setMode(mode: ViewMode) {
      set({ mode });
    },
    selectObject(id: string | null) {
      if (id !== null && !scene.objects.some((o) => o.id === id)) return;
      set({ selectedObjectId: id });
    },
    setCamera(patch: Partial<CameraSettings>) {
      const next = { ...state.cameraSettings, ...patch };
      next.fovYDeg = clamp(next.fovYDeg, CAMERA_LIMITS.fovYDeg.min, CAMERA_LIMITS.fovYDeg.max);
      next.near = clamp(next.near, CAMERA_LIMITS.near.min, CAMERA_LIMITS.near.max);
      next.far = clamp(next.far, Math.max(CAMERA_LIMITS.far.min, next.near + 0.5), CAMERA_LIMITS.far.max);
      set({ cameraSettings: next });
    },
    resetCamera() {
      set({ cameraSettings: { fovYDeg: scene.camera.fovYDeg, near: scene.camera.near, far: scene.camera.far } });
    },
  };
};

export type Journey = ReturnType<typeof createJourney>;
