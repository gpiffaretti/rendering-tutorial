import { STAGES } from "../../core";
import type { Journey } from "../../journey";
import type { DrawCallQueueVM } from "../../viewmodels";
import { h } from "./dom";

const FINAL = STAGES.length - 1;

/**
 * The frame-level steps in the top bar: the scene, one chip per draw call, the final frame,
 * and a small view of the framebuffer filling in. Built once, then updated in place.
 */
export const createDrawCallQueue = (root: HTMLElement, journey: Journey) => {
  const chips = h("div", { class: "drawcall-chips" });
  const skip = h("button", { type: "button", class: "small drawcall-skip" });
  const canvas = h("canvas", { class: "drawcall-frame" });
  const frameLabel = h("div", { class: "drawcall-frame-label" });
  root.replaceChildren(chips, skip, h("figure", { class: "drawcall-figure" }, canvas, frameLabel));
  skip.addEventListener("click", () => journey.skipDrawCall());

  const step = (text: string, cls: string, title: string, onClick: () => void) => {
    const b = h("button", { type: "button", class: `drawcall-chip ${cls}`, title }, text);
    b.addEventListener("click", onClick);
    return b;
  };
  const arrow = () => h("span", { class: "drawcall-arrow", "aria-hidden": "true" }, "→");

  let chipKey = "";
  let frameKey: readonly number[] | null = null;
  return (vm: DrawCallQueueVM) => {
    const key = JSON.stringify([vm.scene, vm.final, vm.items]);
    if (key !== chipKey) {
      chipKey = key;
      chips.replaceChildren(
        step("Scene", vm.scene.current ? "current" : "done", "Stage 0: the whole scene", () => journey.goToStage(0)),
        arrow(),
        h("span", { class: "drawcall-group-label" }, "Draw calls"),
        ...vm.items.map((item) => {
          const mark = item.status === "done" ? "✓" : item.status === "current" ? "▶" : "○";
          return step(`${mark} ${item.index + 1} · ${item.name}`, item.status, `Draw call ${item.index + 1}: ${item.name}`, () => journey.goToDrawCall(item.index));
        }),
        arrow(),
        step("Final frame", vm.final.current ? "current" : "", `Stage ${FINAL}: the finished frame`, () => journey.goToStage(FINAL)),
      );
    }
    skip.hidden = vm.skip === null;
    skip.textContent = vm.skip ?? "";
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
