import type { HTMLAttributes } from "react";
import * as stylex from "@stylexjs/stylex";

import { mergeClassName } from "./shared";
import { tokens } from "./tokens.stylex";

export type StatusProps = HTMLAttributes<HTMLDivElement> & {
  tone?: "neutral" | "success" | "warning" | "danger" | "info";
  variant?: "inline" | "emphasized";
  icon?: "default" | "clock" | "none";
};

const styles = stylex.create({
  root: {
    alignItems: "center",
    display: "inline-flex",
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    fontWeight: 550,
    gap: tokens.space1,
    lineHeight: 1.2,
    maxWidth: "100%",
    overflowWrap: "anywhere",
    verticalAlign: "middle",
  },
  icon: {
    blockSize: 16,
    flex: "0 0 auto",
    inlineSize: 16,
  },
  neutral: {
    color: tokens.colorTextMuted,
  },
  success: {
    color: tokens.colorSuccess,
  },
  warning: {
    color: tokens.colorWarning,
  },
  danger: {
    color: tokens.colorDanger,
  },
  info: { color: tokens.colorViolet },
  emphasized: {
    borderRadius: tokens.radiusSm,
    fontWeight: 600,
    minHeight: 28,
    paddingBlock: tokens.space1,
    paddingInline: tokens.space2,
  },
  emphasizedNeutral: { backgroundColor: tokens.colorSurfaceRaised },
  emphasizedSuccess: { backgroundColor: tokens.colorSuccessSurface },
  emphasizedWarning: { backgroundColor: tokens.colorWarningSurface },
  emphasizedDanger: { backgroundColor: tokens.colorDangerSurface },
  emphasizedInfo: { backgroundColor: tokens.colorInfoSurface },
});

const emphasizedStyles = {
  neutral: styles.emphasizedNeutral,
  success: styles.emphasizedSuccess,
  warning: styles.emphasizedWarning,
  danger: styles.emphasizedDanger,
  info: styles.emphasizedInfo,
} as const;

type StatusIconKind = "check" | "alert" | "info" | "clock";

function StatusIcon({ kind }: { kind: StatusIconKind }) {
  if (kind === "check") {
    return (
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
        <path
          d="m3.25 8.25 3 3 6.5-6.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === "info") {
    return (
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 7.25v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="8" cy="4.75" r=".75" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "clock") {
    return (
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
        <path
          d="M8 4.75V8l2.25 1.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
      <path
        d="m8 2.25 6 11H2l6-11Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M8 6v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="8" cy="11.25" r=".75" fill="currentColor" />
    </svg>
  );
}

function iconKind(tone: NonNullable<StatusProps["tone"]>): StatusIconKind | null {
  if (tone === "neutral") return null;
  if (tone === "success") return "check";
  if (tone === "info") return "info";
  return "alert";
}

export function Status({
  children,
  className,
  tone = "neutral",
  variant = "inline",
  icon = "default",
  ...props
}: StatusProps) {
  const styleProps = stylex.props(
    styles.root,
    styles[tone],
    variant === "emphasized" ? styles.emphasized : null,
    variant === "emphasized" ? emphasizedStyles[tone] : null,
  );
  return (
    <div
      {...props}
      {...styleProps}
      role="status"
      className={mergeClassName(styleProps.className, className)}
    >
      {icon !== "none" && (iconKind(icon === "clock" ? "warning" : tone) || icon === "clock") ? (
        <span {...stylex.props(styles.icon)}>
          <StatusIcon kind={icon === "clock" ? "clock" : iconKind(tone)!} />
        </span>
      ) : null}
      {children}
    </div>
  );
}
