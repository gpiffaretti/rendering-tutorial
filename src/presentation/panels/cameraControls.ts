import type { Journey } from "../../journey";
import type { CameraControlsVM } from "../../viewmodels";
import { h } from "./dom";

/** Builds the sliders once; later updates only move values so dragging is not interrupted. */
export const createCameraControls = (root: HTMLElement, journey: Journey) => {
  const inputs = new Map<string, { input: HTMLInputElement; value: HTMLSpanElement }>();
  let built = false;

  return (vm: CameraControlsVM) => {
    if (!built) {
      const reset = h("button", { type: "button" }, "Reset camera");
      reset.addEventListener("click", journey.resetCamera);
      root.replaceChildren(
        h("h3", {}, "Camera"),
        ...vm.sliders.map((s) => {
          const value = h("span", {}, s.display);
          const input = h("input", { type: "range", min: String(s.min), max: String(s.max), step: String(s.step), value: String(s.value), "aria-label": s.label });
          input.addEventListener("input", () => journey.setCamera({ [s.key]: Number(input.value) }));
          inputs.set(s.key, { input, value });
          return h("label", {}, s.label, value, input);
        }),
        reset,
      );
      built = true;
    }
    for (const s of vm.sliders) {
      const el = inputs.get(s.key)!;
      if (Number(el.input.value) !== s.value) el.input.value = String(s.value);
      el.value.textContent = s.display;
    }
  };
};
