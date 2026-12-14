# Patch · Yacht Club

Rigged animation candidate using the original Tripo face geometry. The local
replacement visor was rejected for distorting the face and is archived under
`source/visor-experiment-v1/`, together with its Blender scene and manifest.
The active model is restored from `source/local-v1/`: rig repairs and 14 clips
remain, but there is no replacement visor or carved-away face geometry.
The preview uses a ten-frame OLED texture atlas with complete replacement eye
artwork: calm, happy, focused, sleepy, surprised, sparkle, love, and blink frames.
The original pupils and their PBR highlights are suppressed beneath the screen
graphics. No mesh geometry is changed. The standalone GLB retains static eyes.

- `source/reference.png`: isolated reference, built-in imagegen; exact prompt alongside it.
- `source/tripo-mesh-v1/`: original Tripo H3.1 textured mesh and provider preview.
- `source/tripo-rig-v1/`: original Tripo quadruped rig, preserved before local edits.
- `patch.blend`: editable scene with repaired parenting, added controls, and actions.
- `runtime/patch.glb`: self-contained candidate with 14 clips and the original Tripo face.
- `source/local-v1/`: preserved scene and GLB before the face cleanup.
- `textures/`: procedural neutral-face fallback textures for standalone GLB viewers.
- `voice/`: three synthetic local Kokoro auditions, exact copy, and provenance.
- `runtime/manifest.json`: clip names, dimensions of the asset budget, and limitations.
- `previews/`: retained Blender and actual browser review images.

The local build corrects front-shoulder parenting, completes one front-leg chain,
adds two ear controls, rigidifies most head weights, reduces normal intensity,
adds an emissive atlas and clearcoat, and reduces textures to 1K. Panel geometry
has not been rebuilt. This does not yet match the original concept render.

The GLB is 4,005,316 bytes, with 23,954 triangles, 28 joints, and one material.
Four skin influences maximum are exported. Clips remain in place; a future app
coordinator moves the small canvas wrapper and clamps dynamic targeting. The
point clips are gesture accents, not a complete screen-targeting solution.

The review page plays selected clips at 0.55× and repeats them until stopped,
so brief gestures can be inspected. Disable “Repeat selected clip” for one-shot
playback. “Stop / return to rest” stops animation and rendering. Reduced-motion
users receive a static pose. These review controls are not the production pet's
automatic behavior.

Rebuild from the repository root with Blender 5.1:

```sh
blender --factory-startup --background --python scripts/patch/build_asset.py
```

`scripts/patch/touchup_asset.py` is the rejected visor experiment; do not run it
over the active asset. Its procedural-eye code and fallback textures remain for
reference only. The preview retains lightweight satin-metal material tuning,
a static contact shadow, and no postprocessing. This is not a measured phone
performance claim.

Factory startup avoids starting installed bridge add-ons. To inspect an export:

```sh
blender --factory-startup --background --python scripts/patch/inspect_model.py -- assets/patch/runtime/patch.glb assets/patch/previews/local-v1
```

The isolated preview under `tools/patch-preview` is an asset test harness, not the
vinext/StyleX app. Install its locked dependencies with `npm ci`, then follow the
Portless skill before starting its `dev` script. `verify.mjs` uses vitexec on the
Portless HTTPS URL; it checks playback, sleep after settling, and a narrow layout.

Browser verification passed in local Chromium at tablet-sized viewports,
including 1180×820, 820×1180 and 507px wide. The head animation changed pose and
the renderer stopped after settling. Real iPad Safari/PWA, production chart
contention, facial animation, and final deformation/art review remain open.

Keep all source assets and previews in Git LFS. Credentials and provider billing
records are intentionally outside this repository.
