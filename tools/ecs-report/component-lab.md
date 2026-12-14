## A new view. No sibling rewiring.

This working component-role prototype uses the current Koota selection engine. The existing Yacht Club Button and Surface primitives are reused unchanged. General schema-driven archetype composition is still a design proposal.

The family itself is the owning component: `<Note>` owns the selection runtime. Item supplies identity without adding a DOM wrapper. Trigger adapts an existing input primitive. Highlight and Status read the shared target state. Removing a view removes its bindings; logical targets live until their owner is disposed.

## Naming under review

These are proposed names, not new package exports. The source examples below use the working prototype's current names.

| Current | Proposed | Meaning |
| --- | --- | --- |
| useInspection / useTargetBehavior | useSelectionTarget | Bind hover, focus, activation and target state. |
| selectionArchetype | createSelection | Create a family of roles once at module scope. |
| Item | Author-named entity | Use a concrete noun such as Note for shared logical identity. |
| Read | State | Read scope-wide selection for an inspector. |
| Root | Family component itself | Use `<Selection>` or `<Note>` directly. Implemented in this prototype. |
| Trigger, Highlight, Status | Keep | Input adapter and state projections. |

## A card with an editor and shared selection

This is actual source from the running lab. NoteEditor is an ordinary form. Its Save button updates document data; it does not become a selection trigger just because it sits inside Item. Highlight defaults to the existing Surface primitive and Trigger defaults to Button.

{{CARD_EXAMPLE}}

## The editor owns edits, not selection

FormData supplies native form values. The callback updates the parent React document; Koota receives none of this content. Shared views receive updated records through normal props.

{{EDITOR_EXAMPLE}}

## Compose the whole workspace

Cards, table rows and map points independently bind the same IDs. The inspector subscribes to scope selection. React owns the document and structural view toggles; `<Note>` owns ephemeral interaction. This lab is synthetic and edits reset on reload.

{{WORKSPACE_EXAMPLE}}

The missing test for a final general API is composing independent behavior families with typed trait requirements. This selection-only prototype does not establish that contract yet.
