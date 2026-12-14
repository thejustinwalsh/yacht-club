# Vector rendering contract

Yacht Club will complete the settled multicolor SVG/vector layer with pmndrs
Glyph's Slug shaders, TypeGPU, and Koota presentation state. This is an
implementation plan for the chosen direction, not a renderer-selection spike.
Text, labels, amounts, axes, legends, tooltips, and accessible data tables stay
in the DOM.

## Evidence and current boundary

The freshest local Glyph checkout at `/Users/tjw/Developer/text` and the
`glyph-wt` worktrees show these usable foundations:

- Glyph's `/typegpu` surface has retained handles, caller-owned render passes,
  immutable bind-group views, and TypeGPU shader callbacks. Its current direct
  API is documented around text/glyph handles, including Slug icon fonts.
- The local TypeGPU hello-world renders Slug icon-font content. Glyph's
  renderer-neutral TypeGPU Slug implementation already contains analytic
  quadratic coverage, screen-space antialiasing, curve/band/reference accessors,
  and bounded band traversal.
- Glyph's current high-level TypeGPU API does not yet expose a generalized SVG
  importer, ordered SVG layers, SVG paint servers, clipping, stroke expansion,
  or chart picking. Those are real implementation increments, not assumed
  capabilities.

Slughorn is the useful composition reference: it accepts vector inputs from
NanoSVG and other backends, keeps layered composite shapes, and demonstrates
per-layer transforms, gradients, and masks. Its own roadmap still calls out
incomplete SVG stroke/text work and fuller compositing, so Yacht Club must not
claim complete SVG parity merely by adopting its scene model. See the primary
[Slughorn overview](https://slughorn.io/) and its
[feature status](https://github.com/AlphaPixel/slughorn/blob/main/README.md).
Glyph's public TypeGPU integration and its caller-owned pass boundary are
described in the [Glyph TypeGPU example](https://github.com/pmndrs/glyph/blob/main/apps/typegpu-hello-world/README.md).

## Scene contract

`packages/charts/vector-scene.ts` provides a deliberately small retained scene
input. A scene is an ordered list of stable-ID paths. Each path references a
future Slug-lowered resource, one paint, and one affine transform. It does not
parse SVG, allocate GPU buffers, import Glyph, create a Koota world, or submit a
draw.

```ts
const scene = createVectorScene([
  {
    id: "savings-ribbon",
    geometry: {
      resourceId: "allocation/savings",
      curveRevision: 4,
      bandRevision: 2,
    },
    paint: { kind: "solid", color: [0.39, 0.21, 0.84, 1] },
    transform: [1, 0, 0, 1, 0, 0],
  },
]);

const snapshot = scene.replace(nextPaths);
const presentation = vectorScenePresentation(snapshot);
```

The arrays determine draw order; array indexes are never identities. IDs stay
stable across paint, transform, and geometry updates. `replace()` returns the
same snapshot reference when nothing changed. The result is suitable for a
Koota presentation trait: the Koota system stores the latest revision and
dirty payload, while the renderer system owns the TypeGPU resources.

### Dirty update rules

| Change | Scene dirty field | TypeGPU work |
| --- | --- | --- |
| Paint color, opacity, or gradient values | `paintIds` | Update paint/uniform or paint-buffer data; preserve curves and bands. |
| Affine transform | `transformIds` | Update instance transform/uniform data; preserve curves, bands, and paint. |
| Curve coordinate/resource update | `geometryIds` | Upload changed curve resource ranges. |
| Curve deformation changes band membership, crossings, or references | `geometryIds`, `bandRebuildIds` | Rebuild/upload band headers and references before drawing. |
| Added, removed, or reordered paths | `removedIds`, `orderChanged` | Release removed resources and rebuild only the ordered draw schedule. |

`bandRevision` is explicit because a deformation that changes curve placement
without changing the curve resource's layout is not automatically safe for the
Slug band index. The SVG lowering layer must increment it whenever traversal
bands or references no longer match the curves. Shader-only motion belongs in a
transform or a carefully bounded shader input, never in a fabricated geometry
revision.

## Integration milestones

1. **Slug resource adapter:** add a TypeGPU renderer-owned resource cache that
   translates an accepted Slug lowering result into curve, band-header, and
   reference resources. Prove an existing multicolor icon with ordered solid
   paths. Keep an SVG/DOM fallback and DOM labels.
2. **Paint and transforms:** bind solid, linear-gradient, and radial-gradient
   paint data separately from geometry. Connect finite Koota selection/arrival
   transitions to transform or paint uniforms; no React frame updates.
3. **SVG lowering:** parse only declared supported SVG path commands and
   transforms, normalize curves to the Slug input, and reject unsupported input
   with a visible fallback. Add fill rules, then limited stroke-to-path handling.
4. **Composition:** implement ordered layer groups and clipping/masks with an
   explicit offscreen/pass budget. Do not silently flatten unsupported blend
   modes. Add chart picking from stable IDs to the existing semantic selection
   scope.
5. **Chart integration:** feed Allocation Flow and later convergence/spending
   marks from exact chart geometry into vector paths. The accessible table and
   DOM labels remain the source for textual inspection.
6. **Device evidence:** profile upload ranges, draw counts, GPU time, memory,
   and antialiasing at desktop, iPad, and phone sizes. Exercise theme changes,
   reduced motion, hiding during animation, device loss, and selection changes.

## Lifecycle and scheduling

Koota owns each surface's latest scene revision, current/target presentation
values, visibility, selection, and finite transition state. A renderer system
compares its accepted revision with the Koota snapshot, applies only the dirty
class above, and invalidates the shared demand scheduler. It never writes
financial values back to domain data.

The common scheduler coalesces updates. Hidden, off-route, zero-size, or
background-tab surfaces ingest the latest scene revision but do not allocate,
upload, or draw. Re-entry prepares only the latest revision, draws once, and
may use a short finite entrance transition. It releases surface-private GPU
resources on unmount/logout/device loss. Once no visible surface has dirty work
or an active transition, it schedules zero animation frames.

This contract deliberately leaves renderer submission, SVG parsing, clipping,
stroke expansion, picking implementation, and Slug resource ownership to the
subsequent TypeGPU integration milestone.

## Implemented analytic allocation slice

`vector-path.ts` lowers typed M/L/Q/C/Z commands to quadratic curves with exact
bounds and conservative cubic approximation error. `slug-vector-renderer.ts`
uses the vendored, pinned Glyph TypeGPU Slug coverage core (MIT notices and
provenance under `vendor/glyph-slug`) for ordered colored paths and two-stop
linear gradients. Allocation Flow now feeds that renderer rather than a
triangle approximation; the saved household plan reuses it with Koota selection.

The initial bounded adapter traverses at most 512 curves per path directly.
Curve buffers survive paint-only changes. It is not yet the full band-accelerated
SVG pipeline: string parsing, affine instances, arbitrary paint stops, radial
paints, even-odd controls, stroke expansion and clipping remain open. Those
requirements are retained, not silently represented as supported features.
Browser checks require `typegpu-slug` to draw, exercise responsive selection,
and retain the SVG fallback for unsupported/lost devices. This does not prove
real iPad GPU performance or generalized SVG conformance.
