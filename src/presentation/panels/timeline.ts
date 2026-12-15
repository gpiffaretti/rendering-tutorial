import type { Journey } from "../../journey";
import type { TimelineVM } from "../../viewmodels";
import { h } from "./dom";

export const renderTimeline = (root: HTMLElement, vm: TimelineVM, journey: Journey): void => {
  root.replaceChildren(
    ...vm.chapters.map((chapter) =>
      h(
        "div",
        { class: "chapter" },
        h("div", { class: "chapter-title" }, chapter.title),
        h(
          "div",
          { class: "chapter-stages" },
          ...chapter.stages.map((s) => {
            const b = h(
              "button",
              {
                type: "button",
                class: ["stage-dot", s.current ? "current" : "", s.done ? "done" : "", s.inDrawCall ? "loop" : ""].join(" ").trim(),
                title: `${s.index} · ${s.title}${s.inDrawCall ? " (runs once per draw call)" : ""}`,
                "aria-current": s.current ? "step" : undefined,
              },
              String(s.index),
            );
            b.addEventListener("click", () => journey.goToStage(s.index));
            return b;
          }),
        ),
      ),
    ),
  );
};

export const bindStepper = (back: HTMLButtonElement, next: HTMLButtonElement, journey: Journey): void => {
  // Next and Back follow the draw loop: stages 1 to 11 repeat once per object.
  back.addEventListener("click", journey.back);
  next.addEventListener("click", journey.next);
  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "ArrowRight") journey.next();
    if (e.key === "ArrowLeft") journey.back();
  });
};

export const updateStepper = (back: HTMLButtonElement, next: HTMLButtonElement, label: HTMLElement, vm: TimelineVM): void => {
  back.disabled = !vm.canBack;
  next.disabled = !vm.canNext;
  label.textContent = vm.label;
};
