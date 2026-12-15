import type { ExplanationVM } from "../../viewmodels";
import { h } from "./dom";

export const renderExplanation = (root: HTMLElement, vm: ExplanationVM): void => {
  root.replaceChildren(
    h("h2", {}, vm.heading),
    h("div", { class: "space" }, vm.space),
    h("p", { class: "summary" }, vm.summary),
    ...vm.body.map((p) => h("p", {}, p)),
  );
};
