import { createContext, use, type ComponentType, type ReactNode } from "react";
import {
  BehaviorScope,
  useBehaviorScope,
  useSelection,
  useTargetBehavior,
} from "@yacht-club/behaviors/react";
import {
  HighlightTarget,
  Inspectable,
  Selectable,
  TargetPresentation,
  type InteractionScope,
} from "@yacht-club/behaviors";
import { Button, type ButtonProps } from "../../packages/ui/button.tsx";
import { Surface, type SurfaceProps } from "../../packages/ui/surface.tsx";

// Report-only authoring experiment, not a new public package API. This family
// adapts the existing selection schema; arbitrary archetype composition is open.
export function selectionArchetype() {
  const Owner = createContext<InteractionScope | null | undefined>(undefined);
  const Target = createContext<string | null>(null);
  function OwnerBridge({ children }: { children: ReactNode }) {
    const scope = useBehaviorScope();
    return <Owner value={scope}>{children}</Owner>;
  }
  function useOwner() {
    const owner = use(Owner);
    const ambient = useBehaviorScope();
    if (owner === undefined || owner !== ambient)
      throw new Error("A selection role needs its own parent selection component.");
    return owner;
  }
  function useItem() {
    useOwner();
    const id = use(Target);
    if (id === null) throw new Error("A selection role needs an archetype Item.");
    return id;
  }
  function Selection({ id, children }: { id: string; children: ReactNode }) {
    return (
      <BehaviorScope id={id}>
        <OwnerBridge>{children}</OwnerBridge>
      </BehaviorScope>
    );
  }
  function Item({ id, children }: { id: string; children: ReactNode }) {
    useOwner();
    return <Target value={id}>{children}</Target>;
  }
  function Trigger({
    component: Component = Button,
    onClick,
    ...props
  }: ButtonProps & {
    component?: ComponentType<ButtonProps>;
  }) {
    const behavior = useTargetBehavior(useItem());
    return (
      <Component
        {...behavior.props}
        {...props}
        type={props.type ?? "button"}
        aria-pressed={behavior.pinned}
        data-selected={behavior.selected}
        onClick={(event) => {
          onClick?.(event);
          if (!event.defaultPrevented) behavior.props.onClick?.(event);
        }}
        onPointerOver={(event) => {
          props.onPointerOver?.(event);
          if (!event.defaultPrevented) behavior.props.onPointerOver?.(event);
        }}
        onPointerOut={(event) => {
          props.onPointerOut?.(event);
          if (!event.defaultPrevented) behavior.props.onPointerOut?.(event);
        }}
        onFocus={(event) => {
          props.onFocus?.(event);
          if (!event.defaultPrevented) behavior.props.onFocus?.(event);
        }}
        onBlur={(event) => {
          props.onBlur?.(event);
          if (!event.defaultPrevented) behavior.props.onBlur?.();
        }}
        onKeyDown={(event) => {
          props.onKeyDown?.(event);
          if (!event.defaultPrevented) behavior.props.onKeyDown?.(event);
        }}
      />
    );
  }
  function Highlight({
    component: Component = Surface,
    ...props
  }: SurfaceProps & {
    component?: ComponentType<SurfaceProps>;
  }) {
    const state = useTargetBehavior(useItem(), [HighlightTarget]);
    return <Component {...props} data-selected={state.selected} data-pinned={state.pinned} />;
  }
  function Status() {
    const state = useTargetBehavior(useItem(), [HighlightTarget]);
    return (
      <span className="lab-status">
        {state.pinned ? "Pinned" : state.selected ? "Inspecting" : "Ready"}
      </span>
    );
  }
  function Read({ children }: { children: (state: ReturnType<typeof useSelection>) => ReactNode }) {
    useOwner();
    const state = useSelection();
    return children(state);
  }
  function Clear() {
    useOwner();
    const state = useSelection();
    return (
      <Button variant="quiet" onClick={state.clear}>
        Clear selection
      </Button>
    );
  }
  return Object.assign(Selection, {
    schema: { input: [Inspectable, Selectable], state: TargetPresentation },
    Item,
    Trigger,
    Highlight,
    Status,
    Read,
    Clear,
  });
}
