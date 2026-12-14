import type { HTMLAttributes, ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";

import { mergeClassName } from "./shared";
import { styles } from "./field-layout.stylex";

export type FieldLayoutMode = "stacked" | "row";

export type FieldLayoutProps = HTMLAttributes<HTMLDivElement> & {
  label: ReactNode;
  control: ReactNode;
  feedback?: ReactNode;
};

/** Opt-in shared row composition. It activates only when this field has room. */
export function FieldLayout({ className, control, feedback, label, ...props }: FieldLayoutProps) {
  const rootProps = stylex.props(styles.root);
  const labelProps = stylex.props(styles.label, styles.rowLabel);
  return (
    <div {...stylex.props(styles.container)} {...props}>
      <div
        {...rootProps}
        data-field-layout="row"
        className={mergeClassName(rootProps.className, className)}
      >
        <div {...labelProps}>{label}</div>
        <div {...stylex.props(styles.control)}>
          {control}
          {feedback}
        </div>
      </div>
    </div>
  );
}
