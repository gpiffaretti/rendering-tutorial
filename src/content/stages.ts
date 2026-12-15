import type { StageId } from "../core/stages";

/**
 * Explanation text for each stage, kept out of components so a new UX can reuse it.
 * Stages 6 to 12 hold short text for now; final wording comes in milestone 6.
 */
export const stageText: Record<StageId, { summary: string; body: string[] }> = {
  scene: {
    summary: "Everything starts as a scene: a few objects and a camera.",
    body: [
      "Each object is stored as a mesh, a list of vertices (corner points) and a list of triangles that connect them, plus where to put it: a position, a rotation and a size. The vertices are measured from the object's own origin: this is called model space.",
      "The GPU cannot draw a whole scene at once. The CPU walks the scene and issues one draw call per object. Each draw call runs the whole pipeline on one mesh, and writes its pixels into the same picture, the framebuffer. The next stages follow one draw call at a time.",
      "Drag to orbit, scroll to zoom. Click a corner to follow that vertex through every space.",
    ],
  },
  drawCall: {
    summary: "A draw call: the CPU asks the GPU to draw one mesh.",
    body: [
      "The CPU points the GPU at the object's vertex buffer and index buffer, which sit in GPU memory in model space and never change. It also sets the uniforms: the object's Model matrix, and the camera's View and Projection matrices, which are the same for every draw call.",
      "Then it says \"draw these triangles\". From here until its pixels are written, everything happens to this one object.",
      "The world view shows the mesh the way the GPU receives it: in model space, around its own origin, with no other objects and no camera. Until primitive assembly it is only a list of vertices, so the world view shows them as dots. During a draw call the other objects are hidden: the GPU only ever sees this one mesh.",
      "Use the draw calls in the top bar to jump between them, or skip ahead to the next one.",
    ],
  },
  model: {
    summary: "The Model matrix places this object in the shared world.",
    body: [
      "Every vertex of the object is multiplied by its Model matrix, which scales, rotates and then moves it. Afterwards it is in world space, the coordinates every object shares.",
      "In reality this happens inside the vertex shader, together with View and Projection (stage 5), and the world-space positions are never stored. We pull the three matrices apart here so you can watch each one.",
      "Drag the progress slider to watch the three steps one at a time.",
    ],
  },
  view: {
    summary: "The View matrix moves the world so the camera sits at the origin.",
    body: [
      "Instead of moving the camera, we move everything else the opposite way. Afterwards the camera is at (0, 0, 0) looking down −Z, which makes the next steps much simpler.",
      "It happens in two moves: slide so the camera reaches the origin, then turn around the origin until the camera looks straight ahead. Every draw call uses the same View matrix.",
    ],
  },
  projection: {
    summary: "The Projection matrix gets the frustum ready to fit into a box of unit size: −1 to 1 on every axis.",
    body: [
      "The frustum is the slice of the world the camera can see: a pyramid with its tip cut off, narrow at the near plane and wide at the far plane. The goal is a simple box, the same for every camera, with the near plane on one face and the far plane on the opposite one. Anything inside the frustum should end up inside the box.",
      "A matrix can only stretch, turn and shift, and turning a pyramid into a box means shrinking the far end more than the near end. So the matrix does the part it can: it stretches x and y so the frustum's sides slope at exactly 45° (x = ±w, y = ±w), remaps depth so the near plane sits at z = −near and the far plane at z = +far, and stores each point's distance ahead in a fourth number, w. The shrinking comes later, when the GPU divides by w (stage 8).",
      "Play it in the world view, which draws x, y and z as they are and sets w aside: the frustum straightens into a 45° pyramid, still with its tip at the camera, and nothing shrinks with distance yet. In the x-against-w picture, watch the orange vertex's w grow from 1 to its distance from the camera.",
    ],
  },
  vertexShader: {
    summary: "Stages 2 to 4 are really one line of the vertex shader.",
    body: [
      "The GPU runs the vertex shader once per vertex, many vertices at the same time: gl_Position = P · V · M · position. Model, View and Projection are multiplied into one matrix, so each vertex goes from model space to clip space in a single step.",
      "The shader also passes along extra values, like colour and normal, for later stages to use.",
    ],
  },
  assembly: {
    summary: "Vertices are joined into triangles, and back-facing ones are dropped.",
    body: [
      "The index buffer says which three vertices make each triangle. A triangle whose front side points away from the camera can never be seen, so it is culled.",
      "In the world view the dots are now joined into triangles: filled ones are kept, bare edges are the culled back faces.",
    ],
  },
  clipping: {
    summary: "Triangles outside the view are thrown away; ones crossing its edge are cut.",
    body: [
      "Clipping happens in clip space, before dividing by w, because a point behind the camera has a negative w and dividing by it would flip the point to the wrong side. The view's edges are simple here: the pyramid's sides are the planes x = ±w and y = ±w, and its ends are z = ±w. Cutting a triangle creates new vertices exactly on those planes.",
      "In the world view, the culled triangles are gone. The filled triangles are what is left inside the pyramid, the yellow dots are the new vertices, and the edges sticking out are the parts that were cut away.",
    ],
  },
  divide: {
    summary: "Dividing by w squashes the 45° pyramid into the −1..1 box: this is where far things get smaller.",
    body: [
      "x, y and z are divided by w, the distance ahead. Far points have a big w, so they shrink a lot; near points barely change. The pyramid's wide far end comes in to match its narrow near end, and everything visible now fits in a cube from −1 to 1: normalized device coordinates (NDC).",
      "Play it in the world view: first the pyramid squashes into the dashed box, and the mesh squashes with it, then the view zooms in on the box, which is drawn at its true size, 2 units across. Depth bunches up towards the far side.",
    ],
  },
  viewport: {
    summary: "The −1..1 square is stretched over the frame's pixels.",
    body: [
      "x and y become pixel positions, counted from the top-left corner. z is kept as depth, from 0 at the near plane to 1 at the far plane.",
      "Play it in the world view: the −1..1 box stretches to the frame's 128×96 shape and becomes a grid of pixels. Depth is still there, drawn as a thin slab, so the depth test can use it later.",
    ],
  },
  rasterize: {
    summary: "Each triangle is turned into the pixels it covers: fragments.",
    body: [
      "A pixel belongs to a triangle when its centre is inside it. For every covered pixel, the rasterizer also works out how close it is to each corner (barycentric weights).",
      "In the world view, the covered pixels light up on the grid under the triangles' wireframe. Earlier draw calls' pixels are dimmed.",
    ],
  },
  depthTest: {
    summary: "Before any shading, each fragment is checked against the depth buffer, and hidden ones are thrown away.",
    body: [
      "The depth buffer holds, for every pixel, the depth of the nearest thing drawn there so far. A fragment that is nearer passes: its depth is written straight away, and it goes on to the fragment shader. A fragment behind something an earlier draw call (or this one) already put there is rejected, and is never shaded at all.",
      "In the world view, the fragments that pass keep the object's colour and the rejected ones turn red. Earlier draw calls' pixels are dimmed.",
      "The textbook order (and the OpenGL spec) is shade first, then test. Real GPUs run this early depth test whenever the shader can't change the result, which saves shading pixels nobody will see.",
    ],
  },
  fragment: {
    summary: "The fragment shader colours each fragment that survived the depth test, and the colour is written.",
    body: [
      "Colours, normals and texture coordinates are blended from the triangle's corners, then the shader computes the colour, and it goes into the framebuffer. Only the survivors are shaded: the rejected fragments cost nothing here.",
      "This is where the draw call ends: the grid in the world view now shows the framebuffer after it. Press Next to start the next draw call, which draws over this framebuffer.",
    ],
  },
  final: {
    summary: "The finished frame, built up one draw call at a time.",
    body: [
      "After the last draw call, the framebuffer holds the finished picture, and it goes to the screen. The GPU does exactly these steps, millions of times faster and at a much higher resolution.",
    ],
  },
};
