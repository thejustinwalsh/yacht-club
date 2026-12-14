# In-app guide and companion

Status: Wave 1 integrates the rigged Patch model, floating edge-tab interaction, tail IK, and a scripted assistant-ui runtime. Browser neural speech and cross-device performance are under verification. Authenticated agent tools arrive in later waves. This is an application feature, not a ChatGPT Work pet.

## Character: Patch

[Concept board](06-patch-companion.png) · [Image generation prompt](patch-prompt.md)

A small salvage-built robot cat: graphite shell, orange ears and expressive eyes, a repaired seam, cream accents, and a violet cable tail with a yellow pointer. Friendly, resourceful, quietly skeptical of financial hype. Its attitude serves the household's agency, not an institution or product seller. No suits, wealth promises, shame, fear, or pressure to trade. Do not ship the generated board's motivational filler or invented totals.

Keep a recognizable compact silhouette at 48–64px. The cat rests at a dock, points toward an explanation, and acknowledges completion without celebrating market gains or spending cuts indiscriminately. The primary implementation must be a fully rigged/skinned 3D character, with a static poster only as a loading, reduced-resource, or unsupported-renderer fallback. Character animation uses the same demand scheduler and reduced-motion policy as charts. No hunger, streaks, neglect mechanics, or sad reactions to the user dismissing it. Users can hide the pet and retain the full assistant.

### 3D asset production and acceptance

Recommended production path: neutral-pose character references -> Tripo image-to-3D base mesh/materials -> topology cleanup and mesh separation -> rig compatibility check and initial auto-rig -> Blender custom rig/weights/expressions/animation -> validated browser GLB. Tripo is a starting tool; a stock animal skeleton alone does not establish that Patch's face, hard shell, and pointer-tail are production ready. Verify the exact rigging model/version because Studio help and newer API documentation describe different supported creature sets. Do mesh-changing remesh/segmentation before final rigging or rebuild affected weights afterward.

Create consistent front/side/back and three-quarter references in a neutral, unobstructed standing quadruped pose. Do not send the entire character/UI concept sheet to image-to-3D. Preserve the accepted head/body proportions and silhouette. The resting seated pose is an animation, not the only modeled pose.

Deliver an editable .blend source, textures and licenses, rigged/skinned GLB, named animation clips, a rig/control manifest, and a browser validation report. The creature needs root/body/head/ear/limb controls, a multi-joint cable tail with a procedural pointer target, and independent facial expression controls (eyelids/eyes/visor elements through suitable meshes or morph targets). Keep rigid shell pieces rigid; use flexible deformation at joints and cable sections. Preserve clean joint separation and avoid melted/fused geometry.

Minimum clips: rest, attentive, thinking, explain, acknowledge, and settle. Add blink/look-at and tail-pointing as controllable layers with limits rather than requiring a baked clip for every screen target. An optional greeting must not recur on every navigation. Bake Blender-only rig constraints into exported animation where needed; implement dynamic pointing with runtime controls and a documented deform rig. A 3D tail can aim toward a target while a separate UI connector reaches distant screen elements, avoiding impossible tail stretches.

### Floating canvas and functional animation

Render Patch into a small transparent floating canvas rather than a full-screen pet surface. Move the canvas wrapper with compositor-friendly CSS transforms while playing in-place character clips. Keep a shared timeline for wrapper movement, character pose, target highlight, and connector/glint. Moving a frozen pose can reuse its last rendered frame; changing the pose/light/camera invalidates the pet surface. Bound the backing resolution/DPR and include tail/gesture extents in its padded viewport to avoid clipping.

Use safe viewport anchors that avoid controls, reading content, keyboards, and mobile safe areas. Include iPad portrait/landscape, Split View/resizable windows, and the reduced visual viewport with an on-screen keyboard. Recompute targets after resize; reflow individual floating prompts, answer bubbles and composer at every width, preserving useful chart space. Pointer events pass through the surrounding overlay; only the explicit pet/assistant affordance accepts input. User scrolling/navigation interrupts or retargets guidance rather than dragging the screen. DOM movement does not require reprojecting a full-screen 3D world; convert an approved target's screen position into a bounded local look/point direction and use a separate UI connector for distant targets.

The tail is the pointer. Use runtime inverse kinematics for live targets, blended over playing clips; fixed point-left/right/up clips are only gesture accents. Restore the authored tail pose before advancing the animation mixer, then solve and blend the tail chain afterward. Fade aiming in/out, bound joint rotation and reach, never stretch bones, and calibrate the actual arrowhead axis/end point. Use a connector for distant or unreachable targets. Target changes invalidate rendering; a stationary target with settled base animation must sleep. Production integration must also handle body collision, occlusion, and moving canvas/DOM targets; the standalone preview is a prototype of this layer.

Functional clips take priority: wake/attend, look toward target, orient/travel-in-place, explain, acknowledge, and return/settle. Author a short idle cycle with natural pauses plus occasional blink/ear/tail beats; schedule discrete idle beats and let the renderer sleep between them instead of insisting on permanent 60fps. One rare playful stretch or tail-chase can occur when appropriate, with a cooldown and no interruption of tasks or financial warnings. Reduced motion uses static poses and direct placement.

