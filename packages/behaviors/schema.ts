import { relation, trait, type Entity, type TraitRecord } from "koota";

// Canonical module-level identities. Never recreate these inside a component.
export const InScope = relation({ exclusive: true, autoDestroy: "orphan" });
export const Represents = relation({ exclusive: true, autoDestroy: "orphan" });
export const SelectionScope = trait({ id: "" });
export const SelectionTarget = trait({ targetId: "" });
export const Inspectable = trait();
export const Selectable = trait();
export const HighlightTarget = trait();
export const Selected = trait({ source: (): "hover" | "focus" | "pinned" => "hover" });
export const TargetPresentation = trait({ selected: false, pinned: false });
export const SelectionState = trait({
  hovered: (): Entity | null => null,
  focused: (): Entity | null => null,
  hoveredView: (): Entity | null => null,
  focusedView: (): Entity | null => null,
  pinned: (): Entity | null => null,
  selected: (): Entity | null => null,
  source: (): TraitRecord<typeof Selected>["source"] | null => null,
  revision: 0,
});
export const InteractionEvent = trait({
  kind: (): "hover" | "focus" | "pin" | "clear" | "attach" | "detach" => "clear",
  target: (): Entity | null => null,
  revision: 0,
});
export type SelectionCapability = typeof Inspectable | typeof Selectable | typeof HighlightTarget;
export type SelectionSource = TraitRecord<typeof SelectionState>["source"];
export type CommittedInteraction = Readonly<TraitRecord<typeof InteractionEvent>>;
