import { cross, dot, sub } from "../math/vec";
import type { AssembledTriangle, ShadedVertex } from "./types";

/**
 * Stage 5, primitive assembly: read the index buffer three at a time and connect those
 * vertices into triangles. Then cull: a triangle whose back faces the camera can never be
 * seen on a closed object, so the GPU skips it.
 *
 * Facing is decided in eye space, where the camera sits at the origin: the triangle's
 * normal (from its counter-clockwise winding) must point back toward the camera. This gives
 * the same answer as checking the winding on screen, but also works for triangles that
 * reach behind the camera, before clipping has run.
 */
export const assemble = (
  objectId: string,
  indices: readonly number[],
  vertices: readonly ShadedVertex[],
  firstId: number,
  cullBackFaces = true,
): AssembledTriangle[] => {
  const out: AssembledTriangle[] = [];
  for (let t = 0; t * 3 < indices.length; t++) {
    const tri = [indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2]] as const;
    const [a, b, c] = tri.map((i) => vertices[i].eye);
    const normal = cross(sub(b, a), sub(c, a));
    // `a` is also the direction from the camera to the triangle; front faces point against it.
    const facing = dot(normal, a) < 0 ? "front" : "back";
    out.push({ id: firstId + t, objectId, index: t, vertices: tri, facing, culled: cullBackFaces && facing === "back" });
  }
  return out;
};
