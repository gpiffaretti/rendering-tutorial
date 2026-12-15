import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { HELPER_LAYER, type SceneGraph } from "./sceneGraph";

/** The orbitable "god's eye" view: the scene from outside, with the camera and its frustum. */
export class WorldView {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private frameRequested = false;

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

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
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
