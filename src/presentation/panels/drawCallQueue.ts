import { STAGES } from "../../core";
import type { Journey } from "../../journey";
import type { DrawCallQueueVM } from "../../viewmodels";
import { h } from "./dom";

const FINAL = STAGES.length - 1;

/**
 * The navigation rail: the scene, one chip per draw call, the final frame. The current draw call
 * opens up in place and holds the pipeline stages (`stages`, filled by the timeline), so the
 * stages read as the inside of a draw call. The frame-so-far picture goes in `figure`, a corner
 * of the world view. Built once, then updated in place.
 */
export const createDrawCallQueue = (root: HTMLElement, stages: HTMLElement, figure: HTMLElement, journey: Journey) => {
  const canvas = h("canvas", { class: "drawcall-frame" });
  const frameLabel = h("figcaption", { class: "drawcall-frame-label" });
  figure.replaceChildren(canvas, frameLabel);
  stages.remove(); // shown only inside the open draw call

  const step = (text: string, cls: string, title: string, onClick: () => void) => {
    const b = h("button", { type: "button", class: `drawcall-chip ${cls}`, title }, text);
    b.addEventListener("click", onClick);
    return b;
  };
  const link = () => h("span", { class: "drawcall-link", "aria-hidden": "true" });

  let chipKey = "";
  let frameKey: readonly number[] | null = null;
  return (vm: DrawCallQueueVM) => {
    const key = JSON.stringify([vm.scene, vm.final, vm.items]);
    if (key !== chipKey) {
      chipKey = key;
      const items = vm.items.flatMap((item) => {
        const label = `${item.index + 1} · ${item.name}`;
        if (item.status === "current") {
          // The open draw call: its name, then its stages.
          return [link(), h("div", { class: "drawcall-open", role: "group", "aria-label": `Draw call ${label}` }, h("span", { class: "drawcall-open-name" }, label), stages)];
        }
        const mark = item.status === "done" ? "✓ " : "";
        return [link(), step(`${mark}${label}`, item.status, `Draw call ${label}`, () => journey.goToDrawCall(item.index))];
      });
      root.replaceChildren(
        step("Scene", vm.scene.current ? "current" : "done", "Stage 0: the whole scene", () => journey.goToStage(0)),
        ...items,
        link(),
        step("Final frame", vm.final.current ? "current" : "", `Stage ${FINAL}: the finished frame`, () => journey.goToStage(FINAL)),
      );
    }
    // At the final stage the world view shows the finished frame itself, so the small copy goes.
    figure.hidden = vm.final.current;
    frameLabel.textContent = vm.frame.label;
    canvas.title = vm.frame.label;
    if (vm.frame.rgba !== frameKey) {
      frameKey = vm.frame.rgba;
      const { width, height, rgba } = vm.frame;
      [canvas.width, canvas.height] = [width, height];
      canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    }
  };
};
