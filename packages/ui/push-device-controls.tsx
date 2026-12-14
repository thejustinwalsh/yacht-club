"use client";

import * as stylex from "@stylexjs/stylex";
import { Button } from "./button";
import { Text } from "./text";
import { SelectField } from "./select";
import { Status } from "./status";
import { Surface } from "./surface";
import { tokens } from "./tokens.stylex";
import { isPushDeviceEnabled } from "./push-device-control-state";

export type PushDeviceControlsState =
  | "loading"
  | "unsupported"
  | "home-screen-required"
  | "unconfigured"
  | "ready"
  | "permission-denied"
  | "subscribed"
  | "error";

export type PushDeviceControlsProps = Readonly<{
  state: PushDeviceControlsState;
  deviceLabel?: string;
  enabled: boolean;
  privacyMode: "full" | "minimal";
  busy?: boolean;
  error?: string | null;
  onEnable(): void;
  onDisable(): void;
  onEnabledChange(enabled: boolean): void;
  onPrivacyChange(mode: "full" | "minimal"): void;
}>;

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space4 },
  header: { display: "grid", gap: tokens.space1 },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "1.125rem",
    fontWeight: 700,
    margin: 0,
  },
  controls: {
    alignItems: "end",
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
    "@media (max-width: 560px)": { gridTemplateColumns: "1fr" },
  },
  actions: { display: "flex", flexWrap: "wrap", gap: tokens.space2 },
});

function stateCopy(state: PushDeviceControlsState): string {
  switch (state) {
    case "loading":
      return "Checking this device…";
    case "unsupported":
      return "This browser cannot receive push notifications.";
    case "home-screen-required":
      return "On iPad, add Yacht Club to the Home Screen before enabling notifications.";
    case "unconfigured":
      return "Push delivery is not configured on this server yet.";
    case "permission-denied":
      return "Notifications are blocked for this site. Change the browser permission to enable them.";
    case "subscribed":
      return "This device can receive review reminders.";
    case "error":
      return "Push setup needs attention.";
    default:
      return "Enable review reminders on this device when you are ready.";
  }
}

export function PushDeviceControls({
  state,
  deviceLabel = "This device",
  enabled,
  privacyMode,
  busy = false,
  error = null,
  onEnable,
  onDisable,
  onEnabledChange,
  onPrivacyChange,
}: PushDeviceControlsProps) {
  const unavailable =
    state === "loading" ||
    state === "unsupported" ||
    state === "home-screen-required" ||
    state === "unconfigured";
  const deliveryEnabled = isPushDeviceEnabled(enabled, state);
  return (
    <Surface tone="subtle" padding="md" aria-labelledby="push-device-title">
      <div {...stylex.props(styles.root)}>
        <div {...stylex.props(styles.header)}>
          <h2 id="push-device-title" {...stylex.props(styles.title)}>
            Review reminders
          </h2>
          <Text tone="muted" size="sm">
            {deviceLabel}: {stateCopy(state)}
          </Text>
          {state === "subscribed" ? <Status tone="success">Push is enabled</Status> : null}
          {state === "permission-denied" ? (
            <Status tone="warning">Browser permission is blocked</Status>
          ) : null}
          {error ? (
            <Text tone="danger" size="sm">
              {error}
            </Text>
          ) : null}
        </div>
        {!unavailable && state !== "permission-denied" ? (
          <>
            <div {...stylex.props(styles.controls)}>
              <SelectField
                label="Notification detail"
                value={privacyMode}
                disabled={busy || !deliveryEnabled}
                onChange={(mode) => onPrivacyChange(mode as "full" | "minimal")}
                options={[
                  { id: "minimal", label: "Minimal — review title only" },
                  { id: "full", label: "Full — bounded review detail" },
                ]}
              />
              <SelectField
                label="Delivery"
                value={deliveryEnabled ? "enabled" : "disabled"}
                disabled={busy}
                onChange={(next) => onEnabledChange(next === "enabled")}
                options={[
                  { id: "enabled", label: "Enabled" },
                  { id: "disabled", label: "Paused" },
                ]}
              />
            </div>
            <div {...stylex.props(styles.actions)}>
              {deliveryEnabled ? (
                <Button variant="secondary" disabled={busy} onClick={onDisable}>
                  Remove this device
                </Button>
              ) : (
                <Button disabled={busy} onClick={onEnable}>
                  Enable on this device
                </Button>
              )}
            </div>
          </>
        ) : null}
      </div>
    </Surface>
  );
}
