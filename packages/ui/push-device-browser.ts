export type BrowserPushSubscription = Readonly<{
  endpoint: string;
  p256dh: string;
  auth: string;
}>;

type SubscriptionJson = Readonly<{
  endpoint?: string;
  keys?: Readonly<{ p256dh?: string; auth?: string }>;
}>;

export type PushBrowserApi = Readonly<{
  serviceWorker: Readonly<{
    getRegistration(scope?: string): Promise<PushRegistration | undefined>;
    register(scriptURL: string, options?: { scope?: string }): Promise<PushRegistration>;
    ready: Promise<PushRegistration>;
  }>;
}>;

export type PushRegistration = Readonly<{
  pushManager: Readonly<{
    getSubscription(): Promise<PushSubscriptionLike | null>;
    subscribe(
      options: Readonly<{ userVisibleOnly: true; applicationServerKey: BufferSource }>,
    ): Promise<PushSubscriptionLike>;
  }>;
}>;

export type PushSubscriptionLike = Readonly<{
  options: Readonly<{ applicationServerKey: ArrayBuffer | null }>;
  unsubscribe(): Promise<boolean>;
  toJSON(): SubscriptionJson;
}>;

export function decodeApplicationServerKey(value: string): Uint8Array {
  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(normalized);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (bytes.length !== 65 || bytes[0] !== 4) throw new Error("The server push key is invalid.");
  return bytes;
}

/**
 * Gets an active worker before subscribing and reuses an existing browser
 * subscription. Permission is intentionally outside this helper and remains
 * a direct user-gesture concern in the app adapter.
 */
export async function ensureBrowserPushSubscription(
  browser: PushBrowserApi,
  publicKey: string,
): Promise<BrowserPushSubscription> {
  const key = decodeApplicationServerKey(publicKey);
  const existing = await browser.serviceWorker.getRegistration("/");
  if (!existing) await browser.serviceWorker.register("/sw.js", { scope: "/" });
  const registration = await browser.serviceWorker.ready;
  let existingSubscription = await registration.pushManager.getSubscription();
  if (existingSubscription) {
    const existingKey = existingSubscription.options.applicationServerKey;
    const bytes = existingKey ? new Uint8Array(existingKey) : null;
    if (!bytes || bytes.length !== key.length || bytes.some((byte, index) => byte !== key[index])) {
      if (!(await existingSubscription.unsubscribe()))
        throw new Error("The old push subscription could not be replaced. Try again.");
      existingSubscription = null;
    }
  }
  const subscription =
    existingSubscription ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key as unknown as BufferSource,
    }));
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    throw new Error("The browser did not return a complete push subscription.");
  }
  return { endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth };
}
