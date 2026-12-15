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
| Journey | `src/journey` | Tutorial state and actions: current stage, scrub, mode, selection, camera settings | Core |
| View models | `src/viewmodels` | Pure functions turning scene + journey state into "what to show" | Core, Journey |
| Presentation | `src/presentation` | three.js views, panels, layout. Reads view models, calls journey actions | Everything |

The pipeline's conventions: matrices are column-major (same as WebGL and three.js), and `src/core/math/mat4.test.ts` checks the Model, View and Projection matrices against three.js's own. Screen pixels count from the top-left corner (row 0 at the top), pixel centres sit at `+0.5`, depth runs 0 (near) to 1 (far), the rasterizer uses the top-left fill rule, and back faces are culled in eye space before clipping. `src/core/pipeline/pipeline.test.ts` checks every stage against three.js, including a raycast through each pixel centre that must hit the same object our depth test kept.

## Milestones

1. **Skeleton** (done): project setup, scene definition, world view with orbit controls, camera gizmo and frustum, camera preview, stage timeline shell.
2. **Teaching pipeline, maths only** (done): every stage from vertex shader to final frame computed on the CPU in `src/core/pipeline`, `runPipeline` keeps every intermediate result, tests cross-check it against three.js. A "Debug: CPU pipeline trace" drawer under the stage view shows the CPU frame and per-stage counts.
3. **Vertical slice** (done): the stage view draws a basic 2D picture for every stage, 0 to 11, from the trace (`src/viewmodels/stagePicture.ts` describes the shapes, `src/presentation/stage/stageCanvas.ts` draws them), with short placeholder text per stage. Stage 11 shows the CPU frame beside the GPU render.
4. Transformations chapter polished.
5. Pixels chapter polished.
6. Content and polish.
7. Extras.
