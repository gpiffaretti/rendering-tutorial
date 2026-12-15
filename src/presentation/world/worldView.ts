import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { HELPER_LAYER, type SceneGraph } from "./sceneGraph";

/** The pixel grid to frame (display units), and how far the viewport transform has played (0..1). */
export interface ScreenFit {
  readonly amount: number;
  readonly halfX: number;
  readonly halfY: number;
}

/** A narrow field of view when framing the grid, so it looks nearly flat, like the real frame. */
const FIT_FOV = 20;
const DEFAULT_FOV = 45;
const smooth = (t: number) => t * t * (3 - 2 * t);

/** The orbitable "god's eye" view: the scene from outside, with the camera and its frustum. */
export class WorldView {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly camera = new THREE.PerspectiveCamera(DEFAULT_FOV, 1, 0.1, 200);
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private frameRequested = false;
  /** The learner's own orbit view, kept while the view is fitted to the pixel grid. */
  private saved: { position: THREE.Vector3; target: THREE.Vector3; fov: number } | null = null;
  private fit: ScreenFit | null = null;
  private fitKey = "";

  constructor(
    private readonly host: HTMLElement,
    private readonly graph: SceneGraph,
    private readonly onPick: (hit: { objectId: string; vertex: number } | null) => void,
  ) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    host.appendChild(this.renderer.domElement);

    this.camera.position.set(13, 9, 14);
    this.camera.layers.enable(HELPER_LAYER);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, -2);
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
      if (this.controls.update()) this.requestRender();
      this.renderer.render(this.graph.scene, this.camera);
    });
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
        cam.updateProjectionMatrix();
        this.saved = null;
        this.controls.enabled = true;
        this.controls.update();
        this.requestRender();
      }
      return;
    }
    // Only move the camera when the grid, its progress or the panel changed, so the learner
    // can still orbit once the transform has finished.
    const key = `${fit.amount}:${fit.halfX}:${fit.halfY}:${cam.aspect}`;
    if (key === this.fitKey) return;
    this.fitKey = key;
    this.saved ??= { position: cam.position.clone(), target: this.controls.target.clone(), fov: cam.fov };

    const tan = Math.tan((FIT_FOV * Math.PI) / 360);
    const distance = Math.max(fit.halfY / tan, fit.halfX / (cam.aspect * tan)) * 1.04;
    const t = smooth(Math.min(1, Math.max(0, fit.amount)));
    cam.position.lerpVectors(this.saved.position, new THREE.Vector3(0, 0, distance), t);
    this.controls.target.lerpVectors(this.saved.target, new THREE.Vector3(0, 0, 0), t);
    cam.fov = this.saved.fov + (FIT_FOV - this.saved.fov) * t;
    cam.up.set(0, 1, 0);
    cam.lookAt(this.controls.target);
    cam.updateProjectionMatrix();
    this.controls.enabled = fit.amount >= 1;
    this.controls.update();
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
      this.raycaster.setFromCamera(ndc, this.camera);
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
