import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { HELPER_LAYER, type SceneGraph } from "./sceneGraph";

/** The pixel grid to frame (display units), and how far the viewport transform has played (0..1). */
export interface ScreenFit {
  readonly amount: number;
  readonly halfX: number;
  readonly halfY: number;
}

/**
 * Framing the grid ends in an orthographic view, like the real frame. To get there smoothly,
 * the field of view shrinks towards this while the camera backs away to keep the grid the
 * same size on screen (a dolly zoom); at the end the orthographic camera takes over, which
 * looks the same.
 */
const FIT_MIN_FOV = 0.5;
const DEFAULT_FOV = 45;
const DEFAULT_NEAR = 0.1;
const DEFAULT_FAR = 200;
const MARGIN = 1.04;
/** Where the world view starts, and goes back to at each new draw call. */
const HOME = { position: new THREE.Vector3(13, 9, 14), target: new THREE.Vector3(0, 0, -2) };
const smooth = (t: number) => t * t * (3 - 2 * t);
/** How far from the −1..1 box the view ends up once it has moved in (from the box's centre). */
const FOCUS_DISTANCE = 5.2;

/** The orbitable "god's eye" view: the scene from outside, with the camera and its frustum. */
export class WorldView {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly camera = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, DEFAULT_NEAR, DEFAULT_FAR);
  /** Used once the grid is fully framed: no perspective, like the 2D frame itself. */
  private readonly ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private active: THREE.Camera = this.camera;
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private frameRequested = false;
  /** The learner's own orbit view, kept while the view is fitted to the pixel grid. */
  private saved: { position: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  private fit: ScreenFit | null = null;
  private fitKey = "";
  /** The view before moving in on the −1..1 box, and how far in it has moved. */
  private focusBase: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private focusKey = "";

  constructor(
    private readonly host: HTMLElement,
    private readonly graph: SceneGraph,
    private readonly onPick: (hit: { objectId: string; vertex: number } | null) => void,
  ) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    host.appendChild(this.renderer.domElement);

    this.camera.position.copy(HOME.position);
    this.camera.layers.enable(HELPER_LAYER);
    this.ortho.layers.enable(HELPER_LAYER);
    this.ortho.position.set(0, 0, 50);
    this.ortho.lookAt(0, 0, 0);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(HOME.target);
    this.controls.enableDamping = true;
    this.controls.addEventListener("change", () => this.requestRender());
    this.controls.update();

    this.setupPicking();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  requestRender(): void {
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => {
      this.frameRequested = false;
      // Damping keeps moving for a few frames after the pointer stops.
      if (this.controls.enabled && this.controls.update()) this.requestRender();
      this.renderer.render(this.graph.scene, this.active);
    });
  }

  /** Put the view back where it starts: same position, angle, zoom and perspective projection. */
  resetView(): void {
    this.saved = null;
    this.fitKey = "";
    this.focusBase = null;
    this.focusKey = "";
    this.active = this.camera;
    this.camera.position.copy(HOME.position);
    this.camera.up.set(0, 1, 0);
    this.camera.fov = DEFAULT_FOV;
    this.camera.near = DEFAULT_NEAR;
    this.camera.far = DEFAULT_FAR;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(HOME.target);
    this.controls.enabled = true;
    this.controls.update();
    // A fit still in force (the pixel steps) starts again from the home view.
    this.applyFit();
    this.requestRender();
  }

  /**
   * Move in on the −1..1 box as the projection squashes the scene into it: keep the learner's
   * viewing direction, aim at the box's centre and come close enough for the box to fill the
   * view. 0 hands the view back. Orbiting stays on; the camera only moves when `amount` changes.
   */
  setFocus(amount: number): void {
    const key = `${amount}:${this.camera.aspect}`;
    if (this.fit || key === this.focusKey) return;
    this.focusKey = key;
    const cam = this.camera;
    if (amount <= 0) {
      if (this.focusBase) {
        cam.position.copy(this.focusBase.position);
        this.controls.target.copy(this.focusBase.target);
        this.focusBase = null;
        this.controls.update();
        this.requestRender();
      }
      return;
    }
    this.focusBase ??= { position: cam.position.clone(), target: this.controls.target.clone() };
    const t = smooth(Math.min(1, amount));
    const fromDir = this.focusBase.position.clone().sub(this.focusBase.target);
    // Wide panels need less distance for the box to fill the height.
    const dist = fromDir.length() + (FOCUS_DISTANCE / Math.min(1, Math.max(0.6, cam.aspect)) - fromDir.length()) * t;
    this.controls.target.lerpVectors(this.focusBase.target, new THREE.Vector3(0, 0, 0), t);
    cam.position.copy(this.controls.target).addScaledVector(fromDir.normalize(), dist);
    this.controls.update();
    this.requestRender();
  }

  /**
   * Frame the pixel grid as the viewport transform plays: glide from the learner's view to
   * straight in front of the grid (on +z, looking down −z), with the field of view and distance
   * fitted to this panel's shape so the finished grid fills it. Null hands the view back.
   */
  setScreenFit(fit: ScreenFit | null): void {
    this.fit = fit;
    this.applyFit();
  }

  private applyFit(): void {
    const fit = this.fit;
    const cam = this.camera;
    if (!fit) {
      this.fitKey = "";
      if (this.saved) {
        cam.position.copy(this.saved.position);
        this.controls.target.copy(this.saved.target);
        cam.fov = this.saved.fov;
        cam.near = DEFAULT_NEAR;
        cam.far = DEFAULT_FAR;
        cam.updateProjectionMatrix();
        this.saved = null;
        this.active = cam;
        this.controls.enabled = true;
        this.controls.update();
        this.requestRender();
      }
      return;
    }
    // Only move the camera when the grid, its progress or the panel changed.
    const key = `${fit.amount}:${fit.halfX}:${fit.halfY}:${cam.aspect}`;
    if (key === this.fitKey) return;
    this.fitKey = key;
    this.saved ??= { position: cam.position.clone(), target: this.controls.target.clone(), fov: cam.fov };

    // Half the height the view must show for the grid to fill the panel.
    const halfH = Math.max(fit.halfY, fit.halfX / cam.aspect) * MARGIN;
    const t = smooth(Math.min(1, Math.max(0, fit.amount)));
    // The field of view shrinks evenly on a log scale; the distance follows, so the grid keeps filling the view.
    const fov = Math.exp(Math.log(this.saved.fov) + (Math.log(FIT_MIN_FOV) - Math.log(this.saved.fov)) * t);
    const tanHalf = (deg: number) => Math.tan((deg * Math.PI) / 360);
    // Blend what the view shows (its half-height at the target), then back off as far as this
    // field of view needs to show exactly that. The viewing direction turns towards −z.
    const fromDir = this.saved.position.clone().sub(this.saved.target);
    const fromHalfH = fromDir.length() * tanHalf(this.saved.fov);
    const shownHalfH = fromHalfH + (halfH - fromHalfH) * t;
    const reach = shownHalfH / tanHalf(fov);
    const dir = fromDir.normalize().lerp(new THREE.Vector3(0, 0, 1), t).normalize();
    this.controls.target.lerpVectors(this.saved.target, new THREE.Vector3(0, 0, 0), t);
    cam.position.copy(this.controls.target).addScaledVector(dir, reach);
    cam.fov = fov;
    cam.near = Math.max(DEFAULT_NEAR, reach - 40);
    cam.far = Math.max(DEFAULT_FAR, reach + 40);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.controls.target);
    cam.updateProjectionMatrix();

    const done = fit.amount >= 1;
    if (done) {
      const o = this.ortho;
      [o.top, o.bottom, o.left, o.right] = [halfH, -halfH, -halfH * cam.aspect, halfH * cam.aspect];
      o.updateProjectionMatrix();
    }
    this.active = done ? this.ortho : cam;
    // No orbiting while the grid is framed: the frame is flat and seen straight on.
    this.controls.enabled = false;
    this.requestRender();
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyFit();
    this.requestRender();
  }

  /** A click (not a drag) picks the vertex nearest the point clicked on an object, or nothing. */
  private setupPicking(): void {
    const el = this.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    el.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
    el.addEventListener("pointerup", (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const rect = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(ndc, this.active);
      const hit = this.raycaster.intersectObjects(this.graph.pickables, false)[0];
      if (!hit?.face) return this.onPick(null);
      const mesh = hit.object as THREE.Mesh;
      const pos = mesh.geometry.getAttribute("position");
      const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const { a, b, c } = hit.face;
      const vertex = [a, b, c].reduce((best, i) => (corner(i).distanceTo(hit.point) < corner(best).distanceTo(hit.point) ? i : best));
      this.onPick({ objectId: mesh.userData.objectId as string, vertex });
    });
  }
}
