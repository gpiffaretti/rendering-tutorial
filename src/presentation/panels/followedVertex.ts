import type { Journey } from "../../journey";
import type { FollowedVertexVM } from "../../viewmodels";
import { h } from "./dom";

export const renderFollowedVertex = (root: HTMLElement, vm: FollowedVertexVM | null, journey: Journey): void => {
  if (!vm) {
    root.replaceChildren(
      h("h3", {}, h("span", { class: "follow-dot" }, "●"), " Follow a vertex"),
      h("p", { class: "empty" }, "Click near a corner of any object in the world view to follow that vertex through every space."),
    );
    return;
  }
  const stop = h("button", { type: "button", class: "small" }, "Stop following");
  stop.addEventListener("click", () => journey.followVertex(null));
  root.replaceChildren(
    h("div", { class: "follow-head" }, h("h3", {}, h("span", { class: "follow-dot" }, "●"), ` ${vm.title}`), stop),
    h(
      "table",
      { class: "follow-table" },
      h("tbody", {}, ...vm.rows.map((r) => h("tr", { class: r.state }, h("th", {}, r.space), h("td", {}, r.value)))),
    ),
    ...vm.notes.map((n) => h("p", { class: "follow-note" }, n)),
    h("p", { class: "empty" }, "Click another vertex in the world view to follow it instead."),
  );
};
