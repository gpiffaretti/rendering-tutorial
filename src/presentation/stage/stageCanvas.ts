import type { PicturePanel, Shape, StagePictureVM } from "../../viewmodels";

const LABEL_H = 20;
const GAP = 10;

/**
 * Draws a stage picture (panels of lines, dots, text and pixel grids) on a 2D canvas.
 * It knows nothing about rendering stages: everything it draws comes from the view model.
 */
export class StageCanvas {
  readonly canvas = document.createElement("canvas");
  private vm: StagePictureVM | null = null;

  constructor(host: HTMLElement) {
    this.canvas.className = "stage-canvas";
    host.appendChild(this.canvas);
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  update(vm: StagePictureVM): void {
    this.vm = vm;
    this.draw();
  }

  private draw(): void {
    const { vm, canvas } = this;
    const ctx = canvas.getContext("2d");
    if (!vm || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (w === 0 || h === 0) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Lay panels out in a grid that keeps each one as large as possible.
    const n = vm.panels.length;
    let best = { cols: 1, rows: n, size: 0 };
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const cw = (w - GAP * (cols + 1)) / cols;
      const ch = (h - GAP * (rows + 1)) / rows - LABEL_H;
      const size = Math.min(cw, ch * 1.3);
      if (size > best.size) best = { cols, rows, size };
    }
    const cw = (w - GAP * (best.cols + 1)) / best.cols;
    const ch = (h - GAP * (best.rows + 1)) / best.rows;
    vm.panels.forEach((panel, i) => {
      const x = GAP + (i % best.cols) * (cw + GAP);
      const y = GAP + Math.floor(i / best.cols) * (ch + GAP);
      drawPanel(ctx, panel, x, y, cw, ch);
    });
  }
}

const drawPanel = (ctx: CanvasRenderingContext2D, panel: PicturePanel, x: number, y: number, w: number, h: number) => {
  ctx.fillStyle = "#8b90a3";
  ctx.font = "12px system-ui, sans-serif";
  ctx.textBaseline = "top";
  ctx.fillText(panel.label, x, y, w);

  const [bx0, by0, bx1, by1] = panel.bounds;
  const areaH = h - LABEL_H;
  const scale = Math.min(w / (bx1 - bx0), areaH / (by1 - by0));
  const ox = x + (w - (bx1 - bx0) * scale) / 2;
  const oy = y + LABEL_H + (areaH - (by1 - by0) * scale) / 2;
  const toPx = ([px, py]: readonly [number, number]): [number, number] => [
    ox + (px - bx0) * scale,
    panel.yDown ? oy + (py - by0) * scale : oy + (by1 - py) * scale,
  ];

  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, (bx1 - bx0) * scale, (by1 - by0) * scale);
  ctx.clip();
  ctx.fillStyle = "#0c0d11";
  ctx.fill();
  for (const s of panel.shapes) drawShape(ctx, s, toPx, scale, panel.yDown);
  ctx.restore();
};

const drawShape = (
  ctx: CanvasRenderingContext2D,
  s: Shape,
  toPx: (p: readonly [number, number]) => [number, number],
  scale: number,
  yDown: boolean,
) => {
  switch (s.kind) {
    case "path": {
      if (s.points.length < 2) return;
      ctx.beginPath();
      s.points.forEach((p, i) => (i === 0 ? ctx.moveTo(...toPx(p)) : ctx.lineTo(...toPx(p))));
      if (s.closed) ctx.closePath();
      if (s.fill) {
        ctx.fillStyle = s.fill;
        ctx.fill();
      }
      if (s.stroke) {
        ctx.strokeStyle = s.stroke;
        ctx.lineWidth = s.width ?? 1;
        ctx.setLineDash(s.dashed ? [4, 3] : []);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      return;
    }
    case "dot": {
      ctx.beginPath();
      ctx.arc(...toPx(s.at), s.radius ?? 3, 0, Math.PI * 2);
      ctx.fillStyle = s.color;
      ctx.fill();
      return;
    }
    case "text": {
      ctx.fillStyle = s.color ?? "#e6e8ef";
      ctx.font = `${s.size ?? 12}px ui-monospace, Menlo, monospace`;
      ctx.textBaseline = "middle";
      ctx.fillText(s.text, ...toPx(s.at));
      return;
    }
    case "pixels": {
      const img = new ImageData(new Uint8ClampedArray(s.rgba), s.width, s.height);
      const tmp = document.createElement("canvas");
      [tmp.width, tmp.height] = [s.width, s.height];
      tmp.getContext("2d")?.putImageData(img, 0, 0);
      const [px, py] = toPx([0, yDown ? 0 : s.height]);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, px, py, s.width * scale, s.height * scale);
      return;
    }
  }
};
