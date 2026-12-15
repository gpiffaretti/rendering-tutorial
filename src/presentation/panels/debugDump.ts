import type { DebugDumpVM } from "../../viewmodels";
import { h } from "./dom";

/** Milestone 2's debug dump: the CPU pipeline's own frame and per-stage counts. */
export const renderDebugDump = (root: HTMLElement, vm: DebugDumpVM): void => {
  const canvas = h("canvas", { class: "debug-frame", width: String(vm.frame.width), height: String(vm.frame.height) });
  const ctx = canvas.getContext("2d");
  if (ctx) ctx.putImageData(new ImageData(new Uint8ClampedArray(vm.frame.rgba), vm.frame.width, vm.frame.height), 0, 0);

  const stages = h("table", {}, ...vm.stages.map((s) => h("tr", {}, h("th", {}, s.title), h("td", {}, s.detail))));
  const vertex = vm.vertex
    ? [h("h4", {}, `Follow ${vm.vertex.label}`), h("table", {}, ...vm.vertex.rows.map(([k, v]) => h("tr", {}, h("th", {}, k), h("td", {}, v))))]
    : [h("p", { class: "empty" }, "Select an object to follow its first vertex through every space.")];

  root.replaceChildren(
    h("div", { class: "debug-row" }, canvas, h("div", {}, h("h4", {}, "CPU pipeline frame"), h("p", { class: "empty" }, `${vm.frame.width}×${vm.frame.height}, computed without the GPU`))),
    stages,
    ...vertex,
  );
};
