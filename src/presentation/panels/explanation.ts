import type { ExplanationVM, VertexTableVM } from "../../viewmodels";
import { h } from "./dom";

export const renderExplanation = (root: HTMLElement, vm: ExplanationVM): void => {
  root.replaceChildren(
    h("h2", {}, vm.heading),
    h("div", { class: "space" }, vm.space),
    h("p", { class: "summary" }, vm.summary),
    ...vm.body.map((p) => h("p", {}, p)),
  );
};

export const renderVertexTable = (root: HTMLElement, vm: VertexTableVM | null): void => {
  if (!vm) {
    root.replaceChildren(
      h("h3", {}, "Vertex list"),
      h("p", { class: "empty" }, "Click an object in the world view to see its vertices in model space."),
    );
    return;
  }
  const head = h("tr", {}, ...vm.columns.map((c) => h("th", {}, c)), h("th", {}, ""));
  const rows = vm.rows.map((r) => {
    const [ri, gi, bi] = [4, 5, 6].map((i) => Math.round(Number(r[i]) * 255));
    return h("tr", {}, ...r.map((cell) => h("td", {}, cell)), h("td", {}, h("span", { class: "swatch", style: `background: rgb(${ri}, ${gi}, ${bi})` })));
  });
  root.replaceChildren(
    h("h3", {}, `${vm.objectName}: ${vm.vertexCount} vertices, ${vm.triangleCount} triangles`),
    h("table", {}, h("thead", {}, head), h("tbody", {}, ...rows)),
  );
};
