type LockChannel = Pick<
  BroadcastChannel,
  "postMessage" | "close" | "addEventListener" | "removeEventListener"
>;

/** Carries only a lock signal. Never send plans, keys, or unlock material between tabs. */
export function createOfflineLockChannel(
  options: Readonly<{
    householdBinding: string;
    lock: () => void;
    createChannel?: () => LockChannel;
  }>,
) {
  const binding = options.householdBinding;
  if (typeof binding !== "string" || !binding || new TextEncoder().encode(binding).length > 256)
    throw new TypeError("Invalid offline lock binding.");
  const channel = options.createChannel
    ? options.createChannel()
    : typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel("yacht-club-offline-lock-v1");
  let disposed = false;
  const receive = (event: MessageEvent<unknown>) => {
    const value = event.data;
    if (disposed || !value || typeof value !== "object" || Array.isArray(value)) return;
    const signal = value as Record<string, unknown>;
    if (
      Object.keys(signal).sort().join(",") === "householdBinding,type,version" &&
      signal.type === "offline-lock" &&
      signal.version === 1 &&
      signal.householdBinding === binding
    )
      options.lock();
  };
  channel?.addEventListener("message", receive);
  return Object.freeze({
    lock() {
      if (disposed) return;
      // Local lock must succeed even if the transport was closed or is unavailable.
      options.lock();
      try {
        channel?.postMessage({ type: "offline-lock", version: 1, householdBinding: binding });
      } catch {
        /* A transport failure cannot restore local access. */
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      channel?.removeEventListener("message", receive);
      channel?.close();
      options.lock();
    },
  });
}
