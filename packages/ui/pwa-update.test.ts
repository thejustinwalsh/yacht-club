import assert from "node:assert/strict";
import test from "node:test";
import { requestPwaUpdate } from "./pwa-update.ts";

test("explicit update targets waiting worker, removes observers, and does not reload", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const listeners = new Set<() => void>();
  const sent: unknown[] = [];
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      serviceWorker: {
        addEventListener: (_: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
      },
    },
  });
  try {
    const absent = requestPwaUpdate({ waiting: null } as ServiceWorkerRegistration);
    assert.equal(absent.sent, false);
    const registration = {
      waiting: { postMessage: (value: unknown) => sent.push(value) },
    } as unknown as ServiceWorkerRegistration;
    const update = requestPwaUpdate(registration);
    assert.deepEqual(sent, [{ type: "yacht-club:pwa-activate", version: 1 }]);
    assert.equal(listeners.size, 1);
    for (const notify of listeners) notify();
    await update.controllerChanged;
    assert.equal(listeners.size, 0);
    const canceled = requestPwaUpdate(registration);
    canceled.dispose();
    assert.equal(listeners.size, 0);
    assert.throws(
      () =>
        requestPwaUpdate({
          waiting: {
            postMessage() {
              throw Error("detached");
            },
          },
        } as unknown as ServiceWorkerRegistration),
      /detached/,
    );
    assert.equal(listeners.size, 0);
  } finally {
    if (previous) Object.defineProperty(globalThis, "navigator", previous);
    else Reflect.deleteProperty(globalThis, "navigator");
  }
});
