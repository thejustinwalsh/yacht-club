import type { FieldsetHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";

import { mergeClassName } from "./shared";
import { styles } from "./setup.stylex";

type FieldGroupState = "default" | "invalid" | "loading" | "readonly";
type ReviewRowState = "default" | "attention" | "complete" | "readonly";
type ReviewRowLayout = "inline" | "stacked";
type DecisionState = "ready" | "invalid" | "loading" | "readonly";
type SourceKind = "actual" | "estimated" | "manual" | "pending";

export type FieldGroupProps = Omit<FieldsetHTMLAttributes<HTMLFieldSetElement>, "children"> & {
  legend: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  message?: ReactNode;
  state?: FieldGroupState;
  bordered?: boolean;
};

export type ReviewRowProps = Omit<HTMLAttributes<HTMLLIElement>, "children" | "title"> & {
  title: ReactNode;
  description?: ReactNode;
  amount?: ReactNode;
  source?: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
  leading?: ReactNode;
  state?: ReviewRowState;
  /** Stacks contents in narrow sidebars while retaining horizontal trailing controls. */
  layout?: ReviewRowLayout;
};

export type DecisionActionsProps = Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
  align?: "between" | "end";
  primary: ReactNode;
  secondary?: ReactNode;
  message?: ReactNode;
  state?: DecisionState;
};

export interface SetupProgressStep {
  readonly id: string;
  readonly label: ReactNode;
  readonly state: "complete" | "current" | "upcoming";
}

export type SetupProgressProps = Omit<HTMLAttributes<HTMLElement>, "children"> & {
  steps: readonly SetupProgressStep[];
  label?: string;
  onSelectStep?: (stepId: string) => void;
  disabled?: boolean;
};

export type SourceStampProps = HTMLAttributes<HTMLSpanElement> & {
  source: ReactNode;
  asOf?: ReactNode;
  detail?: ReactNode;
  kind?: SourceKind;
};

export function FieldGroup({
  children,
  className,
  description,
  legend,
  message,
  state = "default",
  bordered = true,
  ...props
}: FieldGroupProps) {
  const styleProps = stylex.props(
    styles.fieldGroup,
    state === "invalid" ? styles.fieldGroupInvalid : null,
    state === "readonly" ? styles.fieldGroupReadonly : null,
    state === "loading" ? styles.fieldGroupLoading : null,
    bordered ? null : styles.fieldGroupQuiet,
  );
  const messageProps = stylex.props(
    styles.fieldMessage,
    state === "invalid" ? styles.fieldMessageInvalid : null,
    state === "readonly" ? styles.fieldMessageReadonly : null,
  );

  return (
    <fieldset
      {...props}
      {...styleProps}
      aria-busy={state === "loading" || undefined}
      aria-readonly={state === "readonly" || undefined}
      className={mergeClassName(styleProps.className, className)}
    >
      <legend {...stylex.props(styles.fieldLegend, bordered ? null : styles.fieldLegendQuiet)}>
        {legend}
      </legend>
      {description ? <p {...stylex.props(styles.fieldDescription)}>{description}</p> : null}
      <div {...stylex.props(styles.fieldContent)}>{children}</div>
      {message ? (
        <p
          {...messageProps}
          role={state === "invalid" ? "alert" : state === "loading" ? "status" : undefined}
        >
          {message}
        </p>
      ) : null}
    </fieldset>
  );
}

export function ReviewRow({
  action,
  amount,
  className,
  description,
  leading,
  layout = "inline",
  source,
  state = "default",
  status,
  title,
  ...props
}: ReviewRowProps) {
  const styleProps = stylex.props(
    styles.reviewRow,
    !leading ? styles.reviewRowNoLeading : null,
    layout === "stacked" ? styles.reviewRowStacked : null,
    state === "attention" ? styles.reviewRowAttention : null,
    state === "complete" ? styles.reviewRowComplete : null,
    state === "readonly" ? styles.reviewRowReadonly : null,
  );

  return (
    <li
      {...props}
      {...styleProps}
      aria-readonly={state === "readonly" || undefined}
      className={mergeClassName(styleProps.className, className)}
    >
      {leading ? (
        <span {...stylex.props(styles.reviewLeading)} aria-hidden="true">
          {leading}
        </span>
      ) : null}
      <div {...stylex.props(styles.reviewCopy)}>
        <p {...stylex.props(styles.reviewTitle)}>{title}</p>
        {description ? <p {...stylex.props(styles.reviewDescription)}>{description}</p> : null}
      </div>
      {amount ? <span {...stylex.props(styles.reviewAmount)}>{amount}</span> : null}
      {status || action ? (
        <div
          {...stylex.props(
            styles.reviewTrailing,
            layout === "stacked" ? styles.reviewTrailingStacked : null,
          )}
        >
          {status ? <div {...stylex.props(styles.reviewStatus)}>{status}</div> : null}
          {action ? <div {...stylex.props(styles.reviewAction)}>{action}</div> : null}
        </div>
      ) : null}
      {source ? <div {...stylex.props(styles.reviewSource)}>{source}</div> : null}
    </li>
  );
}

