import { createOfflineLockChannel } from "../../security/offline-lock-channel.ts";

const POINTER_KEY = "yacht-club:offline-device";
const MAX_SCOPE_BYTES = 256;

type StorageReader = Pick<Storage, "getItem">;
type ChannelFactory = NonNullable<Parameters<typeof createOfflineLockChannel>[0]["createChannel"]>;

function validScope(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    new TextEncoder().encode(value).byteLength <= MAX_SCOPE_BYTES &&
    [...value].every((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code >= 32 && code !== 127;
    })
  );
}

/** Broadcasts only a scoped lock after the authenticated session is lost. */
export function broadcastOfflineSessionInvalidation(
  options: Readonly<{
    storage?: StorageReader;
    createChannel?: ChannelFactory;
  }> = {},
): boolean {
  let pointer: unknown;
  try {
    const storage =
      options.storage ?? (typeof localStorage === "undefined" ? undefined : localStorage);
    if (!storage) return false;
    const raw = storage.getItem(POINTER_KEY);
    if (!raw || raw.length > 2048) return false;
    pointer = JSON.parse(raw);
  } catch {
    return false;
  }
  if (
    !pointer ||
    typeof pointer !== "object" ||
    Array.isArray(pointer) ||
    Object.keys(pointer).sort().join(",") !== "deviceId,householdBinding" ||
    !validScope((pointer as Record<string, unknown>).householdBinding) ||
    !validScope((pointer as Record<string, unknown>).deviceId)
  )
    return false;
  const householdBinding = (pointer as { householdBinding: string }).householdBinding;
  let channel: ReturnType<typeof createOfflineLockChannel> | undefined;
  try {
    channel = createOfflineLockChannel({
      householdBinding,
      lock: () => {},
      ...(options.createChannel ? { createChannel: options.createChannel } : {}),
    });
    channel.lock();
  } catch {
    return false;
  } finally {
    channel?.dispose();
  }
  return true;
}
