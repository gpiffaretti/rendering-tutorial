import type { Journey } from "../../journey";
import type { TimelineVM } from "../../viewmodels";
import { h } from "./dom";
import { createStageTip } from "./stageTip";

let tip: ReturnType<typeof createStageTip> | null = null;

export const renderTimeline = (root: HTMLElement, vm: TimelineVM, journey: Journey): void => {
  tip ??= createStageTip();
  // The buttons are about to be replaced, so a popup open on one of them would never close.
  tip.hide();
  const attachTip = tip.attach;
  root.replaceChildren(
    ...vm.chapters.map((chapter) =>
      h(
        "div",
        { class: "chapter" },
        h(
          "div",
          { class: "chapter-stages" },
          ...chapter.stages.map((s) => {
            const b = h(
              "button",
              {
                type: "button",
                class: ["stage-dot", s.current ? "current" : "", s.done ? "done" : "", s.inDrawCall ? "loop" : ""].join(" ").trim(),
                "aria-label": `Stage ${s.index}: ${s.title}`,
                "aria-current": s.current ? "step" : undefined,
              },
              String(s.index),
            );
            b.addEventListener("click", () => journey.goToStage(s.index));
            attachTip(b, { heading: `${s.index} · ${s.title}`, chapter: chapter.title, space: s.space, summary: s.summary });
            return b;
          }),
        ),
      ),
    ),
  );
};

export const bindStepper = (back: HTMLButtonElement, next: HTMLButtonElement, journey: Journey): void => {
  // Next and Back follow the draw loop: stages 1 to 12 repeat once per object.
  back.addEventListener("click", journey.back);
  next.addEventListener("click", journey.next);
  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "ArrowRight") journey.next();
    if (e.key === "ArrowLeft") journey.back();
  });
};

export const updateStepper = (back: HTMLButtonElement, next: HTMLButtonElement, vm: TimelineVM): void => {
  back.disabled = !vm.canBack;
  next.disabled = !vm.canNext;
  next.title = vm.label;
};
