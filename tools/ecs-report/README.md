# Yacht Club behavior report

The report uses only independent synthetic examples and public repository source.
It is separate from household product navigation and the private live deployment.

Rebuild the self-contained HTML (embedded fonts, font licenses, StyleX CSS and
repository behavior bundle):

```sh
node tools/ecs-report/build.mjs
```

Open `docs/engineering/reports/ecs-library.html` in a browser, or serve the report
through the existing shared Portless proxy:

```sh
node_modules/.bin/portless run --name yacht-behavior-report node tools/ecs-report/serve.mjs
```

The server serves only the report, never the workspace. It uses Portless's
allocated `PORT`. No app database, authenticated session or inference is used.
The build creates a temporary directory and removes it after collecting the
output. No dependencies or browser binaries are installed.

The examples run the actual selection scope, React selection adapter, chart
inspection scope, demand scheduler and shared Bento. Counters show observed
notifications, draws or commits; they are not comparative performance scores.
The BTC example runs the application's Koota + TypeGPU/Slug chart with synthetic
candles and a DOM/SVG fallback. Earlier kernel examples use SVG and DOM adapters.
The report does not establish comparative GPU performance.

The report's source and dated test evidence are in
`docs/engineering/ECS-LIBRARY-ASSESSMENT.md`. Regenerate the HTML after editing it.

For a development StrictMode setup/cleanup probe, build with
`YACHT_BEHAVIOR_REACT_MODE=development node tools/ecs-report/build.mjs`, reload and
exercise the React examples. Rebuild without that variable before leaving the
artifact to the user. The normal report uses production React. Both build paths
remove temporary output on success or failure.

The launch page is generated from `launch-hero.html`, `launch.css` and the
compile-checked examples in `launch-usage.md` / `launch-usage.tsx`. The long audit
is collapsed behind Engineering notes; chapter deep links expand it. The hero's
three DOM controls share a real Koota target, rather than simulating selection.
The React lifecycle probe covers Activity, scope replacement and caller-owned
world teardown; use Check entities after each interaction to sample settled counts.

The annotation editor demonstrates an app-defined trait through committed channels,
without importing financial types. Static SSR acceptance is repeatable with
`node --experimental-strip-types tools/ecs-report/ssr-check.mjs`; it opens no listener.
Hydration, HMR and physical-device timing remain separate release checks.

The `#live` component lab is a private authoring experiment in
`selection-archetype.tsx` and `component-lab.tsx`. The family component (`<Note>`) owns an existing
selection scope, Item supplies logical identity without DOM, and role adapters
reuse Yacht Club Button and Surface. Cards, table, inspector and a dynamically
mounted map coordinate through the same target. It is selection-only: the schema
field documents the existing traits, not a generic archetype compiler or a new
public export. Browser acceptance covers pinned selection across map remounts,
card layout changes, Escape, system-theme changes and phone/tablet reflow.

The `#composition` explorer displays compiled source for the experimental public
`behavior`, `component`, and `compose` API. Declaration keys name callable child
components. Canonical traits identify state and queries; logical IDs join
representations within one owner. The explorer's tabs support keyboard navigation
and the shared code-copy control.

The BTC composition declares shared data with canonical `input<T>()` markers,
receives it once on the owner, and provides an authored default arrangement.
Its finished view uses self-closing JSX. Explicit children replace the default
layout; child props override shared inputs. Ordinary bound views receive stable
identities automatically; candle rows and shortcuts still use timestamp IDs to
join the same logical candle. Source excerpts come from the running demo rather
than a separate proposed API.
