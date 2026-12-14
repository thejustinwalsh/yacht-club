## The win we can demonstrate

Independent components declare canonical Koota traits. A parent declares its components and a query over their overlap. A bound child without an ID inherits its parent’s identity. An explicit ID names another entity in the same owner. A third representation joins through the same ID. Neither primitive needs a callback, subscription bridge, new Context, or knowledge of the derived interaction.

The live note composes selection, disclosure and preview on one identity; its lens uses a separately keyed identity. Each mounted view installs only its declared traits. The owner registers the full recipe’s systems, retains state when views unmount, and releases everything on disposal. IDs are owner-wide: derive a key such as `${id}/lens` for private state. Matching IDs deliberately share state. Queries currently match traits on one entity; they do not implement arbitrary joins across entities.

The owner registers one writer per trait, sorts derived dependencies, rejects cycles, commits derived state before notifying observers, and cleans up its scope. React subscribes to the component’s own traits through useSyncExternalStore. Native events still bubble; semantic routing chooses one input per owner.

## What TypeScript rejects

Wrong reducer and derived-result schemas, readonly primitive state mutation, undeclared reads with distinct schemas, missing standalone IDs, and wrong bound component props. Compile fixtures include expected failures, so silent acceptance fails verification.

Koota traits are structurally typed. Two different traits with the same record shape cannot be distinguished by TypeScript alone. Exact canonical identity, writer conflicts, undeclared runtime reads, and dependency cycles have runtime guards. This is a bounded contract, not proof that every invalid UI is impossible. Authors still own valid markup and applying bind.

## Fair comparison

| System | Existing strength | Where this proof adds something |
| --- | --- | --- |
| Zustand | Small stores, targeted selectors, framework-independent state | Component declarations carry trait requirements and derive cross-primitive interactions through queries; the owner handles registration and lifecycle |
| React Aria / Base UI | Accessible headless primitives and composition | Trait queries connect independent representations outside a DOM hierarchy; this does not replace their accessibility expertise |
| Zag | Explicit state machines and connected input props | A query composes independent trait schemas rather than expanding one machine for each combination |
| Effect | Typed requirements, results and error channels | Similar emphasis on declared contracts; different runtime purpose, and no claim of Effect-level typed failure handling |
| Indexed manual events | Direct, low-overhead control | The proof centralizes ownership, routing, derivation, snapshots and teardown rather than rebuilding those for each composition |

