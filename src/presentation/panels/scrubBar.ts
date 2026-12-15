import type { Journey } from "../../journey";
import type { ScrubVM } from "../../viewmodels";
import { h } from "./dom";

const STEPS = 1000;

/** Play button and scrub slider for the transformation stages. Built once, then updated in place. */
export const createScrubBar = (root: HTMLElement, journey: Journey) => {
  const play = h("button", { type: "button", class: "play", "aria-label": "Play transformation" }, "▶");
  const input = h("input", { type: "range", min: "0", max: String(STEPS), step: "1", "aria-label": "Transformation progress" });
  const percent = h("span", { class: "scrub-percent" });
  const phases = h("div", { class: "scrub-phases" });
  root.replaceChildren(
    play,
    h("div", { class: "scrub-track" }, h("div", { class: "scrub-head" }, h("span", {}, "Transformation progress"), percent), input, phases),
  );
  play.addEventListener("click", () => journey.togglePlay());
  input.addEventListener("input", () => journey.setScrub(Number(input.value) / STEPS));

  let phaseKey = "";
  return (vm: ScrubVM) => {
    root.hidden = !vm.visible;
    if (!vm.visible) return;
    play.textContent = vm.playing ? "❚❚" : "▶";
    play.setAttribute("aria-label", vm.playing ? "Pause transformation" : "Play transformation");
    const value = String(Math.round(vm.value * STEPS));
    if (input.value !== value) input.value = value;
    percent.textContent = vm.percent;
    const key = vm.phases.map((p) => `${p.name}${p.active}`).join("|");
    if (key !== phaseKey) {
      phaseKey = key;
      phases.replaceChildren(
        ...vm.phases.map((p) =>
          h("span", { class: p.active ? "active" : "", style: `left: ${p.from * 100}%; width: ${(p.to - p.from) * 100}%` }, p.name),
        ),
      );
    }
  };
};
