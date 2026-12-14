import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";

import { mergeClassName } from "./shared";
import { tokens } from "./tokens.stylex";

type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
type ButtonSize = "compact" | "standard";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

export type IconButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children"
> & {
  /** Concise accessible name for the icon-only action. */
  label: string;
  children: ReactNode;
  variant?: Exclude<ButtonVariant, "danger">;
};

const styles = stylex.create({
  button: {
    alignItems: "center",
    appearance: "none",
    borderStyle: "solid",
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: tokens.radiusMd,
    cursor: "pointer",
    display: "inline-flex",
    fontFamily: tokens.fontHeading,
    fontSize: "0.875rem",
    fontWeight: 600,
    gap: tokens.space2,
    justifyContent: "center",
    lineHeight: 1.2,
    maxWidth: "100%",
    minHeight: 44,
    paddingBlock: "0.625rem",
    paddingInline: tokens.space4,
    textDecoration: "none",
    transitionDuration: "140ms",
    transitionProperty: "background-color, border-color, color, transform",
    transitionTimingFunction: "ease-out",
    ":active": { transform: "translateY(1px)" },
    ":disabled": { cursor: "not-allowed", opacity: 0.5, transform: "none" },
    ":focus-visible": {
      outlineColor: tokens.colorFocus,
      outlineOffset: 3,
      outlineStyle: "solid",
      outlineWidth: 3,
    },
  },
  compact: {
    minHeight: 44,
    paddingBlock: tokens.space2,
    paddingInline: tokens.space3,
  },
  primary: {
    backgroundColor: tokens.colorPrimary,
    color: tokens.colorPrimaryText,
    ":hover": { backgroundColor: "#F2F56A" },
  },
  secondary: {
    backgroundColor: tokens.colorSurfaceRaised,
    borderColor: tokens.colorBorder,
    color: tokens.colorText,
    ":hover": { borderColor: tokens.colorBorderStrong },
  },
  quiet: {
    backgroundColor: "transparent",
    color: tokens.colorText,
    ":hover": { backgroundColor: tokens.colorSurfaceRaised },
  },
  danger: {
    backgroundColor: tokens.colorDanger,
    color: tokens.colorDangerText,
    ":hover": { backgroundColor: "#FF8290" },
  },
  icon: {
    aspectRatio: "1 / 1",
    minWidth: 44,
    padding: 0,
  },
});

const sizeStyles = {
  compact: styles.compact,
  standard: null,
} as const;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      className,
      size = "standard",
      type = "button",
      variant = "primary",
      ...props
    },
    ref,
  ) {
    const styleProps = stylex.props(
      styles.button,
      sizeStyles[size],
      styles[variant],
    );

    return (
      <button
        {...props}
        {...styleProps}
        ref={ref}
        type={type}
        className={mergeClassName(styleProps.className, className)}
      />
    );
  },
);

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    { className, label, type = "button", variant = "quiet", ...props },
    ref,
  ) {
    const styleProps = stylex.props(
      styles.button,
      styles.icon,
      styles[variant],
    );

    return (
      <button
        {...props}
        {...styleProps}
        ref={ref}
        type={type}
        aria-label={label}
        className={mergeClassName(styleProps.className, className)}
      />
    );
  },
);
