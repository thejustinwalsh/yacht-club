"use client";

import type { ReactNode } from "react";
import { trait } from "koota";
import { actions } from "@yacht-club/behaviors/composition";
import { component, compose } from "@yacht-club/behaviors/composition/react";
import { Button } from "./button";

const DisclosureState = trait({ open: false });
const disclosureActions = actions(DisclosureState, {
  toggle: ({ open }) => ({ open: !open }),
});

const Trigger = component({
  traits: [DisclosureState],
  activate: disclosureActions.toggle,
  controls: "panel",
  render(
    {
      children,
      disabled,
      className,
    }: {
      children: ReactNode;
      disabled: boolean;
      className?: string;
      onClick(): void;
    },
    view,
  ) {
    return (
      <Button
        variant="quiet"
        disabled={disabled}
        aria-expanded={view.read(DisclosureState)?.open ?? false}
        className={className}
        {...view.bind}
      >
        {children}
      </Button>
    );
  },
});

const Panel = component({
  traits: [DisclosureState],
  panel: "panel",
  render({ children, className }: { children: ReactNode; className?: string }, view) {
    return (
      <div {...view.bind} className={className}>
        {children}
      </div>
    );
  },
});

const Disclosure = component({
  traits: [DisclosureState],
  components: { Trigger, Panel },
  render(
    {
      children,
      disabled,
      onExpand,
      label = "Show details",
      expandedLabel = "Hide details",
      className,
      triggerClassName,
      panelClassName,
    }: {
      children: ReactNode;
      disabled: boolean;
      onExpand(): void;
      label?: string;
      expandedLabel?: string;
      className?: string;
      triggerClassName?: string;
      panelClassName?: string;
    },
    view,
  ) {
    const open = view.read(DisclosureState)?.open ?? false;
    return (
      <div className={className}>
        <view.Trigger
          disabled={disabled}
          className={triggerClassName}
          onClick={() => {
            if (!open) onExpand();
          }}
        >
          {open ? expandedLabel : label}
        </view.Trigger>
        {open ? <view.Panel className={panelClassName}>{children}</view.Panel> : null}
      </div>
    );
  },
});

/** A local behavior owner with paired, identity-sharing trigger and panel components. */
export const BehaviorDisclosure = compose({ components: { Disclosure } });
