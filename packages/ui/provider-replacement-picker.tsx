import * as stylex from "@stylexjs/stylex";
import type {
  LedgerClassification,
  LedgerPostingStatus,
} from "../domain/src/ledger-reconciliation.ts";
import type { MoneyDto } from "../domain/src/money.ts";
import { Button } from "./button.tsx";
import { Field } from "./field.tsx";
import { Stack } from "./layout.tsx";
import { Surface } from "./surface.tsx";
import { formatMoneyValue } from "./money-input.ts";
import { Timestamp } from "./timestamp.tsx";
import { tokens } from "./tokens.stylex.ts";

export type ProviderReplacementCandidate = Readonly<{
  sourceId: string;
  providerTransactionId: string;
  description: string;
  postedAt: string;
  amount: MoneyDto;
  classification: LedgerClassification;
  postingStatus: LedgerPostingStatus;
}>;

export type ProviderReplacementPickerProps = Readonly<{
  candidates: readonly ProviderReplacementCandidate[];
  query: string;
  onQueryChange(query: string): void;
  onSearch(): void | Promise<void>;
  onSelect(sourceId: string): void;
  onCancel(): void;
  busy: boolean;
  error: string | null;
  truncated: boolean;
  transactionDescription: string;
}>;

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space4, minWidth: 0 },
  heading: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.25rem",
    letterSpacing: "-0.025em",
    lineHeight: 1.15,
    margin: 0,
  },
  current: { margin: 0, color: tokens.colorTextMuted, lineHeight: 1.45, overflowWrap: "anywhere" },
  search: {
    display: "grid",
    alignItems: "end",
    gap: tokens.space3,
    minWidth: 0,
    "@media (min-width: 520px)": { gridTemplateColumns: "minmax(0, 1fr) auto" },
  },
  list: { display: "grid", gap: tokens.space2, margin: 0, padding: 0, listStyle: "none" },
  row: {
    display: "grid",
    alignItems: "center",
    gap: tokens.space3,
    minWidth: 0,
    padding: tokens.space3,
    border: `1px solid ${tokens.colorBorder}`,
    borderRadius: tokens.radiusMd,
    "@media (min-width: 640px)": { gridTemplateColumns: "minmax(0, 1fr) auto" },
  },
  details: { display: "grid", gap: tokens.space1, minWidth: 0 },
  description: { fontWeight: 600, overflowWrap: "anywhere" },
  metadata: { color: tokens.colorTextMuted, fontSize: "0.8rem", lineHeight: 1.45 },
  amount: {
    fontFamily: tokens.fontMono,
    fontSize: "0.9rem",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 600,
  },
  message: { margin: 0, color: tokens.colorTextMuted, lineHeight: 1.45 },
  error: { margin: 0, color: tokens.colorDanger, lineHeight: 1.45 },
  actions: { display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: tokens.space2 },
});

function humanize(value: string): string {
  return value.replaceAll("-", " ");
}

export function ProviderReplacementPicker({
  candidates,
  query,
  onQueryChange,
  onSearch,
  onSelect,
  onCancel,
  busy,
  error,
  truncated,
  transactionDescription,
}: ProviderReplacementPickerProps) {
  return (
    <Surface padding="md" aria-labelledby="provider-replacement-title">
      <Stack gap="md" {...stylex.props(styles.root)}>
        <h2 id="provider-replacement-title" {...stylex.props(styles.heading)}>
          Match an imported entry
        </h2>
        <p {...stylex.props(styles.current)}>
          Transaction: <strong>{transactionDescription}</strong>
        </p>
        <p {...stylex.props(styles.message)}>Choose the earlier entry this transaction replaces.</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void onSearch();
          }}
          {...stylex.props(styles.search)}
        >
          <Field label="Search imported entries">
            <input
              type="search"
              value={query}
              maxLength={120}
              onChange={(event) => onQueryChange(event.currentTarget.value)}
              disabled={busy}
            />
          </Field>
          <Button type="submit" variant="secondary" disabled={busy || !query.trim()}>
            Search
          </Button>
        </form>
        {error ? (
          <p role="alert" {...stylex.props(styles.error)}>
            {error}
          </p>
        ) : null}
        {truncated ? (
          <p role="status" {...stylex.props(styles.message)}>
            More entries match than can be shown. Narrow your search to see the earlier entry.
          </p>
        ) : candidates.length === 0 ? (
          <p role="status" {...stylex.props(styles.message)}>
            No matching imported entries.
          </p>
        ) : (
          <ul aria-label="Candidate entries" {...stylex.props(styles.list)}>
            {candidates.map((candidate) => (
              <li key={candidate.sourceId} {...stylex.props(styles.row)}>
                <div {...stylex.props(styles.details)}>
                  <strong {...stylex.props(styles.description)}>{candidate.description}</strong>
                  <span {...stylex.props(styles.metadata)}>
                    <Timestamp value={candidate.postedAt} />
                    {" · "}
                    {humanize(candidate.classification)}
                    {" · "}
                    {humanize(candidate.postingStatus)}
                  </span>
                  <span {...stylex.props(styles.amount)}>{formatMoneyValue(candidate.amount)}</span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => onSelect(candidate.sourceId)}
                >
                  Use this entry
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div {...stylex.props(styles.actions)}>
          <Button type="button" variant="quiet" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </Stack>
    </Surface>
  );
}
