import { h } from "./dom";

export interface StageTip {
  readonly heading: string;
  readonly chapter: string;
  readonly space: string;
  readonly summary: string;
}

/**
 * One popup for the stage buttons, styled like the app (the browser's own title tooltip is slow
 * and plain). It opens under the button on hover or keyboard focus and closes when either ends.
 */
export const createStageTip = () => {
  const heading = h("div", { class: "stage-tip-heading" });
  const meta = h("div", { class: "stage-tip-meta" });
  const summary = h("p", { class: "stage-tip-summary" });
  const tip = h("div", { class: "stage-tip", role: "tooltip", id: "stage-tip", hidden: "" }, heading, meta, summary);
  document.body.append(tip);

  const show = (anchor: HTMLElement, t: StageTip) => {
    heading.textContent = t.heading;
    meta.textContent = `${t.chapter} · ${t.space}`;
    summary.textContent = t.summary;
    tip.hidden = false;
    const a = anchor.getBoundingClientRect();
    const w = tip.offsetWidth;
    const left = Math.min(window.innerWidth - w - 8, Math.max(8, a.left + a.width / 2 - w / 2));
    tip.style.left = `${left}px`;
    tip.style.top = `${a.bottom + 8}px`;
    tip.style.setProperty("--arrow-x", `${a.left + a.width / 2 - left}px`);
  };
  const hide = () => (tip.hidden = true);

  /** Wire a button to the popup. */
  const attach = (anchor: HTMLElement, t: StageTip) => {
    anchor.setAttribute("aria-describedby", "stage-tip");
    anchor.addEventListener("mouseenter", () => show(anchor, t));
    anchor.addEventListener("focus", () => show(anchor, t));
    anchor.addEventListener("mouseleave", hide);
    anchor.addEventListener("blur", hide);
    anchor.addEventListener("click", hide);
  };
  return { attach, hide };
};
