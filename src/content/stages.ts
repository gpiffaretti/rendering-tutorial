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
    summary: "The Projection matrix fits the camera's frustum into a box of unit size: −1 to 1 on every axis.",
    body: [
      "The frustum is the slice of the world the camera can see: a pyramid with its tip cut off, narrow at the near plane and wide at the far plane. The Projection matrix reshapes it into a simple box, the same for every camera: the near plane lands on one face, the far plane on the opposite one, and the sides become straight walls. Anything inside the frustum ends up inside the box.",
      "To make a pyramid into a box, the far end has to shrink more than the near end. A matrix can't divide, so it gives each point a fourth number, w, its distance in front of the camera, and the GPU divides by w later (stage 8). That division is what shrinks far things, and why a point counts as inside when x, y and z all lie between −w and w.",
      "Play it in the world view: first the frustum squashes into the box and the mesh squashes with it, then the view zooms in on the box, which is drawn at its true size, 2 units across. Depth bunches up towards the far side. In the x-against-w picture, watch the orange vertex's w grow from 1 to its distance from the camera.",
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
      "Clipping happens before dividing by w, because points behind the camera would flip over. Cutting a triangle creates new vertices exactly on the edge of the view.",
      "In the world view, the culled triangles are gone. The filled triangles are what is left inside the box, the yellow dots are the new vertices, and the edges sticking out of the box are the parts that were cut away.",
    ],
  },
  divide: {
    summary: "Dividing by w makes far things smaller.",
    body: [
      "x, y and z are divided by w, the distance ahead. Everything visible now fits in a cube from −1 to 1: normalized device coordinates (NDC).",
      "You have already seen this happen: the world view has shown everything after this division since stage 4, because clip space has four numbers per point and can't be drawn directly. So the picture doesn't change here. This is where the division really happens, after clipping (stage 7): it has to wait, because a point behind the camera has a negative w, and dividing by it would flip the point to the wrong side.",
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