export function DecisionActions({
  className,
  message,
  primary,
  secondary,
  state = "ready",
  align = "between",
  ...props
}: DecisionActionsProps) {
  const styleProps = stylex.props(
    styles.decisionActions,
    align === "end" ? styles.decisionActionsEnd : null,
    state === "loading" ? styles.decisionLoading : null,
  );
  const messageProps = stylex.props(
    styles.decisionMessage,
    state === "invalid" ? styles.decisionMessageInvalid : null,
    state === "readonly" ? styles.decisionMessageReadonly : null,
  );

  return (
    <div
      {...props}
      {...styleProps}
      aria-busy={state === "loading" || undefined}
      aria-readonly={state === "readonly" || undefined}
      className={mergeClassName(styleProps.className, className)}
      role="group"
    >
      {message ? (
        <div {...stylex.props(styles.decisionCopy)}>
          <p
            {...messageProps}
            role={state === "invalid" ? "alert" : state === "loading" ? "status" : undefined}
          >
            {message}
          </p>
        </div>
      ) : null}
      <div {...stylex.props(styles.decisionControls)}>
        {secondary ? <div {...stylex.props(styles.decisionSecondary)}>{secondary}</div> : null}
        <div {...stylex.props(styles.decisionPrimary)}>{primary}</div>
      </div>
    </div>
  );
}

export function SetupProgress({
  className,
  label = "Setup progress",
  steps,
  onSelectStep,
  disabled = false,
  ...props
}: SetupProgressProps) {
  const styleProps = stylex.props(styles.progress);
  return (
    <nav
      {...props}
      {...styleProps}
      aria-label={label}
      className={mergeClassName(styleProps.className, className)}
    >
      <ol {...stylex.props(styles.progressList)}>
        {steps.map((step, index) => {
          const itemProps = stylex.props(
            styles.progressItem,
            step.state === "complete" ? styles.progressComplete : null,
            step.state === "current" ? styles.progressCurrent : null,
          );
          const markerProps = stylex.props(
            styles.progressMarker,
            step.state === "complete" ? styles.progressCompleteMarker : null,
            step.state === "current" ? styles.progressCurrentMarker : null,
          );
          return (
            <li
              key={step.id}
              {...itemProps}
              aria-current={step.state === "current" ? "step" : undefined}
            >
              {onSelectStep ? (
                <button
                  type="button"
                  disabled={disabled}
                  aria-current={step.state === "current" ? "step" : undefined}
                  onClick={() => onSelectStep(step.id)}
                  {...stylex.props(styles.progressAction)}
                >
                  <span {...markerProps} aria-hidden="true">
                    {step.state === "complete" ? "✓" : index + 1}
                  </span>
                  <span {...stylex.props(styles.progressLabel)}>{step.label}</span>
                </button>
              ) : (
                <>
                  <span {...markerProps} aria-hidden="true">
                    {step.state === "complete" ? "✓" : index + 1}
                  </span>
                  <span {...stylex.props(styles.progressLabel)}>{step.label}</span>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function SourceStamp({
  asOf,
  className,
  detail,
  kind = "actual",
  source,
  ...props
}: SourceStampProps) {
  const styleProps = stylex.props(
    styles.sourceStamp,
    kind === "actual" ? styles.sourceActual : null,
    kind === "estimated" ? styles.sourceEstimated : null,
    kind === "pending" ? styles.sourcePending : null,
  );
  return (
    <span {...props} {...styleProps} className={mergeClassName(styleProps.className, className)}>
      <span {...stylex.props(styles.sourceMarker)} aria-hidden="true" />
      <span {...stylex.props(styles.sourceLabel)}>{source}</span>
      {asOf ? <span {...stylex.props(styles.sourceDetail)}>· {asOf}</span> : null}
      {detail ? <span {...stylex.props(styles.sourceDetail)}>· {detail}</span> : null}
    </span>
  );
}
