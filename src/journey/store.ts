import { STAGES, type Camera, type Scene } from "../core";

export type ViewMode = "byStage" | "byObject";

/** Camera settings the learner can change; everything else about the camera is fixed. */
export type CameraSettings = Pick<Camera, "fovYDeg" | "near" | "far">;

export interface JourneyState {
  readonly stageIndex: number;
  /** 0..1 progress through the current stage's transformation (used from milestone 4). */
  readonly scrub: number;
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

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * The tutorial's state and the only ways to change it. Plain TypeScript, no UI:
 * the presentation layer calls these actions and re-renders from the state.
 */
export const createJourney = (scene: Scene) => {
  let state: JourneyState = {
    stageIndex: 0,
    scrub: 1,
    mode: "byStage",
    selectedObjectId: null,
    cameraSettings: { fovYDeg: scene.camera.fovYDeg, near: scene.camera.near, far: scene.camera.far },
  };
  const listeners = new Set<Listener>();
  const set = (patch: Partial<JourneyState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l(state));
  };
  const goToStage = (index: number) =>
    set({ stageIndex: clamp(Math.round(index), 0, STAGES.length - 1), scrub: 1 });

  return {
    scene,
    getState: (): JourneyState => state,
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** The scene with the learner's camera settings applied. */
    currentScene(): Scene {
      return { ...scene, camera: { ...scene.camera, ...state.cameraSettings } };
    },
    goToStage,
    next: () => goToStage(state.stageIndex + 1),
    back: () => goToStage(state.stageIndex - 1),
    setScrub(progress: number) {
      set({ scrub: clamp(progress, 0, 1) });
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
