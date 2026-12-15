import type { Journey } from "../../journey";
import type { DrawCallQueueVM } from "../../viewmodels";
import { h } from "./dom";

/**
 * The draw-call queue (one chip per object, clickable) and a small view of the framebuffer
 * filling in. Built once, then updated in place.
 */
export const createDrawCallQueue = (root: HTMLElement, journey: Journey) => {
  const title = h("div", { class: "drawcall-title" });
  const chips = h("div", { class: "drawcall-chips" });
  const skip = h("button", { type: "button", class: "small drawcall-skip" });
  const canvas = h("canvas", { class: "drawcall-frame", "aria-label": "Framebuffer so far" });
  const frameLabel = h("div", { class: "drawcall-frame-label" });
  root.replaceChildren(
    h("div", { class: "drawcall-queue" }, title, chips, skip),
    h("figure", { class: "drawcall-figure" }, canvas, frameLabel),
  );
  skip.addEventListener("click", () => journey.skipDrawCall());

  let chipKey = "";
  let frameKey: readonly number[] | null = null;
  return (vm: DrawCallQueueVM) => {
    title.textContent = vm.title;
    const key = vm.items.map((i) => `${i.name}:${i.status}`).join("|");
    if (key !== chipKey) {
      chipKey = key;
      chips.replaceChildren(
        ...vm.items.map((item) => {
          const mark = item.status === "done" ? "✓" : item.status === "current" ? "▶" : "○";
          const b = h("button", { type: "button", class: `drawcall-chip ${item.status}`, title: `Draw call ${item.index + 1}: ${item.name}` }, `${mark} ${item.index + 1}. ${item.name}`);
          b.addEventListener("click", () => journey.goToDrawCall(item.index));
          return b;
        }),
      );
    }
    skip.hidden = vm.skip === null;
    skip.textContent = vm.skip ?? "";
    frameLabel.textContent = vm.frame.label;
    if (vm.frame.rgba !== frameKey) {
      frameKey = vm.frame.rgba;
      const { width, height, rgba } = vm.frame;
      [canvas.width, canvas.height] = [width, height];
      canvas.getContext("2d")?.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    }
  };
};
