import "./styles.css";
import { cameraWorldMatrix, defaultScene, isDrawCallStage, projectionMatrix, runPipeline, viewMatrix, type Trace } from "../core";
import { createJourney } from "../journey";
import {
  drawCallQueueViewModel,
  explanationViewModel,
  scrubViewModel,
  stagePictureViewModel,
  timelineViewModel,
  worldViewModel,
} from "../viewmodels";
import { createDrawCallQueue } from "./panels/drawCallQueue";
import { renderExplanation } from "./panels/explanation";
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
const updateScrubBar = createScrubBar($("scrub-bar"), journey);
// The stage buttons live inside the open draw call in the rail, so keep hold of the element:
// it leaves the document whenever no draw call is open.
const timelineRoot = $("timeline");
const updateDrawCalls = createDrawCallQueue($("draw-calls"), timelineRoot, $("frame-so-far"), journey);
const [back, next] = [$<HTMLButtonElement>("back"), $<HTMLButtonElement>("next")];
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
const showTimeline = whenChanged((vm: ReturnType<typeof timelineViewModel>) => renderTimeline(timelineRoot, vm, journey));
const showExplanation = whenChanged((vm: ReturnType<typeof explanationViewModel>) => renderExplanation($("explanation"), vm));

let lastViewKey: string | null = null;

/** The finished CPU frame, drawn over the world view at the final stage. */
const finalCanvas = $("final-frame") as HTMLCanvasElement;
let finalKey: readonly number[] | null = null;
const showFinalFrame = (frame: ReturnType<typeof worldViewModel>["finalFrame"]) => {
  finalCanvas.hidden = frame === null;
  if (!frame || frame.rgba === finalKey) return;
  finalKey = frame.rgba;
  [finalCanvas.width, finalCanvas.height] = [frame.width, frame.height];
  finalCanvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(frame.rgba), frame.width, frame.height), 0, 0);
};

const render = () => {
  const state = journey.getState();
  const scene = journey.currentScene();
  const t = currentTrace();

  const world = worldViewModel(scene, state, t);
  // Each draw call (and the finished frame) starts from the home view, whatever the learner did to it.
  const viewKey = `${state.drawCall}:${isDrawCallStage(state.stageIndex)}`;
  if (lastViewKey !== null && viewKey !== lastViewKey) {
    worldView.setScreenFit(null);
    worldView.resetView();
  }
  lastViewKey = viewKey;
  graph.update(world);
  worldView.setFocus(world.focus);
  worldView.setScreenFit(world.screen && { amount: world.screen.amount, halfX: world.screen.halfX, halfY: world.screen.halfY });
  worldView.requestRender();
  showFinalFrame(world.finalFrame);
  $("world-space").textContent = world.spaceName;
  $("world-hint").textContent = world.finalFrame
    ? "what our CPU pipeline wrote, one square per pixel"
    : world.screen && world.screen.amount >= 1
      ? "orthographic, seen straight on: rotation is locked for the pixel steps"
      : "drag to orbit · scroll to zoom · click a corner to follow it";
  preview.setMatrices(cameraWorldMatrix(scene.camera), viewMatrix(scene.camera), projectionMatrix(scene.camera));

  const timeline = timelineViewModel(state, scene);
  showTimeline(timeline);
  updateStepper(back, next, timeline);
  showExplanation(explanationViewModel(state, scene));
  updateScrubBar(scrubViewModel(state));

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
