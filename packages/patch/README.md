# Patch runtime assets

`oled-emotes.svg` is a runtime copy of
`assets/patch/textures/eyes/oled-emotes.svg`. It is retained beside the React
renderer because the application/container build allowlist includes `packages/`
but not the source-asset directory. The source asset remains the provenance and
editing location; keep both files byte-identical when updating the OLED atlas.
