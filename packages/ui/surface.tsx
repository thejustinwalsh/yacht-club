import type { HTMLAttributes } from "react";
import * as stylex from "@stylexjs/stylex";

import { mergeClassName } from "./shared";
import { tokens } from "./tokens.stylex";

export type SurfaceProps = HTMLAttributes<HTMLElement> & {
  as?: "article" | "aside" | "div" | "section";
  /** Quiet nested groups rely on spacing and tone instead of another rule. */
  bordered?: boolean;
  tone?: "default" | "raised" | "subtle" | "accent";
  padding?: "none" | "sm" | "md" | "lg";
};

const styles = stylex.create({
  root: {
    backgroundColor: tokens.colorSurface,
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusLg,
    borderStyle: "solid",
    borderWidth: 1,
    color: tokens.colorText,
    minWidth: 0,
    containerName: "surface",
    containerType: "inline-size",
  },
  default: {},
  raised: {
    backgroundColor: tokens.colorSurfaceRaised,
    boxShadow: tokens.shadowSurface,
  },
  subtle: { backgroundColor: tokens.colorSurfaceSubtle },
  accent: { borderColor: tokens.colorAccent, borderInlineStartWidth: 3 },
  quiet: { borderWidth: 0 },
  none: { padding: 0 },
  sm: { padding: tokens.space3 },
  md: { padding: tokens.space4 },
  lg: { padding: tokens.space6 },
});

export function Surface({
  as: Component = "section",
  bordered = true,
  className,
  padding = "md",
  tone = "default",
  ...props
}: SurfaceProps) {
  const styleProps = stylex.props(
    styles.root,
    styles[tone],
    styles[padding],
    bordered ? null : styles.quiet,
  );
  return (
    <Component
      {...props}
      {...styleProps}
      className={mergeClassName(styleProps.className, className)}
    />
  );
}
