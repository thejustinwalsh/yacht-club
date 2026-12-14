import Link from "next/link";
import * as stylex from "@stylexjs/stylex";
import type { ProviderDataHealth } from "../../packages/storage/provider-data-health";
import { Status, Surface } from "../../packages/ui";
import { Timestamp } from "../../packages/ui/timestamp";
import { tokens } from "../../packages/ui/tokens.stylex";

const styles = stylex.create({
  root: {
    display: "grid",
    alignItems: "center",
    gap: tokens.space3,
    minWidth: 0,
    "@media (min-width: 760px)": { gridTemplateColumns: "minmax(0, 1fr) auto" },
  },
  content: { display: "grid", gap: tokens.space2, minWidth: 0 },
  headingRow: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: tokens.space3,
    minWidth: 0,
  },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    fontWeight: 600,
    letterSpacing: "-0.02em",
    lineHeight: 1.2,
    margin: 0,
  },
  metadata: {
    display: "flex",
    alignItems: "baseline",
    flexWrap: "wrap",
    columnGap: tokens.space3,
    rowGap: tokens.space1,
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontMono,
    fontSize: "0.72rem",
    lineHeight: 1.45,
    fontVariantNumeric: "tabular-nums",
  },
  link: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    paddingInline: tokens.space3,
    borderRadius: tokens.radiusSm,
    backgroundColor: tokens.colorSurfaceRaised,
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "0.875rem",
    fontWeight: 600,
    textDecoration: "none",
    whiteSpace: "nowrap",
    ":hover": { outline: `1px solid ${tokens.colorBorderStrong}` },
    ":focus-visible": {
      outline: `2px solid ${tokens.colorFocus}`,
      outlineOffset: 2,
    },
  },
});

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function PlanAccountData({
  health,
  role,
}: Readonly<{
  health: ProviderDataHealth;
  role: "owner" | "editor" | "read-only";
}>) {
  let message: string;
  let tone: "neutral" | "success" | "warning" | "danger" | "info";

  if (health.attentionConnectionCount > 0) {
    message = `${plural(health.attentionConnectionCount, "connection")} ${health.attentionConnectionCount === 1 ? "needs" : "need"} attention`;
    tone = "danger";
  } else if (health.connectedConnectionCount === 0) {
    message = "No accounts connected";
    tone = "info";
  } else if (health.mappedAccountCount === 0 && health.unmappedAccountCount === 0) {
    message = "No accounts observed yet";
    tone = "info";
  } else if (health.unmappedAccountCount > 0) {
    message = `${plural(health.unmappedAccountCount, "account")} ${health.unmappedAccountCount === 1 ? "needs" : "need"} mapping`;
    tone = "warning";
  } else if (health.unreviewedTransactionCount > 0) {
    message = `${plural(health.unreviewedTransactionCount, "transaction")} to review`;
    tone = "warning";
  } else if (health.staleMappedAccountCount > 0) {
    message = `${plural(health.staleMappedAccountCount, "mapped account")} ${health.staleMappedAccountCount === 1 ? "has" : "have"} outdated or unavailable data`;
    tone = "warning";
  } else if (health.latestSyncAt === null) {
    message = "Awaiting first sync";
    tone = "info";
  } else {
    message = "No account data issues reported";
    tone = "success";
  }

  const action =
    role === "owner"
      ? health.connectedConnectionCount === 0 && health.attentionConnectionCount === 0
        ? "Connect accounts"
        : "Review account data"
      : "View accounts";

  return (
    <Surface padding="sm" tone="subtle" aria-labelledby="plan-account-data-title">
      <div {...stylex.props(styles.root)}>
        <div {...stylex.props(styles.content)}>
          <div {...stylex.props(styles.headingRow)}>
            <h2 id="plan-account-data-title" {...stylex.props(styles.title)}>
              Account data
            </h2>
            <Status tone={tone} icon="none">
              {message}
            </Status>
          </div>
          {health.connectedConnectionCount > 0 ||
          health.mappedAccountCount > 0 ||
          health.unmappedAccountCount > 0 ||
          health.latestSyncAt !== null ? (
            <div {...stylex.props(styles.metadata)}>
              <span>{plural(health.mappedAccountCount, "mapped account")}</span>
              <span>
                Last sync:{" "}
                {health.latestSyncAt ? (
                  <Timestamp value={health.latestSyncAt} />
                ) : (
                  "Awaiting first sync"
                )}
              </span>
            </div>
          ) : null}
        </div>
        <Link href="/accounts#connections" {...stylex.props(styles.link)}>
          {action}
        </Link>
      </div>
    </Surface>
  );
}
