import * as stylex from "@stylexjs/stylex";
import { Button, type ButtonProps } from "./button";
import { mergeClassName } from "./shared";
import { tokens } from "./tokens.stylex";

const styles = stylex.create({
  button: { width: "100%", minWidth: 0, justifyContent: "start" },
  content: {
    display: "flex",
    alignItems: "center",
    gap: tokens.space2,
    width: "100%",
    minWidth: 0,
  },
  swatch: { width: 8, height: 8, borderRadius: 2, flexShrink: 0 },
  label: { flex: "1 1 auto", minWidth: 0, textAlign: "start", overflowWrap: "anywhere" },
  amount: { flex: "0 0 auto", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
  stacked: {
    display: "grid",
    gridTemplateColumns: "8px minmax(0, 1fr)",
    columnGap: tokens.space2,
    rowGap: 2,
    textAlign: "start",
  },
  stackedAmount: { gridColumn: 2, fontFamily: tokens.fontHeading, fontSize: "1rem" },
});

/** Legend control; behavior scopes supply focus, hover and pin handlers independently. */
export function AllocationKey({
  label,
  amount,
  color,
  selected,
  className,
  size = "compact",
  layout = "inline",
  ...props
}: Omit<ButtonProps, "children" | "variant"> & {
  label: string;
  amount: string;
  color: string;
  selected: boolean;
  layout?: "inline" | "stacked";
}) {
  return (
    <Button
      {...props}
      size={size}
      variant={selected ? "secondary" : "quiet"}
      className={mergeClassName(stylex.props(styles.button).className, className)}
    >
      <span {...stylex.props(styles.content, layout === "stacked" && styles.stacked)}>
        <span
          {...stylex.props(styles.swatch)}
          style={{ backgroundColor: color }}
          aria-hidden="true"
        />
        <span {...stylex.props(styles.label)}>{label}</span>
        <span {...stylex.props(styles.amount, layout === "stacked" && styles.stackedAmount)}>
          {amount}
        </span>
      </span>
    </Button>
  );
}
