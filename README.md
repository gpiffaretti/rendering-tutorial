# From 3D scene to 2D frame

An interactive tutorial that walks through every step a GPU takes to turn a small 3D scene into a single 2D frame, with real numbers at each step.

## Running it

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (maths cross-checked against three.js, layer rules)
npm run lint       # includes the layer-boundary rule
npm run build      # type-checks, then builds to dist/
```

## Deploying

Every push to `main` builds the app and publishes it to GitHub Pages (`.github/workflows/deploy.yml`). One-time setup: in the repo's **Settings → Pages**, set **Source** to **GitHub Actions**. The Vite `base` is relative (`./`), so the build works under `https://<user>.github.io/rendering-tutorial/` without changes.

## Architecture

The code is split into four layers, and dependencies only point downward. ESLint's `no-restricted-imports` enforces this (see `eslint.config.js`), and `src/core/layers.test.ts` proves the rule fires. The lower layers are also type-checked without DOM types (`tsconfig.domain.json`).

| Layer | Folder | Contains | May import |
| --- | --- | --- | --- |
| Core | `src/core`, `src/content` | Scene data, vector and matrix maths, the CPU teaching pipeline (`src/core/pipeline`) and its `trace`, stage list, stage text | Nothing app-specific: no three.js, no DOM, no UI framework |
| Journey | `src/journey` | Tutorial state and actions: current stage, scrub and playback, mode, selection, camera settings, object changes | Core |
| View models | `src/viewmodels` | Pure functions turning scene + journey state into "what to show" | Core, Journey |
| Presentation | `src/presentation` | three.js views, panels, layout. Reads view models, calls journey actions | Everything |

The pipeline's conventions: matrices are column-major (same as WebGL and three.js), and `src/core/math/mat4.test.ts` checks the Model, View and Projection matrices against three.js's own. Screen pixels count from the top-left corner (row 0 at the top), pixel centres sit at `+0.5`, depth runs 0 (near) to 1 (far), the rasterizer uses the top-left fill rule, and back faces are culled in eye space before clipping. `src/core/pipeline/pipeline.test.ts` checks every stage against three.js, including a raycast through each pixel centre that must hit the same object our depth test kept.

The two main panels are called **The big picture** on screen (the "world view" in the code and in the notes below) and **Under the hood** (the "stage view").

## Milestones

1. **Skeleton** (done): project setup, scene definition, world view with orbit controls, camera gizmo and frustum, camera preview, stage timeline shell.
2. **Teaching pipeline, maths only** (done): every stage from vertex shader to final frame computed on the CPU in `src/core/pipeline`, `runPipeline` keeps every intermediate result, tests cross-check it against three.js. A "Debug: CPU pipeline trace" drawer under the stage view shows the CPU frame and per-stage counts.
3. **Vertical slice** (done): the stage view draws a basic 2D picture for every stage, 0 to 11, from the trace (`src/viewmodels/stagePicture.ts` describes the shapes, `src/presentation/stage/stageCanvas.ts` draws them), with short placeholder text per stage. Stage 11 shows the CPU frame beside the GPU render.
4. **Transformations chapter polished** (done): stages 1 to 3 animate with a play button and scrub slider. Each in-between picture comes from a real blended matrix (`src/core/transitions.ts`): the Model matrix scales, then rotates, then translates; the View matrix slides the camera to the origin, then turns it (quaternion slerp); the Projection matrix blends from a depth flip into P. The world view follows along (camera space in stages 2 and 3). A live matrix inspector (stages 1 to 4) explains each group of cells on hover and has sliders to change an object.
**Draw calls** (after milestone 4): the journey now follows the renderer's real structure. Stage 0 shows the whole scene; stages 1 to 12 run once per draw call (one per object, in scene order), on that object's mesh only, and end with its pixels written into the shared framebuffer; stage 13 is the finished frame. The pipeline uses an early depth test, as real GPUs do when they can: each fragment is tested against the depth buffer (stage 11) before the fragment shader runs (stage 12), so hidden fragments are never shaded (`Trace.shaded` holds null for them). The world view shows rejected fragments in red. `runPipeline` records each draw call's slice of the trace and the framebuffer before and after it (`Trace.drawCalls`). Next and Back walk the loop. The top bar is one rail: the scene, one step per draw call, the final frame, with the current draw call opened in place to hold its pipeline stages, then Back and Next. A small copy of the frame filling in sits in the corner of the world view. The world view takes the full height on the left and is the main picture: in the Draw call stage it shows the mesh alone in model space, and during a draw call it shows only that draw call's mesh (other objects are hidden): as vertex dots through the vertex shader stages, joined into triangles at assembly (culled ones as bare edges), and cut to the box at clipping (new vertices marked); from the Projection stage to clipping it shows clip space as x, y and z with w set aside (the frustum straightened into a 45° pyramid), the Perspective divide stage squashes that pyramid into the −1..1 box (at its true size, with the view then zooming in on it), and later stages stay in that box; the stage view and its explanation sit on the right. The matrix inspector, vertex list, camera and debug panels were removed from the page to cut noise (their view models remain). The follow-a-vertex feature (orange marker, click to follow) was removed.

5. Pixels chapter polished.
6. Content and polish.
7. Extras.
