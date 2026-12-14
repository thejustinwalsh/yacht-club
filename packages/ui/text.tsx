import type { HTMLAttributes, LabelHTMLAttributes } from "react";
import * as stylex from "@stylexjs/stylex";

import { mergeClassName } from "./shared";
import { tokens } from "./tokens.stylex";

export type TextProps = HTMLAttributes<HTMLParagraphElement> & {
  tone?: "default" | "muted" | "faint" | "accent" | "danger";
  size?: "sm" | "md" | "lg" | "meta";
};

export type LabelProps = LabelHTMLAttributes<HTMLLabelElement> & {
  required?: boolean;
};

const styles = stylex.create({
  text: {
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    lineHeight: 1.5,
    margin: 0,
    maxWidth: "100%",
    overflowWrap: "anywhere",
  },
  sm: { fontSize: "0.8125rem" },
  md: { fontSize: "0.9375rem" },
  lg: { fontSize: "1.125rem" },
  meta: {
    fontFamily: tokens.fontMono,
    fontSize: "0.75rem",
    letterSpacing: "0.02em",
    lineHeight: 1.45,
  },
  muted: { color: tokens.colorTextMuted },
  faint: { color: tokens.colorTextFaint },
  accent: { color: tokens.colorAccent },
  danger: { color: tokens.colorDanger },
  label: {
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    fontWeight: 600,
    lineHeight: 1.35,
  },
  required: { color: tokens.colorDanger, marginInlineStart: tokens.space1 },
});

export function Text({
  className,
  size = "md",
  tone = "default",
  ...props
}: TextProps) {
  const styleProps = stylex.props(
    styles.text,
    styles[size],
    tone === "default" ? null : styles[tone],
  );
  return (
    <p
      {...props}
      {...styleProps}
      className={mergeClassName(styleProps.className, className)}
    />
  );
}

export function Label({
  children,
  className,
  required = false,
  ...props
}: LabelProps) {
  const styleProps = stylex.props(styles.label);
  return (
    <label
      {...props}
      {...styleProps}
      className={mergeClassName(styleProps.className, className)}
    >
      {children}
      {required ? (
        <span {...stylex.props(styles.required)} aria-hidden="true">
          *
        </span>
      ) : null}
    </label>
  );
}
