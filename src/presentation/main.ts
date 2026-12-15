import "./styles.css";
import { cameraWorldMatrix, defaultScene, projectionMatrix, runPipeline, viewMatrix, type Trace } from "../core";
import { createJourney } from "../journey";
import {
  cameraControlsViewModel,
  debugDumpViewModel,
  explanationViewModel,
  timelineViewModel,
  vertexTableViewModel,
  worldViewModel,
} from "../viewmodels";
import { createCameraControls } from "./panels/cameraControls";
import { renderDebugDump } from "./panels/debugDump";
import { renderExplanation, renderVertexTable } from "./panels/explanation";
import { bindStepper, renderTimeline, updateStepper } from "./panels/timeline";
import { CameraPreview } from "./world/cameraPreview";
import { SceneGraph } from "./world/sceneGraph";
import { WorldView } from "./world/worldView";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const journey = createJourney(defaultScene);
const graph = new SceneGraph(worldViewModel(journey.currentScene(), journey.getState()));
const worldView = new WorldView($("world-view"), graph, (id) => journey.selectObject(id));
const preview = new CameraPreview($("stage-view"), graph, defaultScene.camera.aspect);
const updateCameraControls = createCameraControls($("camera-controls"), journey);
const [back, next, label] = [$<HTMLButtonElement>("back"), $<HTMLButtonElement>("next"), $("stage-label")];
bindStepper(back, next, journey);

// The CPU pipeline only needs re-running when the camera settings change.
let trace: { settings: unknown; trace: Trace } | null = null;
const currentTrace = (): Trace => {
  const settings = journey.getState().cameraSettings;
  if (trace?.settings !== settings) trace = { settings, trace: runPipeline(journey.currentScene()) };
  return trace.trace;
};

const render = () => {
  const state = journey.getState();
  const scene = journey.currentScene();

  graph.update(worldViewModel(scene, state));
  worldView.requestRender();
  preview.setMatrices(cameraWorldMatrix(scene.camera), viewMatrix(scene.camera), projectionMatrix(scene.camera));

  const timeline = timelineViewModel(state);
  renderTimeline($("timeline"), timeline, journey);
  updateStepper(back, next, label, timeline);
  renderExplanation($("explanation"), explanationViewModel(state));
  renderVertexTable($("inspector"), vertexTableViewModel(scene, state));
  updateCameraControls(cameraControlsViewModel(state));
  renderDebugDump($("debug-dump"), debugDumpViewModel(currentTrace(), state));
  $("stage-note").textContent =
    state.stageIndex === 0
      ? "This is the GPU's render through the tutorial camera. Each stage will get its own picture here."
      : "This stage's picture arrives in a later milestone.";
};

journey.subscribe(render);
render();
