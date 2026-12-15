import type { StageId } from "../core/stages";

/**
 * Explanation text for each stage, kept out of components so a new UX can reuse it.
 * Stages 4 to 11 hold short placeholder text (milestone 3); final wording comes in milestone 6.
 */
export const stageText: Record<StageId, { summary: string; body: string[] }> = {
  scene: {
    summary: "Everything starts as lists of numbers.",
    body: [
      "Each object is stored as a list of vertices (corner points) and a list of triangles that connect them. A vertex is just x, y and z, measured from the object's own origin: this is called model space.",
      "On the left you see the scene from the outside, including the camera that will take the picture. The pyramid-shaped wireframe in front of the camera is its frustum: only what is inside it can end up in the final frame.",
      "Click an object to see its vertex list. Drag to orbit, scroll to zoom.",
    ],
  },
  model: {
    summary: "The Model matrix places each object in the shared world.",
    body: [
      "Every vertex is multiplied by its object's Model matrix, which scales, rotates and then moves it. After this, all objects use the same coordinates: world space.",
      "Objects are drawn one at a time, like a renderer's draw loop: each one appears at its own origin, then its Model matrix scales, turns and moves it into place. Drag the progress slider to step through them, and hover the matrix to see which numbers do what.",
    ],
  },
  view: {
    summary: "The View matrix moves the whole world so the camera sits at the origin.",
    body: [
      "Instead of moving the camera, we move everything else the opposite way. Afterwards the camera is at (0, 0, 0) looking down −Z, which makes the next steps much simpler.",
      "It happens in two moves: slide everything so the camera reaches the origin, then turn everything around the origin until the camera looks straight ahead. One View matrix is shared by every object.",
    ],
  },
  projection: {
    summary: "The Projection matrix turns the camera's view pyramid into clip space.",
    body: [
      "Points get a fourth number, w, which holds how far in front of the camera they are. A point is inside the view when x, y and z all lie between −w and w.",
      "Watch the followed vertex: its w grows from 1 to its distance from the camera. Dividing by w (stage 7) is what turns the frustum into a box and makes far things small.",
    ],
  },
  vertexShader: {
    summary: "Stages 1 to 3 are really one small program: the vertex shader.",
    body: [
      "The GPU runs it once per vertex: gl_Position = P · V · M · position. It also passes along extra values, like colour and normal, for later stages to use.",
    ],
  },
  assembly: {
    summary: "Vertices are joined into triangles, and back-facing ones are dropped.",
    body: [
      "The index buffer says which three vertices make each triangle. A triangle whose front side points away from the camera can never be seen, so it is culled.",
    ],
  },
  clipping: {
    summary: "Triangles outside the view are thrown away; ones crossing its edge are cut.",
    body: [
      "Clipping happens before dividing by w, because points behind the camera would flip over. Cutting a triangle creates new vertices exactly on the edge of the view.",
    ],
  },
  divide: {
    summary: "Dividing by w makes far things smaller.",
    body: [
      "x, y and z are divided by w, the distance ahead. Everything visible now fits in a cube from −1 to 1: normalized device coordinates (NDC).",
    ],
  },
  viewport: {
    summary: "The −1..1 square is stretched over the frame's pixels.",
    body: [
      "x and y become pixel positions, counted from the top-left corner. z is kept as depth, from 0 at the near plane to 1 at the far plane.",
    ],
  },
  rasterize: {
    summary: "Each triangle is turned into the pixels it covers: fragments.",
    body: [
      "A pixel belongs to a triangle when its centre is inside it. For every covered pixel, the rasterizer also works out how close it is to each corner (barycentric weights).",
    ],
  },
  fragment: {
    summary: "The fragment shader colours each fragment; the depth test keeps the nearest.",
    body: [
      "Colours, normals and depth are blended from the triangle's corners, then the shader computes the colour. If something nearer was already drawn at that pixel, the fragment is thrown away.",
    ],
  },
  final: {
    summary: "The finished frame: every pixel traced back to the vertices that made it.",
    body: [
      "This is what ends up on screen. The GPU does exactly these steps, millions of times faster and at a much higher resolution.",
    ],
  },
};
