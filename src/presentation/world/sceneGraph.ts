import * as THREE from "three";
import type { WorldViewVM } from "../../viewmodels";
import { checkerTexture, toGeometry, toMatrix4 } from "./threeAdapters";

/** Layer for helpers (camera gizmo, frustum) that only the outside world view shows. */
export const HELPER_LAYER = 1;

/**
 * The three.js scene shared by the world view and the camera preview.
 * It is built once from a view model and then updated in place.
 */
export class SceneGraph {
  readonly scene = new THREE.Scene();
  private readonly meshes = new Map<string, THREE.Mesh>();
  private readonly outlines = new Map<string, THREE.LineSegments>();
  /** Each mesh's vertices as dots, and its triangle edges, for the vertex shader and assembly stages. */
  private readonly dots = new Map<string, THREE.Points>();
  private readonly wires = new Map<string, THREE.LineSegments>();
  /** The current draw call's triangles after assembly or clipping, already in display space. */
  private readonly overlayMesh = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true }),
  );
  private readonly overlayDots = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ color: 0xf5b942, size: 9, sizeAttenuation: false, depthTest: false }),
  );
  private readonly gizmo = new THREE.Group();
  private readonly frustumLines: THREE.LineSegments;
  private readonly nearPlane: THREE.Mesh;
  /** The −1..1 clip box, shown from the Projection stage on. */
  private readonly clipBox: THREE.LineSegments;
  private readonly light = new THREE.DirectionalLight(0xffffff, 1.6);
  /** The followed vertex: drawn on top of everything so it never hides behind its own mesh. */
  private readonly followMarker = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xff8a3d, depthTest: false }),
  );

  constructor(vm: WorldViewVM) {
    this.scene.background = new THREE.Color(0x0c0d11);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.5), this.light, this.light.target);

    for (const o of vm.objects) {
      const material = o.checker
        ? new THREE.MeshLambertMaterial({ map: checkerTexture(8, 12), side: THREE.DoubleSide })
        : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: o.id !== "sphere" });
      const mesh = new THREE.Mesh(toGeometry(o), material);
      mesh.matrixAutoUpdate = false;
      // Projective matrices (stages 4 on) break three.js's bounding-sphere culling, so never cull.
      mesh.frustumCulled = false;
      mesh.userData.objectId = o.id;
      this.scene.add(mesh);
      this.meshes.set(o.id, mesh);

      const outline = new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry, 1),
        new THREE.LineBasicMaterial({ color: 0xf5b942 }),
      );
      outline.matrixAutoUpdate = false;
      outline.frustumCulled = false;

      const dots = new THREE.Points(mesh.geometry, new THREE.PointsMaterial({ vertexColors: true, size: 7, sizeAttenuation: false }));
      const wire = new THREE.LineSegments(new THREE.WireframeGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: 0xd8dbe6, transparent: true, opacity: 0.7 }));
      for (const helper of [dots, wire]) {
        helper.matrixAutoUpdate = false;
        helper.frustumCulled = false;
        helper.visible = false;
        this.scene.add(helper);
      }
      this.dots.set(o.id, dots);
      this.wires.set(o.id, wire);
      outline.layers.set(HELPER_LAYER);
      this.scene.add(outline);
      this.outlines.set(o.id, outline);
    }

    for (const o of [this.overlayMesh, this.overlayDots]) {
      o.frustumCulled = false;
      o.renderOrder = 5;
      this.scene.add(o);
    }
    this.overlayDots.renderOrder = 11;
    this.buildGizmo();
    // World axes at the origin, so it is visible where the camera ends up in stage 2.
    const worldAxes = new THREE.AxesHelper(1.5);
    worldAxes.layers.set(HELPER_LAYER);
    this.followMarker.layers.set(HELPER_LAYER);
    this.followMarker.renderOrder = 10;
    this.scene.add(worldAxes, this.followMarker);
    this.frustumLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xf5b942, transparent: true, opacity: 0.85 }),
    );
    this.nearPlane = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: 0xf5b942, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.clipBox = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, dashSize: 0.25, gapSize: 0.15 }),
    );
    for (const helper of [this.frustumLines, this.nearPlane, this.clipBox]) {
      helper.layers.set(HELPER_LAYER);
      helper.frustumCulled = false;
      this.scene.add(helper);
    }
    this.update(vm);
  }

  /** Clickable meshes, for picking. */
  get pickables(): THREE.Object3D[] {
    // Hidden meshes (other draw calls) and meshes shown only as dots or edges are not clickable.
    return [...this.meshes.values()].filter((m) => m.visible);
  }

  update(vm: WorldViewVM): void {
    for (const o of vm.objects) {
      const m = toMatrix4(o.modelMatrix);
      const mesh = this.meshes.get(o.id)!;
      mesh.matrix.copy(m);
      mesh.matrixWorldNeedsUpdate = true;
      const outline = this.outlines.get(o.id)!;
      outline.matrix.copy(m);
      outline.matrixWorldNeedsUpdate = true;
      outline.visible = o.selected;
      // Objects outside the current draw call fade back, so the one being drawn stands out.
      const material = mesh.material as THREE.MeshLambertMaterial;
      const faded = o.opacity < 1;
      if (material.transparent !== faded) {
        material.transparent = faded;
        material.depthWrite = !faded;
        material.needsUpdate = true;
      }
      material.opacity = o.opacity;
      mesh.visible = o.opacity > 0 && o.style === "solid";
      for (const [helper, style] of [[this.dots.get(o.id)!, "points"], [this.wires.get(o.id)!, "wire"]] as const) {
        helper.matrix.copy(m);
        helper.matrixWorldNeedsUpdate = true;
        helper.visible = o.opacity > 0 && o.style === style;
      }
    }

    const ov = vm.overlay;
    this.overlayMesh.visible = !!ov && ov.triangles.length > 0;
    this.overlayDots.visible = !!ov && ov.dots.length > 0;
    if (ov) {
      const g = this.overlayMesh.geometry;
      g.setAttribute("position", new THREE.Float32BufferAttribute(ov.triangles.flatMap((t) => t.points.flat()), 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(ov.triangles.flatMap((t) => t.colors.flat()), 3));
      const mat = this.overlayMesh.material;
      mat.opacity = ov.opacity;
      mat.depthWrite = ov.opacity >= 1;
      this.overlayDots.geometry.setAttribute("position", new THREE.Float32BufferAttribute(ov.dots.flat(), 3));
    }
    this.gizmo.visible = vm.showCamera;
    this.frustumLines.visible = vm.showFrustum;
    // In clip space the filled near plane would cover the box's front face and hide the meshes.
    this.nearPlane.visible = vm.showFrustum && vm.clipBoxEdges.length === 0;
    this.clipBox.visible = vm.clipBoxEdges.length > 0;
    if (this.clipBox.visible) {
      this.clipBox.geometry.setAttribute("position", new THREE.Float32BufferAttribute(vm.clipBoxEdges.flatMap(([a, b]) => [...a, ...b]), 3));
      this.clipBox.computeLineDistances();
    }

    this.gizmo.matrix.copy(toMatrix4(vm.camera.worldMatrix));
    this.gizmo.matrixWorldNeedsUpdate = true;

    this.frustumLines.geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(vm.frustumEdges.flatMap(([a, b]) => [...a, ...b]), 3),
    );
    const n = vm.nearPlane;
    this.nearPlane.geometry.setAttribute("position", new THREE.Float32BufferAttribute([...n[0], ...n[1], ...n[2], ...n[0], ...n[2], ...n[3]], 3));

    this.followMarker.visible = vm.followed !== null;
    if (vm.followed) this.followMarker.position.set(...vm.followed);

    const d = vm.light.direction;
    this.light.position.set(-d[0] * 10, -d[1] * 10, -d[2] * 10);
    this.light.target.position.set(0, 0, 0);
  }

  /** A small camera body with its lens pointing down the camera's -Z axis, plus local axes. */
  private buildGizmo(): void {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.36, 0.42),
      new THREE.MeshLambertMaterial({ color: 0x9aa3c2 }),
    );
    body.position.z = 0.21;
    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.14, 0.18, 16),
      new THREE.MeshLambertMaterial({ color: 0xf5b942 }),
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.z = -0.07;
    const axes = new THREE.AxesHelper(0.8);
    this.gizmo.add(body, lens, axes);
    this.gizmo.matrixAutoUpdate = false;
    this.gizmo.traverse((o) => o.layers.set(HELPER_LAYER));
    this.scene.add(this.gizmo);
  }
}
