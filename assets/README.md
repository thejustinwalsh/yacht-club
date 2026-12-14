# Visual asset sources

Keep approved mockups, modeling references, textures, editable Blender source,
exported models, and useful previews in this repository. Design explorations live
in `docs/design/`; Patch production assets live in `assets/patch/`. Keep generation
prompts beside their references. Never rely on an agent's image cache as the only
copy of a project resource.

Binary images, models, Blender scenes, textures, and video use Git LFS via the
root `.gitattributes`. Install Git LFS before cloning; run `git lfs pull` if a
checkout contains pointer files. CI or container build stages that consume these
assets must fetch LFS objects. Copy only runtime assets into production images.

Keep provider credentials, account/client identifiers, billing ledgers, and signed
download URLs outside the repository. Design demos must use synthetic data.
