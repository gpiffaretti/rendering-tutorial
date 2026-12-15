import "./styles.css";
import { cameraWorldMatrix, defaultScene, projectionMatrix, runPipeline, viewMatrix, type Trace } from "../core";
import { createJourney } from "../journey";
import {
  cameraControlsViewModel,
  debugDumpViewModel,
  stagePictureViewModel,
  explanationViewModel,
  timelineViewModel,
  vertexTableViewModel,
  worldViewModel,
} from "../viewmodels";
import { createCameraControls } from "./panels/cameraControls";
import { renderDebugDump } from "./panels/debugDump";
import { renderExplanation, renderVertexTable } from "./panels/explanation";
import { bindStepper, renderTimeline, updateStepper } from "./panels/timeline";
import { StageCanvas } from "./stage/stageCanvas";
import { CameraPreview } from "./world/cameraPreview";
import { SceneGraph } from "./world/sceneGraph";
import { WorldView } from "./world/worldView";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const journey = createJourney(defaultScene);
const graph = new SceneGraph(worldViewModel(journey.currentScene(), journey.getState()));
const worldView = new WorldView($("world-view"), graph, (id) => journey.selectObject(id));
const preview = new CameraPreview($("gpu-preview"), graph, defaultScene.camera.aspect);
const stageCanvas = new StageCanvas($("stage-picture"));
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
  const picture = stagePictureViewModel(currentTrace(), state);
  stageCanvas.update(picture);
  $("gpu-preview").hidden = !picture.showGpuPreview;
  $("stage-note").textContent = picture.caption;
};

journey.subscribe(render);
render();
