import type { Journey } from "../../journey";
import type { MatrixInspectorVM } from "../../viewmodels";
import { h } from "./dom";

/**
 * The live 4×4 matrix for stages 1 to 4. The grid is built once and updated in place, so
 * hovering a cell keeps working while the transformation plays.
 */
export const createMatrixInspector = (root: HTMLElement, journey: Journey) => {
  const title = h("h3", {});
  const status = h("span", { class: "matrix-status" });
  const formula = h("div", { class: "matrix-formula" });
  const cells = Array.from({ length: 16 }, () => h("span", { class: "cell" }));
  const grid = h("div", { class: "matrix-grid", role: "table", "aria-label": "Matrix" }, ...cells);
  const legend = h("div", { class: "matrix-legend" });
  const note = h("p", { class: "matrix-note" });
  const product = h("div", { class: "matrix-product" });
  const controls = h("div", { class: "object-controls" });
  const body = h("div", { class: "matrix-inspector" }, h("div", { class: "matrix-head" }, title, status), formula, grid, legend, note, product, controls);

  cells.forEach((cell) => {
    cell.addEventListener("pointerenter", () => journey.hoverMatrixGroup(cell.dataset.group ?? null));
    cell.addEventListener("pointerleave", () => journey.hoverMatrixGroup(null));
  });
  grid.addEventListener("pointerleave", () => journey.hoverMatrixGroup(null));

  let legendKey = "";
  let controlsKey = "";
  const sliderInputs = new Map<string, { input: HTMLInputElement; value: HTMLSpanElement }>();

  const buildControls = (vm: NonNullable<MatrixInspectorVM["objectControls"]>) => {
    sliderInputs.clear();
    const reset = h("button", { type: "button" }, "Reset object");
    reset.addEventListener("click", () => journey.resetObject(vm.objectId));
    controls.replaceChildren(
      h("h4", {}, `Change the ${vm.name.toLowerCase()} and watch M update`),
      ...vm.sliders.map((s) => {
        const value = h("span", {}, s.display);
        const input = h("input", { type: "range", min: String(s.min), max: String(s.max), step: String(s.step), value: String(s.value), "aria-label": s.label });
        input.addEventListener("input", () => setObject(vm.objectId, s.key, Number(input.value)));
        sliderInputs.set(s.key, { input, value });
        return h("label", {}, h("span", { class: "slider-name" }, s.label), input, value);
      }),
      reset,
    );
  };

  const setObject = (id: string, key: string, v: number) => {
    const obj = journey.currentScene().objects.find((o) => o.id === id);
    if (!obj) return;
    const t = obj.transform;
    if (key === "scale") return journey.setObjectTransform(id, { scale: [v, v, v] });
    const [field, axis] = key.split(".") as ["position" | "rotationDeg", string];
    const next = [...t[field]] as [number, number, number];
    next[Number(axis)] = v;
    journey.setObjectTransform(id, { [field]: next });
  };

  return (vm: MatrixInspectorVM | null): boolean => {
    if (!vm) return false;
    if (!root.contains(body)) {
      root.replaceChildren(body);
      legendKey = controlsKey = "";
    }
    title.textContent = vm.title;
    status.textContent = vm.status;
    formula.textContent = vm.formula;
    vm.cells.forEach((c, i) => {
      const cell = cells[i];
      cell.textContent = c.value;
      cell.dataset.group = c.group;
      cell.classList.toggle("highlighted", c.highlighted);
    });
    const key = vm.groups.map((g) => `${g.id}${g.hovered}`).join("|");
    if (key !== legendKey) {
      legendKey = key;
      legend.replaceChildren(
        ...vm.groups.map((g) => {
          const chip = h("span", { class: `chip${g.hovered ? " hovered" : ""}`, "data-group": g.id }, g.label);
          chip.addEventListener("pointerenter", () => journey.hoverMatrixGroup(g.id));
          chip.addEventListener("pointerleave", () => journey.hoverMatrixGroup(null));
          return chip;
        }),
      );
    }
    note.textContent = vm.note;
    product.replaceChildren(
      ...(vm.product
        ? [h("span", { class: "follow-dot" }, "●"), ` × ${vm.product.input} = `, h("strong", {}, vm.product.output)]
        : []),
    );
    product.hidden = !vm.product;

    const oc = vm.objectControls;
    const ck = oc ? oc.objectId : "";
    if (ck !== controlsKey) {
      controlsKey = ck;
      if (oc) buildControls(oc);
      else controls.replaceChildren();
    }
    if (oc)
      for (const s of oc.sliders) {
        const el = sliderInputs.get(s.key);
        if (!el) continue;
        if (Number(el.input.value) !== s.value && document.activeElement !== el.input) el.input.value = String(s.value);
        el.value.textContent = s.display;
      }
    return true;
  };
};
