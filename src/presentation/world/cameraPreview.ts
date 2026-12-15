import * as THREE from "three";
import type { Mat4 } from "../../core";
import type { SceneGraph } from "./sceneGraph";
import { toMatrix4 } from "./threeAdapters";

/**
 * Renders the scene through the tutorial camera using our own View and Projection matrices,
 * so what the GPU draws here is exactly what the teaching pipeline will compute.
 */
export class CameraPreview {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly camera = new THREE.PerspectiveCamera();
  private frameRequested = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly graph: SceneGraph,
    private readonly aspect: number,
  ) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.camera.matrixAutoUpdate = false;
    this.camera.matrixWorldAutoUpdate = false;
    host.appendChild(this.renderer.domElement);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  setMatrices(cameraWorld: Mat4, view: Mat4, projection: Mat4): void {
    this.camera.matrix.copy(toMatrix4(cameraWorld));
    this.camera.matrixWorld.copy(this.camera.matrix);
    this.camera.matrixWorldInverse.copy(toMatrix4(view));
    this.camera.projectionMatrix.copy(toMatrix4(projection));
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.requestRender();
  }

  requestRender(): void {
    if (this.frameRequested) return;
    this.frameRequested = true;
    requestAnimationFrame(() => {
      this.frameRequested = false;
      this.renderer.render(this.graph.scene, this.camera);
    });
  }

  /** Fit the largest frame of the scene's aspect ratio inside the panel. */
  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (w === 0 || h === 0) return;
    const width = Math.min(w - 16, (h - 16) * this.aspect);
    this.renderer.setSize(Math.max(1, Math.floor(width)), Math.max(1, Math.floor(width / this.aspect)));
    this.requestRender();
  }
}
