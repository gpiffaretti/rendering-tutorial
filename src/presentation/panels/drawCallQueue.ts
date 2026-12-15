import { STAGES } from "../../core";
import type { Journey } from "../../journey";
import type { DrawCallQueueVM } from "../../viewmodels";
import { h } from "./dom";

const FINAL = STAGES.length - 1;

/**
 * A draw call opening or closing changes its width at once; play that change instead, so the
 * rail slides open around the new draw call and the old one folds back into a chip.
 */
const animateWidths = (root: HTMLElement, before: ReadonlyMap<string, number>) => {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const el of root.querySelectorAll<HTMLElement>("[data-key]")) {
    const from = before.get(el.dataset.key!);
    const to = el.getBoundingClientRect().width;
    if (from === undefined || Math.abs(from - to) < 1) continue;
    el.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    const stages = el.querySelector(".timeline");
    if (stages && to > from) stages.animate([{ opacity: 0 }, { opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "ease-out" });
  }
};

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
          const open = h("div", { class: "drawcall-open", role: "group", "aria-label": `Draw call ${label}` }, h("span", { class: "drawcall-open-name" }, label), stages);
          open.dataset.key = `dc${item.index}`;
          return [link(), open];
        }
        const mark = item.status === "done" ? "✓ " : "";
        const chip = step(`${mark}${label}`, item.status, `Draw call ${label}`, () => journey.goToDrawCall(item.index));
        chip.dataset.key = `dc${item.index}`;
        return [link(), chip];
      });
      // Measure each step before rebuilding, so the ones that open or close can animate their width.
      const before = new Map([...root.querySelectorAll<HTMLElement>("[data-key]")].map((el) => [el.dataset.key!, el.getBoundingClientRect().width]));
      root.replaceChildren(
        step("Scene", vm.scene.current ? "current" : "done", "Stage 0: the whole scene", () => journey.goToStage(0)),
        ...items,
        link(),
        step("Final frame", vm.final.current ? "current" : "", `Stage ${FINAL}: the finished frame`, () => journey.goToStage(FINAL)),
      );
      animateWidths(root, before);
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
