# Working agreements

- SimDeck is a user-approved exception to the app-server Portless rule: use its
  supported CLI and reported loopback HTTP viewer URL. Reuse its existing service;
  do not add proxies or certificate trust as part of developer-tool setup. Yacht
  Club app/test servers still use the existing shared Portless proxy and trust.

- Use pnpm (pinned in packageManager) for this workspace. Maintain only pnpm-lock.yaml; never run npm install/ci or mix package managers. Coordinate dependency changes through the lead agent so parallel work cannot move or replace dependencies under a running server.

Yacht Club is focused on mortgage payoff, debt reduction, savings, and investing
toward the household’s goals. Supporting data and UI must serve these outcomes;
do not expand into generic finance features or copy incidental mockup filler.

Use clear titles without routine subtitles, quips, or motivational filler. Keep
supporting copy only where it clarifies an input, uncertainty, or consequence.

- Read docs/engineering/DECISIONS.md and PRODUCTION-PLAN.md before planning or delegation. Settled user decisions are constraints, not questions to reopen. Distinguish unfinished implementation from undecided direction.

- The app is named **Yacht Club**. Use this name in new UI, documentation, and artwork. Preserve historical mockups and exact prompts even when they contain the former placeholder name.

- Build a reusable, configurable personal finance application. Read DESIGN.md before UI work. Current is the selected starting direction; refine bold typography, expressive data visualization, paired light/dark themes, and a subtle cyberpunk influence. Generated mockups are visual references, not accounting specifications.
- Keep personal plans, account ownership, financial records, credentials, imports, browser profiles, and backups outside the repository and image build context. Use independent synthetic data for demos, tests, screenshots, and documentation. Do not log financial payloads or send them to analytics. Do not send private account contents to hosted models without explicit authorization.
- Target Linux containers behind Cloudflare Tunnel and Access. Use React, TypeScript, vinext, Fate (nkzw-tech/fate), StyleX with custom accessible components, Koota, TypeGPU, and local SQLite. No direct D3 use. Keep exact domain calculations independent of UI, ECS presentation state, GPU rendering, and hosting.
- Make motion rich and purposeful: connect confirmed events and user inputs to their visual consequences, including subtle reactive rim lighting, glints, and sheens across CSS and GPU surfaces. Use Koota/TypeGPU for chart animation and compositor-friendly CSS transform/opacity for DOM motion; do not run React or digit-counting renders per frame. Verify performance, suspend hidden work, honor reduced motion, and never fabricate live data. Build the selected multicolor SVG/vector layer on pmndrs/glyph Slug shaders with TypeGPU and Koota-driven animation. Inspect Slughorn as a reference. Profile implementation quality and device budgets without reopening the selected direction. Keep text in the DOM.
- Follow DESIGN.md's locked font roles: Anton hero amounts, Space Grotesk headings, Inter UI/chart labels, IBM Plex Mono metadata. All text stays in the DOM; no GPU text or font baking. Self-host pinned assets and licenses. Keep generated-image typography distinct from actual font verification.
- Coordinate all canvases with one demand-driven scheduler, explicit Koota presentation-state transitions, visibility/route eligibility, and interaction priorities. Stop frame scheduling when settled; ingest hidden updates without GPU work. Keep vinext in charge of canonical URLs; Wouter memory routing and a dedicated statechart library are optional only for demonstrated needs, not required dependencies.
- Validate Access identity at the application boundary and enforce household roles and scoped agent grants. Support configurable GitHub/Google identity mappings; never hardcode household identities. Read-only users and their agents cannot mutate records. Approved write agents may operate within revocable scopes; audit changes.
- The built-in educational assistant inherits user permissions. Separate typed, bounded local display guidance from financial writes; never execute model-generated code, arbitrary selectors, or approval clicks. Ground financial answers in authorized records and deterministic tools. Keep narration/pet optional, interruptible, and subject to rendering budgets. Patch is an accepted character requiring a fully rigged/skinned 3D asset; speech uses the preferred Kokoro am_fenrir voice through in-browser WebGPU. See docs/design/assistant.md.
- Track paid asset generation cumulatively across the whole project against the privately configured project-wide ceiling, never reset it per pass or asset. Reconcile spent and reserved credits before each paid task, avoid automatic paid retries, and use Blender for custom animation/cleanup where practical. Keep provider account balances and private billing limits out of public documentation.
- Use read-only financial provider credentials. Never execute trades or move money. Keep imports idempotent and reconcilable; distinguish transfers from income/spending. Preserve tax lots and provenance. Use exact monetary arithmetic with explicit rounding.
- Budget by pay frequency. Confirmed paycheck deposits trigger pay-period reviews. Month-end reviews propose allocating excess savings toward configured goals after protecting reserves and obligations. Proposed allocations are not completed transfers. Scenarios do not alter live plans without authorization.
- Treat iPad as a first-class design target: portrait, landscape, Split View/resizable windows, touch, keyboard/trackpad, safe areas, and on-screen keyboard. Follow DESIGN.md's width-based layouts; include dedicated light/dark tablet designs and real iPad Safari/PWA verification. Reflow assistant/pet overlays without blocking charts or primary controls.
- Keep all approved mockups, image references, textures, Blender sources, model exports, and useful previews in the repository with prompts/provenance. Track binary visual assets through Git LFS; never rely on an agent cache as the only copy. Keep private provider/billing metadata outside the repository.
- Support responsive PWA use, server-evaluated actionable push notifications, and encrypted offline snapshots. New data requires authentication; local unlock and key recovery are separate concerns. Never silently persist plaintext financial responses or assume passkeys automatically encrypt storage.
- Keep SQLite on persistent local storage with migrations, short transactions, durable writes, and consistent encrypted backups. Verify restores. Do not expose the database file to agents.
- Test financial invariants, permissions, import reconciliation, review scheduling, and backup restoration. Verify mobile, keyboard, reduced-motion, offline, and push behavior on representative devices. Report limitations honestly.
- Before launching or restarting any development, preview, documentation, UI, or networked test server, load and follow $portless-dev-servers. Use stable HTTPS .localhost URLs; never silently fall back to numbered HTTP ports. One-shot tests without a listening socket are exempt.
- When asked for stacked PRs, load the applicable repository skill and use real, non-interactive gh stack commands rooted on the current remote default branch. Submit with gh stack submit --auto, inspect with gh stack view --json, and merge only with gh stack merge. Do not substitute ordinary push/PR commands.

