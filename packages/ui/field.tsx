import { cloneElement, isValidElement, useId, type HTMLAttributes, type ReactElement } from "react";
import * as stylex from "@stylexjs/stylex";

import { mergeClassName } from "./shared";
import { tokens } from "./tokens.stylex";
import { FieldLayout, type FieldLayoutMode } from "./field-layout";

type ControlProps = {
  className?: string;
  disabled?: boolean;
  id?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "false" | "true";
  "aria-required"?: boolean | "false" | "true";
};

export type FieldProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  /** A single native input, select, or textarea. */
  children: ReactElement<ControlProps>;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  layout?: FieldLayoutMode;
};

const styles = stylex.create({
  root: { display: "grid", alignContent: "start", gap: tokens.space2, minWidth: 0 },
  label: {
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    fontSize: "0.875rem",
    fontWeight: 600,
    lineHeight: 1.35,
  },
  required: { color: tokens.colorDanger, marginInlineStart: tokens.space1 },
  control: {
    backgroundColor: tokens.colorField,
    borderColor: tokens.colorBorder,
    borderRadius: tokens.radiusSm,
    borderStyle: "solid",
    borderWidth: 1,
    boxSizing: "border-box",
    color: tokens.colorText,
    fontFamily: tokens.fontUi,
    fontSize: "1rem",
    lineHeight: 1.4,
    minHeight: 44,
    minWidth: 0,
    outline: "none",
    paddingBlock: "0.625rem",
    paddingInline: tokens.space3,
    maxWidth: "100%",
    width: "100%",
    ":disabled": { cursor: "not-allowed", opacity: 0.6 },
    ":focus-visible": {
      borderColor: tokens.colorFocus,
      outlineColor: tokens.colorFocus,
      outlineOffset: 2,
      outlineStyle: "solid",
      outlineWidth: 2,
    },
  },
  controlError: { borderColor: tokens.colorDanger },
  help: {
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    lineHeight: 1.4,
  },
  error: {
    color: tokens.colorDanger,
    fontFamily: tokens.fontUi,
    fontSize: "0.8125rem",
    fontWeight: 600,
    lineHeight: 1.4,
  },
});

export function Field({
  children,
  className,
  error,
  hint,
  label,
  layout = "stacked",
  required = false,
  ...props
}: FieldProps) {
  const generatedId = useId();
  const control = isValidElement<ControlProps>(children) ? children : null;

  if (!control) {
    throw new Error("Field requires exactly one input, select, or textarea child.");
  }

  const controlId = control.props.id ?? generatedId;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy =
    [control.props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;
  const controlStyleProps = stylex.props(styles.control, error ? styles.controlError : null);
  const labelNode = (
    <label {...stylex.props(styles.label)} htmlFor={controlId}>
      {label}
      {required ? (
        <span {...stylex.props(styles.required)} aria-hidden="true">
          *
        </span>
      ) : null}
    </label>
  );
  const fieldControl = cloneElement(control, {
    ...controlStyleProps,
    id: controlId,
    "aria-describedby": describedBy,
    "aria-invalid": error ? true : control.props["aria-invalid"],
    "aria-required": required ? true : control.props["aria-required"],
    className: mergeClassName(controlStyleProps.className, control.props.className),
  });
  const feedback = error ? (
    <div {...stylex.props(styles.error)} id={errorId}>
      {error}
    </div>
  ) : !error && hint ? (
    <div {...stylex.props(styles.help)} id={hintId}>
      {hint}
    </div>
  ) : null;

  if (layout === "row") {
    return (
      <FieldLayout
        {...props}
        className={className}
        control={fieldControl}
        feedback={feedback}
        label={labelNode}
      />
    );
  }

  const rootStyleProps = stylex.props(styles.root);
  return (
    <div
      {...props}
      {...rootStyleProps}
      className={mergeClassName(rootStyleProps.className, className)}
    >
      {labelNode}
      {fieldControl}
      {feedback}
    </div>
  );
}
