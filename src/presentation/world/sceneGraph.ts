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
  private readonly overlayEdges = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0xe6e8ef, transparent: true, opacity: 0.7, depthTest: false }),
  );
  private readonly overlayDots = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ color: 0xf5b942, size: 9, sizeAttenuation: false, depthTest: false }),
  );
  private readonly gizmo = new THREE.Group();
  private readonly frustumLines: THREE.LineSegments;
  private readonly nearPlane: THREE.Mesh;
  /** The pixel grid the box becomes at the viewport stage, with pixels drawn on it later. */
  private readonly screenGrid = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12 }),
  );
  private readonly screenPixels = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true }),
  );
  private screenKey = "";
  /** The −1..1 clip box, shown from the Projection stage on. */
  private readonly clipBox: THREE.LineSegments;
  private readonly light = new THREE.DirectionalLight(0xffffff, 1.6);
  /** World axes at the origin (shrunk with the marker when the view moves in on the −1..1 box). */
  private readonly worldAxes = new THREE.AxesHelper(1.5);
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
      const wire = new THREE.LineSegments(new THREE.WireframeGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: 0xf2f4fa, transparent: true, opacity: 0.85 }));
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

    for (const o of [this.overlayMesh, this.overlayEdges, this.overlayDots]) {
      o.frustumCulled = false;
      o.renderOrder = 5;
      this.scene.add(o);
    }
    this.overlayDots.renderOrder = 11;
    this.overlayEdges.renderOrder = 10;
    for (const o of [this.screenGrid, this.screenPixels]) {
      o.frustumCulled = false;
      o.layers.set(HELPER_LAYER);
      this.scene.add(o);
    }
    this.buildGizmo();
    // World axes at the origin, so it is visible where the camera ends up in stage 2.
    const worldAxes = this.worldAxes;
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
      const dots = this.dots.get(o.id)!;
      const wire = this.wires.get(o.id)!;
      for (const helper of [dots, wire]) {
        helper.matrix.copy(m);
        helper.matrixWorldNeedsUpdate = true;
      }
      dots.visible = o.opacity > 0 && o.style === "points";
      // With the vertices, the wireframe shows which mesh they belong to: strong enough to read
      // the shape, a little under the dots so they still stand out.
      wire.visible = o.opacity > 0 && (o.style === "wire" || o.style === "points");
      (wire.material as THREE.LineBasicMaterial).opacity = o.style === "points" ? 0.75 : 0.85;
    }

    this.updateScreen(vm);

    const ov = vm.overlay;
    this.overlayMesh.visible = !!ov && ov.triangles.length > 0;
    this.overlayDots.visible = !!ov && ov.dots.length > 0;
    this.overlayEdges.visible = !!ov && ov.edges.length > 0;
    if (ov) {
      const g = this.overlayMesh.geometry;
      g.setAttribute("position", new THREE.Float32BufferAttribute(ov.triangles.flatMap((t) => t.points.flat()), 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(ov.triangles.flatMap((t) => t.colors.flat()), 3));
      const mat = this.overlayMesh.material;
      mat.opacity = ov.opacity;
      mat.depthWrite = ov.opacity >= 1;
      this.overlayDots.geometry.setAttribute("position", new THREE.Float32BufferAttribute(ov.dots.flat(), 3));
      this.overlayEdges.geometry.setAttribute("position", new THREE.Float32BufferAttribute(ov.edges.flatMap(([a, b]) => [...a, ...b]), 3));
    }
    this.gizmo.visible = vm.showCamera;
    this.frustumLines.visible = vm.showFrustum;
    // In clip space the filled near plane would cover the box's front face and hide the meshes.
    this.nearPlane.visible = vm.showFrustum && vm.showCamera; // not in clip space, where the frustum is the box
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
    // The view moves about 4× closer to the −1..1 box, so shrink the marker and axes to match.
    this.followMarker.scale.setScalar(1 - 0.7 * vm.focus);
    this.worldAxes.scale.setScalar(1 - 0.5 * vm.focus);

    const d = vm.light.direction;
    this.light.position.set(-d[0] * 10, -d[1] * 10, -d[2] * 10);
    this.light.target.position.set(0, 0, 0);
  }

  private updateScreen(vm: WorldViewVM): void {
    const sc = vm.screen;
    this.screenGrid.visible = this.screenPixels.visible = !!sc;
    if (!sc) return;
    const key = `${sc.width}x${sc.height}:${sc.halfX}:${sc.halfY}:${sc.z}`;
    if (key !== this.screenKey) {
      this.screenKey = key;
      const pts: number[] = [];
      const x = (i: number) => -sc.halfX + (2 * sc.halfX * i) / sc.width;
      const y = (j: number) => sc.halfY - (2 * sc.halfY * j) / sc.height;
      for (let i = 0; i <= sc.width; i++) pts.push(x(i), sc.halfY, sc.z, x(i), -sc.halfY, sc.z);
      for (let j = 0; j <= sc.height; j++) pts.push(-sc.halfX, y(j), sc.z, sc.halfX, y(j), sc.z);
      this.screenGrid.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      this.screenPixels.position.set(0, 0, sc.z - 0.01);
      this.screenPixels.scale.set(2 * sc.halfX, 2 * sc.halfY, 1);
    }
    (this.screenGrid.material as THREE.LineBasicMaterial).opacity = 0.18 * sc.amount;
    const mat = this.screenPixels.material as THREE.MeshBasicMaterial;
    mat.opacity = sc.amount;
    this.screenPixels.visible = sc.rgba !== null;
    if (sc.rgba && mat.userData.rgba !== sc.rgba) {
      mat.userData.rgba = sc.rgba;
      // DataTexture rows start at the bottom; ours start at the top.
      const rows: number[] = [];
      for (let j = sc.height - 1; j >= 0; j--) rows.push(...sc.rgba.slice(j * sc.width * 4, (j + 1) * sc.width * 4));
      const tex = new THREE.DataTexture(new Uint8Array(rows), sc.width, sc.height);
      tex.magFilter = THREE.NearestFilter;
      tex.needsUpdate = true;
      mat.map?.dispose();
      mat.map = tex;
      mat.needsUpdate = true;
    }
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