- Patch’s voice is calm, adult masculine, warm, and lightly whimsical. Follow docs/design/voice.md: clear amounts and next steps, no panic or shame, no false reassurance. Speech is enabled by default after interaction with Patch, with a persistent device mute preference, and is interruptible; preserve the accepted warm, calm B/Fenrir direction, with a gentle upbeat sentence ending. Do not substitute system voices or server synthesis.

- Build in reviewable working waves using docs/engineering/BUILD-WAVES.md. Ship visual craft, motion, responsive states, and accessibility with each slice. Compose primitives and behavior using docs/engineering/COMPOSABLE-BEHAVIORS.md; do not defer polish to the final wave.

- Yacht Club is a playful financial-agency name, not a nautical brand: no anchor icon or yacht motif. Build image mockups, reusable components, compositions, then connected pages. Keep engineering reports and development workshop UI out of household product navigation. Patch controls and conversation float individually, never in a giant chat box.

- Theme follows system color-scheme settings only, including live changes. No in-app theme toggle or persistent theme override.
- Follow docs/engineering/TESTING.md: maintain a concise shared browser harness, avoid duplicate suites, and require actual running-product and persistence evidence before marking a workflow done. Inspect browser visuals against mockups; unit tests alone are insufficient.

- Reference-to-component work uses direct image inspection, measured composition contracts and browser visual comparisons. Figma is excluded entirely, including MCP, Code Connect and fallback workflows. Apply the `mockup-to-components` skill when available; never treat viewport-fit checks alone as visual acceptance.

- For durable jobs, SimpleFIN synchronization, retries, and import idempotency, use
  [the repo workflow skill](skills/yacht-durable-workflows/SKILL.md). OpenWorkflow
  shares the existing persistent SQLite file; engine deduplication does not replace
  permanent application receipts or transactional financial reconciliation.
