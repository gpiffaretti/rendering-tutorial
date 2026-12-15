import "./styles.css";
import { cameraWorldMatrix, defaultScene, projectionMatrix, runPipeline, viewMatrix, type Trace } from "../core";
import { createJourney } from "../journey";
import {
  cameraControlsViewModel,
  debugDumpViewModel,
  drawCallQueueViewModel,
  explanationViewModel,
  followedVertexViewModel,
  matrixInspectorViewModel,
  scrubViewModel,
  stagePictureViewModel,
  timelineViewModel,
  vertexTableViewModel,
  worldViewModel,
} from "../viewmodels";
import { createCameraControls } from "./panels/cameraControls";
import { renderDebugDump } from "./panels/debugDump";
import { createDrawCallQueue } from "./panels/drawCallQueue";
import { renderExplanation, renderVertexTable } from "./panels/explanation";
import { renderFollowedVertex } from "./panels/followedVertex";
import { createMatrixInspector } from "./panels/matrixInspector";
import { createScrubBar } from "./panels/scrubBar";
import { bindStepper, renderTimeline, updateStepper } from "./panels/timeline";
import { StageCanvas } from "./stage/stageCanvas";
import { CameraPreview } from "./world/cameraPreview";
import { SceneGraph } from "./world/sceneGraph";
import { WorldView } from "./world/worldView";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const journey = createJourney(defaultScene);
// Start by following a corner of the cube (the first draw call), so the vertex panel has something to show straight away.
journey.followVertex({ objectId: "cube", index: 0 });

const graph = new SceneGraph(worldViewModel(journey.currentScene(), journey.getState()));
const worldView = new WorldView($("world-view"), graph, (hit) =>
  hit ? journey.pickVertex({ objectId: hit.objectId, index: hit.vertex }) : journey.selectObject(null),
);
const preview = new CameraPreview($("gpu-preview"), graph, defaultScene.camera.aspect);
const stageCanvas = new StageCanvas($("stage-picture"));
const updateCameraControls = createCameraControls($("camera-controls"), journey);
const updateScrubBar = createScrubBar($("scrub-bar"), journey);
const updateMatrixInspector = createMatrixInspector($("inspector"), journey);
const updateDrawCalls = createDrawCallQueue($("draw-calls"), journey);
const [back, next, label] = [$<HTMLButtonElement>("back"), $<HTMLButtonElement>("next"), $("stage-label")];
bindStepper(back, next, journey);

// The CPU pipeline only needs re-running when the camera or an object changes.
let trace: { key: unknown[]; trace: Trace } | null = null;
const currentTrace = (): Trace => {
  const s = journey.getState();
  const key = [s.cameraSettings, s.objectTransforms];
  if (!trace || trace.key.some((k, i) => k !== key[i])) trace = { key, trace: runPipeline(journey.currentScene()) };
  return trace.trace;
};

/** Re-render a DOM panel only when its view model changed, so playback does not rebuild it every frame. */
const whenChanged = <T>(render: (vm: T) => void) => {
  let last: string | undefined;
  const show = (vm: T) => {
    const key = JSON.stringify(vm);
    if (key !== last) {
      last = key;
      render(vm);
    }
  };
  /** Forget the last view model, for when something else took over the panel. */
  show.reset = () => (last = undefined);
  return show;
};
const showTimeline = whenChanged((vm: ReturnType<typeof timelineViewModel>) => renderTimeline($("timeline"), vm, journey));
const showExplanation = whenChanged((vm: ReturnType<typeof explanationViewModel>) => renderExplanation($("explanation"), vm));
const showVertexTable = whenChanged((vm: ReturnType<typeof vertexTableViewModel>) => renderVertexTable($("inspector"), vm));
const showFollowed = whenChanged((vm: ReturnType<typeof followedVertexViewModel>) => renderFollowedVertex($("followed"), vm, journey));
let debugKey: unknown[] = [];

const render = () => {
  const state = journey.getState();
  const scene = journey.currentScene();
  const t = currentTrace();

  const world = worldViewModel(scene, state);
  graph.update(world);
  worldView.requestRender();
  $("world-space").textContent = world.spaceName;
  preview.setMatrices(cameraWorldMatrix(scene.camera), viewMatrix(scene.camera), projectionMatrix(scene.camera));

  const timeline = timelineViewModel(state, scene);
  showTimeline(timeline);
  updateStepper(back, next, label, timeline);
  showExplanation(explanationViewModel(state, scene));
  // Stages 1 to 4 show the live matrix; the others keep the vertex list.
  if (updateMatrixInspector(matrixInspectorViewModel(t, state))) showVertexTable.reset();
  else showVertexTable(vertexTableViewModel(scene, state));
  showFollowed(followedVertexViewModel(t, state));
  updateCameraControls(cameraControlsViewModel(state));
  updateScrubBar(scrubViewModel(state));

  const dk = [t, state.selectedObjectId];
  if (dk.some((k, i) => k !== debugKey[i])) {
    debugKey = dk;
    renderDebugDump($("debug-dump"), debugDumpViewModel(t, state));
  }
  updateDrawCalls(drawCallQueueViewModel(t, state));
  const picture = stagePictureViewModel(t, state);
  stageCanvas.update(picture);
  $("gpu-preview").hidden = !picture.showGpuPreview;
  $("stage-note").textContent = picture.caption;
};

// Playback: advance the scrub with wall-clock time while the journey says it is playing.
let lastFrame: number | null = null;
const playLoop = (now: number) => {
  if (!journey.getState().playing) {
    lastFrame = null;
    return;
  }
  if (lastFrame !== null) journey.tick(Math.min(0.1, (now - lastFrame) / 1000));
  lastFrame = now;
  requestAnimationFrame(playLoop);
};

journey.subscribe(render);
journey.subscribe((s) => {
  if (s.playing && lastFrame === null) {
    lastFrame = performance.now();
    requestAnimationFrame(playLoop);
  }
});
window.addEventListener("keydown", (e) => {
  if (e.key === " " && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    journey.togglePlay();
  }
});
render();
