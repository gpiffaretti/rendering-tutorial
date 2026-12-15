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