Primary references: [Zustand](https://zustand.docs.pmnd.rs/reference/apis/create-store.html), [React Aria](https://react-aria.adobe.com/ToggleButton/useToggleButton), [Base UI](https://base-ui.com/react/handbook/composition), [Zag](https://zagjs.com/overview/introduction), [Effect](https://effect.website/docs/v3/schema/introduction).

## Performance, without the sales pitch

The reproducible Node benchmark compares identical exclusive selection, expansion, derived preview, and three targeted observers per identity. It checks final states and notification counts. An indexed manual implementation is substantially faster. Our first full-query implementation was much slower; affected-entity queries removed that scaling error.

This is evidence for better composition and centralized invariants, not a faster-store claim. The benchmark excludes React rendering, layout, GPU work, browsers, and physical devices. Allocation numbers count explicit records; they are not heap measurements. Run `node tools/behavior-benchmark/composition.mjs` for current timings and methodology.

## Scope of this pass

The composition API is experimental and exported separately. Yacht Club’s Approved agents token disclosure now uses the public authoring API through `BehaviorDisclosure`. The report renders that exact component with synthetic content and verifies open/close, paired ARIA IDs, and a nested action that leaves the panel open. Credential loading, permissions and revocation stay in the existing application services. This is a bounded adoption, not a production-wide migration.

The actual production BTC `MarketSeries` now uses `component` / `compose`: Plot, Readout and CandleTable reuse one canonical candle input marker, while Plot also declares current price, theme and an optional scheduler. Bound views inherit only those declared inputs; child-specific labels and display options remain local. The chart composition authors a useful Plot/Readout/Table default, and the report extends those production primitives with an independently authored CandleShortcut view. A canvas geometry hit directs inspect/focus/select to a declared logical candle without hidden DOM targets. Neither chart primitive imports or calls the shortcut.

`collection` declares logical membership and selection traits, not OHLC data storage. Its keys infer `candle:${number}`; financial values stay in immutable input props, and the GPU renderer retains its separate Koota presentation world. React resources are acquired in effects; external-store snapshots are cached and immutable. Reconciliation retires removed items after the final representation detaches. Unmount retains logical state intentionally for virtualization/remount; owner disposal releases all state. Authors must reconcile a changing window while mounted or dispose its owner to evict abandoned identities. This is not an unlimited automatic cache.

The proof supports zero-payload actions and synchronous derivations. Async orchestration, payload action schemas, deep mutable record protection, and general focus/navigation behaviors remain separate work.

## React Compiler verification

The report build enables the same React 19 compiler plugin as Yacht Club and fails if the composition adapter, owner, wrappers or demo fail to compile or are skipped. `composition-compiler.json` records compilation and memo slots.

Verification exposed a stale-read bug: subscribing to a numeric revision while reading a stable mutable owner let automatic memoization cache old state. The adapter now consumes a cached immutable snapshot directly from useSyncExternalStore. Snapshot identity changes only when the component’s declared traits commit. No use-no-memo opt-out is applied. Component recipes must be declared at module scope.

## Verified October 7, 2026

154 behavior/chart tests and 24 Patch configured-provider transport tests pass. Workspace typecheck and compiler-enabled production/development report builds pass. The composition adapter, CollectionContent, MarketSeriesPlot, MarketSeriesPlotContent, MarketSeries and report showcase all compile without skips. Negative compile fixtures check candle key domains and required renderer props.

In the existing in-app browser, development StrictMode and production builds coordinate keyboard, pointer, row and newly authored shortcut inputs with the actual TypeGPU chart. Pin survives pointer motion; plot remount retains selection; removing the selected source candle clears stale state; owner reset starts clean. Table rows and readout show the same selected identity. No captured React errors; development TypeGPU reports three pre-existing implicit numeric conversion warnings in the Slug shader path.

Previous checks cover table-to-card selection, derived preview, independent zoom, disclosure ARIA pairing and nested actions. CSV copy yielded 36 rows; the export control reported success but a saved download was not independently verified. Phone/tablet viewport checks are not native iPad or physical-device performance measurements. All examples use independent synthetic data.

## Shared inputs and default layouts — October 8, 2026

The real BTC owner now supplies candles, price, theme, and optional scheduler
once. Its authored default arranges Plot, Readout, Table, and independent
shortcuts; explicit children override that layout. Ordinary view IDs are generated,
nested roles inherit identity, and logical candle IDs remain explicit. Shared
keys reuse a canonical `input<T>()` marker. Compile fixtures reject missing owner
inputs, incompatible shared types, undeclared renderer props, reserved children,
and missing local child props. Runtime guards reject mismatched marker identities.

169 behavior/chart/decision/speech tests pass, with workspace typecheck and focused
lint/formatting. Compiler-enabled production and development builds pass. Actual
browser checks confirm default rendering, root candle updates across chart and
table, mouse inspection, numeric-cell inspection, removal of a selected candle,
selection retained across custom-layout plot remounts, and clean owner reset.

StrictMode reset exposed Koota's 16-world ceiling because chart world destruction
was deferred to a microtask. The chart now releases its slot immediately and
guards late renderer callbacks. Repeating the failing reset/remount flow produced
no new errors. The core recycled 100 sequential owners independently. Existing
development Slug conversion warnings remain. This is synthetic desktop-browser
acceptance; native iPad memory/performance is still unmeasured. Visual evidence:
`docs/engineering/previews/market-shared-inputs-default.jpg`.