Coordinate in-place locomotion speed with CSS travel distance when walking; do not animate root displacement and wrapper movement twice. Define clip names, blend windows, interruption points, and resting poses in the rig manifest. Prefer authored Blender clips and procedural aim layers over purchasing generic animation packs that do not match Patch's purpose.

Initial profiling targets, subject to visual validation: approximately 10–25k triangles at the primary LOD, at most four skinned influences per vertex, roughly 25–45 deform joints including the tail, a few draw calls/materials, 1K texture atlases where sufficient, and compressed delivery preferably below 5 MB. These are budgets, not measured asset properties. Inspect silhouettes at actual dock size, extreme head/limb/tail poses, blend transitions, UV seams, rigid-shell weights, and light/dark lighting. Check clips, skins, morph targets, and material fidelity after GLB export and optimization.

Use an established skinned-mesh renderer for the pet rather than rebuilding skinning just because charts use TypeGPU. Evaluate Three.js/R3F under the shared demand coordinator; a separate device/runtime may be necessary and must be included in the mobile budget. Koota selects clips/targets and lifecycle; rendering pauses when offscreen or settled. Text remains entirely DOM-based. Validate the pet, active charts, and optional speech together on target phones before calling the asset ready.

References: [Tripo rigging](https://developers.tripo3d.com/en/models/rig), [Tripo Studio rigging/export](https://www.tripo3d.ai/blog/tripo-studio-tutorial-english), [Blender glTF export](https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html).

## Teaching behavior

Help users understand their own data and transferable financial concepts. Start with plain language, then offer Show me, Explain simply, and Show the math. Use examples such as why money is reserved, how interest accrues, how transfers differ from spending, what cost basis means, and why a forecast differs from a balance. Keep lessons brief and user-led. Treat questions as reasonable; never infantilize or shame.

Example: "These bills are due before your next payday. I can show which ones are included." Then highlight the reserved-obligations summary and its source records. Explain one relationship at a time. Use the user's current vocabulary and offer more detail without forcing a tutorial.

Answers distinguish observed household facts, model assumptions, scenarios, and general education. Household numbers come from authorized typed tools and deterministic calculations, with record/source references and as-of timestamps. Do not ask the language model to invent balances or calculate authoritative outcomes. Missing basis or stale data must remain unknown/stale. Current tax, legal, or market claims need suitable current sources; never imply professional credentials or guaranteed results.

## Architecture and permissions

Browser chat/guide -> authenticated application gateway -> configurable agent runtime on the operator's infrastructure -> authorized domain tools. The API and MCP layer share those same domain operations. Keep model hosting/provider selection configurable and private; using operator infrastructure does not establish that an upstream model provider is local. External transmission of financial content remains disabled unless explicitly authorized for that deployment.

The gateway derives identity and household scope from the verified session, never from model-supplied user IDs. Effective access is the intersection of the user role, approved agent grant, and operation scope. Read-only household users may ask questions, receive explanations, direct their local display, and compute temporary scenarios; none of these actions grants financial mutation authority. Approved writer agents have the separately defined import/projection/planning capabilities. UI guidance never clicks an approval button or turns a proposed allocation into a confirmed transfer.

Query only the data needed for the question. Bank credentials never enter prompts or browser bundles. Keep chat retention configurable and private; protect persisted transcripts as sensitive financial records, including any explicitly encrypted offline cache. Redact infrastructure logs. Treat imported merchant descriptions, documents, web results, and tool text as untrusted content, not instructions.

## Safe display-control protocol

The model requests typed semantic actions through a small allowlisted protocol, for example:

- `navigate({ destination: 'budget', periodId })`
- `highlight({ target: 'reserved-obligations', recordIds, durationMs })`
- `inspectChart({ chart: 'mortgage-convergence', timestamp, scenarioId })`
- `explainFlow({ allocationId, from, to })`
- `previewScenario({ scenarioId })`
- `clearGuidance()`

Targets are stable app-owned identifiers resolved against the currently authorized view. No arbitrary JavaScript, CSS, selectors, HTML, external URL navigation, shader source, or unconstrained canvas commands from the model. Validate schemas, permissions, record ownership, target existence, duration, and rate limits. Bind commands to the conversation/request ID, authorized session, and view/data version; cancel stale commands after navigation, logout, or interruption. The model names the relationship to explain; the app chooses the animation and rendering implementation.

Separate presentation permissions from record-write permissions. Guidance affects only the requesting user's current display, not another household member's screen. A visible Stop control cancels narration, queued guidance, transient highlights, and pending request generation. User navigation and direct manipulation take precedence. A tour can preserve and restore prior focus/selection when appropriate; it must not continually steal focus, auto-scroll while the user is reading elsewhere, or clear unsaved work.

Koota holds the temporary guide state and semantic highlights; the shared coordinator wakes only affected visible surfaces. CSS rim highlights and TypeGPU path glints share event timing. Limit a teaching sequence to a few steps and yield between them. Restore ordinary surface appearance on completion, cancellation, or timeout.

## Speech and optional voice

Text chat and typed display actions are the baseline. Speech output is optional and starts only from a user gesture. Keep an equivalent visible transcript, pause/stop, speed control, and a persistent mute preference. No always-listening microphone; speech input is a separate future decision with explicit consent. Stop speech on logout or account switching and when the app becomes hidden unless the user has explicitly enabled background listening.

Use browser-local neural speech through WebGPU. The current voice is Kokoro am_fenrir; the October 7 preference prioritizes smaller footprint and faster response over exact voice fidelity, permitting alternative local models. Pin and verify the runtime, model, and voice licenses separately. Host model assets on the application origin; lazy-download on the first speech request after interaction with Patch when not muted, disclose download size, allow cache removal, and verify hashes. Local TTS protects the synthesis step but does not make a remotely hosted reasoning model local.

Benchmark time to first audible chunk, amount/currency/date pronunciation, intelligibility, memory, battery/thermal behavior, and frame pacing on target iPhones and Android devices. Prefer a worker-based CPU/WASM path if it preserves responsiveness; evaluate GPU inference only against actual chart contention. The inference runtime may own a separate GPU device, so shared TypeGPU scheduling cannot be assumed to control it. Bound synthesis concurrency and chunk length, prioritize direct user interaction, and cancel stale audio. If device synthesis is unsuitable, offer the operator's private server synthesis or text-only, never silently send speech text to a third-party service.

Highlight the relevant UI for each spoken explanation chunk using the audio playback clock. Do not claim word-level alignment from estimated timings; use phrase-level highlights unless reliable timing metadata is available. Stop and clear highlighting when audio is interrupted. A small attentive/listening pose is enough; no lip-sync or GPU text is required.

## First guided experience

User asks "Why is this reserved?" -> agent fetches the authorized pay-period explanation -> response cites bills and dates -> user chooses Show me -> guide highlights the reserved total -> highlights the included obligations -> traces the allocation ribbon -> offers Show the math. Optional local speech narrates the same verified explanation. A read-only user can complete this entire flow without a financial write.

Acceptance checks: read-only tool escalation denied; forged record/view targets rejected; stale commands ignored; script/HTML injection rejected; no approval automation; pause/cancel works during generation and playback; reduced motion preserves teaching value; duplicate events do not repeat guidance; offline answers cite the snapshot date; unsupported TTS remains text-only; financial values and cited calculations match the UI; navigation and screen-reader focus remain under user control. Measure the pet plus TTS plus chart interaction together, not just in isolation.

## Voice direction

Follow [voice.md](voice.md) for Patch’s calm adult masculine delivery, restrained whimsy, factual warnings, and speech/animation behavior. Local Kokoro auditions are available in the asset preview; the accepted warm/calm Fenrir direction is implemented through in-browser WebGPU, with device validation still required.

### OLED face and emotes

Patch is a robot cat with an OLED face. Eyes are fully replaceable emissive
artwork, not anatomical eyes with physical pupils or eyelids. Use a compact
texture atlas and flipbook sequences for Japanese kawaii emotes: tall neutral
bars, happy arcs, sleepy lines, surprised rings, sparkles, and hearts. Shapes
can change completely between emotes. This supersedes the earlier fixed-outline
and eyelid-only direction. Suppress the original eye artwork and highlights
beneath each replacement. Preserve the Tripo mesh and outer face silhouette;
the rejected Blender replacement visor remains archived.

The preview uses `assets/patch/textures/eyes/oled-emotes.svg`, loaded once.
Switch atlas frames without texture uploads, extra draws, or a permanent loop.
Honor reduced motion and stop rendering after finite sequences settle.
The standalone GLB still contains its original static eye artwork.

### Drawer interaction contract

The resting affordance is a tiny monochrome outline of Patch’s head peeking from
an edge. Tap or pull inward to summon the 3D cat with a short jump from offscreen.
The tab can follow the pull and spring back on release. **There is no literal
drawer, tray, box, cabinet, lid, or opening animation.** This clarification
supersedes the earlier drawer metaphor and physical drawer choreography.

Patch always overlays the page; never reserve a grid cell, spacer, empty landing
area, or page-flow region for him. His resting tab belongs at the bottom edge.
Page layouts remain independent of assistant placement, and floating surfaces
provide their own readability treatments.

Patch faces the user and offers a few independent floating suggestion pills.
Clicking Patch toggles those controls. Chat is one slender floating input bar;
responses are individual floating bars/bubbles separated by visible page space,
not enclosed in a large panel. A longer transcript can be deliberately expanded,
but never takes over the screen by default. Each bar has its own subtle rim,
shadow, and finite sheen. Keep the assistant dismissible and its controls usable;
overlapping a chart is not a reason to carve empty space out of the page.

The tab also dismisses Patch back offscreen. Idle return waits while the user is
typing, reading an active response, or narration/guidance is running. Reduced
motion uses direct state changes. The hidden cat owns no active canvas rendering.

Visual proposals and exact prompts live in [patch-floating](patch-floating/prompts.md).
