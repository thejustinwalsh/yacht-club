# Composable component behavior

React owns semantic DOM composition. StyleX owns presentation tokens/styles.
Fate owns authorized server-backed views. Exact domain functions own financial
rules. Koota owns ephemeral cross-component interaction and rendering state.

ECS for UI is established in game engines; it is not a novel invention here.
Bevy models UI interaction and visibility as components/systems. Koota offers
React bindings for traits and queries. Their existence does not establish that
putting every DOM widget in an ECS is a good web architecture.

## First proof

An allocation chart, its legend, and its accessible table share a stable selection
scope. Pointer hover is transient; keyboard focus has equivalent inspection;
touch tap pins a selection; Escape or explicit close clears it. A pinned selection
wins over hover, and leaving a row does not clear a selection pinned elsewhere.
Mount/unmount unregisters targets; navigation/logout destroys the scoped world.
Two instances can coexist without leaking selection or highlights between them.

Use a small typed adapter/hook rather than prop drilling or a monolithic smart
card. Primitives compose through children/slots and ordinary props. Financial
components compose primitives and opt into behavior; primitives have no knowledge
of amounts, provider records, or agent sessions.

Candidate traits (app-defined, not claims about built-in APIs): SelectionScope,
Inspectable, Selected, HighlightTarget, SurfaceVisibility, Dirty, Transition.
Systems react to explicit events and matched traits. One writer owns each state
transition. Specify conflict precedence, cancellation, teardown, and fallbacks.
Use explicit finite transition functions; do not build a general statechart engine.

Keep browser focus, input composition, native button activation, dialog focus
traps, form values/validation, and URL history with React/native or established
accessible primitives. An agent highlight cannot steal focus or click controls.
Use typed stable target IDs, not arbitrary selectors or executable model output.

## Scheduling

### Chart inspection contract

Chart inspection composes through the shared Koota behavior system. Chart adapters
supply presentation geometry and stable series/sample IDs. Pointer input is
converted once to plot coordinates; the behavior resolves pointer/line
intersection and publishes the active series, sample/value reference, and anchor.
DOM elements are not the data source or per-point hit targets. React renders one
floating popover from that projection, visible only during inspection. Keyboard
inspection uses the same behavior and a single focusable chart surface. Exact
financial values come from the referenced domain samples, never rounded screen
coordinates. Scope teardown and pointer exit clear transient inspection.

No frame loop for ordinary UI state. CSS/WAAPI own finite DOM transform/opacity
animation. Koota systems coordinate canvas updates through the shared demand
scheduler. React subscribes to semantic changes, not every interpolated value.
Transient numeric geometry is not financial truth. Hidden surfaces ingest the
newest version without drawing, then render current state once when eligible.

Prove benefit with linked chart/table behavior first. Retain the pattern only
where it makes reuse and cleanup simpler than normal local state/hooks. Measure
subscription count, rerenders, idle draws, and teardown; don't assume ECS is faster.

## References

- Koota React traits and queries: https://github.com/pmndrs/koota
- Bevy interaction component: https://docs.rs/bevy/latest/bevy/ui/enum.Interaction.html
- Bevy visibility example: https://bevy.org/examples/ui-user-interface/display-and-visibility/
- Fate data composition: https://github.com/nkzw-tech/fate

Dependency APIs and experimental status must be checked against pinned installed
versions during bootstrap. Fate is now pinned to 1.7.0; use its installed native
server/client API rather than the earlier alpha assumptions.

## React 19.3 integration

React Compiler is enabled in the vinext React Babel configuration. Activity keeps
Overview and the component workshop mounted while disconnecting hidden effects;
it preserves local form/period state. Scope and binding resources are created in
effects and recreated on reconnect, not created once in useMemo then destroyed
permanently in effect cleanup. Parent-first and child-first teardown must both
be harmless. Context scopes stable app services; semantic selection notifications
are event-driven. Never move animation-frame updates into Context.

## Hero value motion

`<Amount size="hero">{exactFormattedValue}</Amount>` composes `AnimatedNumber`
with the shared typography primitive. `SavedPlanSummary` uses the same behavior
inside its own typography. The amount motion workshop card supplies increase and
decrease controls for inspection. Other amount sizes remain still.

`AnimatedNumber` consumes the shared render coordinator, interpolates only its
aria-hidden display span, and keeps the exact accessible value in React. It
retargets from the currently displayed value when interrupted, settles to the
original string, and stops on visibility loss or reduced motion. Unsupported
number formats and values beyond safe interpolation precision render unchanged.
No intermediate value enters the financial model, React state, or Context.

## Large collections — proposed implementation contract

Virtualize long transaction and tax-lot collections without coupling row
components to a scrolling engine. The current recommendation is a headless
TanStack Virtual adapter; this is an implementation proposal, not a completed
integration or a user-selected dependency. Legend List's React DOM entrypoint
is an alternative to evaluate if scroll anchoring needs warrant it. Do not build
a custom recycler before profiling a concrete limitation.

The virtualizer owns measurements, windowing and scroll position. React owns
semantic DOM, controls and focus. Koota owns scoped inspection, linked selection,
highlight eligibility and rendering priority. Stable record IDs own selections
and draft edits; mounted DOM targets are temporary bindings. Unmounting a row
must neither discard an edit nor transfer its state to another transaction.

An assistant reveal resolves an authorized record ID, loads the required page,
scrolls into view, waits for the target binding, and only then highlights it.
It cannot steal focus. Keep the actively edited/focused item mounted as needed;
do not replay entrance animations each time an item re-enters the virtual range.
Cursor pagination and virtualization solve different problems and remain separate.

Acceptance covers synthetic long lists with dynamic expansion, updates above the
viewport, edits, keyboard focus, route scroll restoration, hidden Activity
reconnection and iPad resizing. Measure mounted DOM, scroll frame cost and idle
work. Preserve a usable accessible paging path for records absent from the DOM.

References checked September 30, 2026:
- https://tanstack.com/virtual/latest/docs/api/virtualizer
- https://legendapp.com/open-source/list/v3/api/ (v3 documented as beta)
- https://github.com/inokawa/virtua
