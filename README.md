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
| Core | `src/core`, `src/content` | Scene data, vector and matrix maths, stage list, stage text (later: the CPU teaching pipeline and `trace`) | Nothing app-specific: no three.js, no DOM, no UI framework |
| Journey | `src/journey` | Tutorial state and actions: current stage, scrub, mode, selection, camera settings | Core |
| View models | `src/viewmodels` | Pure functions turning scene + journey state into "what to show" | Core, Journey |
| Presentation | `src/presentation` | three.js views, panels, layout. Reads view models, calls journey actions | Everything |

Matrices are column-major (same as WebGL and three.js), and `src/core/math/mat4.test.ts` checks the Model, View and Projection matrices against three.js's own.

## Milestones

1. **Skeleton** (done): project setup, scene definition, world view with orbit controls, camera gizmo and frustum, camera preview, stage timeline shell.
2. Teaching pipeline, maths only.
3. Vertical slice: a basic picture for every stage.
4. Transformations chapter polished.
5. Pixels chapter polished.
6. Content and polish.
7. Extras.
