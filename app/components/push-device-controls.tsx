"use client";

import { useEffect, useRef, useState } from "react";
import { ensureBrowserPushSubscription } from "../../packages/ui/push-device-browser";
import {
  PushDeviceControls as PushDeviceControlsView,
  type PushDeviceControlsState,
} from "../../packages/ui/push-device-controls";

type Subscription = Readonly<{
  deviceId: string;
  enabled: boolean;
  privacyMode: "full" | "minimal";
}>;

function requestId() {
  return crypto.randomUUID();
}

function localDeviceId(): string {
  const key = "yacht-club:push-device-id";
  const stored = localStorage.getItem(key);
  if (stored) return stored;
  const created = crypto.randomUUID();
  localStorage.setItem(key, created);
  return created;
}

/** Setup adapter; discovery is authenticated and never prompts for permission. */
export function PushDeviceControls({ vapidPublicKey }: { vapidPublicKey?: string | null }) {
  const [state, setState] = useState<PushDeviceControlsState>("loading");
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deviceId, setDeviceId] = useState("");
  const [publicKey, setPublicKey] = useState<string | null>(vapidPublicKey ?? null);
  const pendingRegistration = useRef<{
    requestId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  } | null>(null);

  useEffect(() => {
    setDeviceId(localDeviceId());
    if (
      !("serviceWorker" in navigator) ||
      !("Notification" in window) ||
      !("PushManager" in window)
    ) {
      setState("unsupported");
      return;
    }
    const platform = navigator.platform ?? "";
    const iPad =
      /iPad|iPhone|iPod/.test(platform) ||
      (platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator &&
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
    if (iPad && !standalone) {
      setState("home-screen-required");
      return;
    }
    let active = true;
    void (async () => {
      let key = vapidPublicKey ?? null;
      if (vapidPublicKey === undefined) {
        const configResponse = await fetch("/api/push/config", {
          credentials: "include",
          cache: "no-store",
        });
        if (configResponse.status === 503) {
          if (active) setState("unconfigured");
          return;
        }
        if (!configResponse.ok) throw new Error("Could not load push configuration.");
        const config = (await configResponse.json()) as { publicKey?: unknown };
        if (typeof config.publicKey !== "string" || config.publicKey.length === 0) {
          if (active) setState("unconfigured");
          return;
        }
        key = config.publicKey;
      }
      if (!key) {
        if (active) setState("unconfigured");
        return;
      }
      if (active) setPublicKey(key);
      const response = await fetch("/api/push", { credentials: "include", cache: "no-store" });
      if (!response.ok)
        throw new Error(
          response.status === 503
            ? "Push delivery is not configured on this server yet."
            : "Could not load device settings.",
        );
      const result = (await response.json()) as { subscriptions?: Subscription[] };
      const found = result.subscriptions?.find((item) => item.deviceId === localDeviceId()) ?? null;
      const registration = await navigator.serviceWorker.getRegistration("/");
      const browserSubscription = await registration?.pushManager.getSubscription();
      if (active) {
        setSubscription(found);
        setState(
          Notification.permission === "denied"
            ? "permission-denied"
            : found?.enabled && browserSubscription
              ? "subscribed"
              : "ready",
        );
      }
    })().catch((reason) => {
      if (active) {
        setError(reason instanceof Error ? reason.message : "Could not load device settings.");
        setState("error");
      }
    });
    return () => {
      active = false;
    };
  }, [vapidPublicKey]);

  const enable = async () => {
    if (!publicKey) return;
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState("permission-denied");
        return;
      }
      const browserSubscription = await ensureBrowserPushSubscription(
        navigator as unknown as Parameters<typeof ensureBrowserPushSubscription>[0],
        publicKey,
      );
      const previous = pendingRegistration.current;
      const pending =
        previous &&
        previous.endpoint === browserSubscription.endpoint &&
        previous.p256dh === browserSubscription.p256dh &&
        previous.auth === browserSubscription.auth
          ? previous
          : {
              requestId: requestId(),
              endpoint: browserSubscription.endpoint,
              p256dh: browserSubscription.p256dh,
              auth: browserSubscription.auth,
            };
      pendingRegistration.current = pending;
      const next = {
        deviceId: deviceId || localDeviceId(),
        endpoint: pending.endpoint,
        p256dh: pending.p256dh,
        auth: pending.auth,
        enabled: true,
        privacyMode: subscription?.privacyMode ?? "minimal",
        requestId: pending.requestId,
      };
      const response = await fetch("/api/push", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!response.ok) throw new Error("The server could not save this device.");
      const result = (await response.json()) as { subscription: Subscription };
      setSubscription(result.subscription);
      setState("subscribed");
      pendingRegistration.current = null;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Push setup failed.");
      setState("error");
    } finally {
      setBusy(false);
    }
  };

  const update = async (next: Partial<Subscription>) => {
    if (!subscription) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/push", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: subscription.deviceId,
          enabled: next.enabled ?? subscription.enabled,
          privacyMode: next.privacyMode ?? subscription.privacyMode,
          requestId: requestId(),
        }),
      });
      if (!response.ok) throw new Error("The server could not save this preference.");
      const result = (await response.json()) as { subscription: Subscription };
      setSubscription(result.subscription);
      setState(result.subscription.enabled ? "subscribed" : "ready");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Preference update failed.");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!subscription) return;
    setBusy(true);
    setError(null);
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const push = await registration?.pushManager.getSubscription();
      await push?.unsubscribe();
      const response = await fetch("/api/push", {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: subscription.deviceId, requestId: requestId() }),
      });
      if (!response.ok && response.status !== 404)
        throw new Error("The server could not remove this device.");
      setSubscription(null);
      setState("ready");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Device removal failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PushDeviceControlsView
      state={state}
      enabled={subscription?.enabled ?? false}
      privacyMode={subscription?.privacyMode ?? "minimal"}
      busy={busy}
      error={error}
      onEnable={() => void enable()}
      onDisable={() => void disable()}
      onEnabledChange={(enabled) => void update({ enabled })}
      onPrivacyChange={(privacyMode) => void update({ privacyMode })}
    />
  );
}
