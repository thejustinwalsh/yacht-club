/**
 * A monotonically increasing sequence within one stream. Versions are compared
 * only when stream IDs match; there is no global ordering across data sources.
 */
export interface VersionedSnapshot<TData, TProvenance = unknown> {
  readonly streamId: string;
  readonly version: number;
  /** Null means the source has no observed-at timestamp to report. */
  readonly observedAt: string | null;
  readonly provenance: TProvenance;
  readonly data: TData;
}

export interface ReadSnapshotOptions {
  readonly signal?: AbortSignal;
}

/** A provider-neutral, read-only boundary for loading one coherent snapshot. */
export interface ReadonlySnapshotRepository<TData, TProvenance = unknown> {
  readSnapshot(
    options?: ReadSnapshotOptions,
  ): Promise<VersionedSnapshot<TData, TProvenance>>;
}

export type SnapshotAcceptanceReason =
  | "initial"
  | "newer-version"
  | "stale-or-duplicate"
  | "different-stream";

export interface SnapshotAcceptance {
  readonly shouldAccept: boolean;
  readonly reason: SnapshotAcceptanceReason;
}

/**
 * Decides whether an incoming snapshot may replace the currently displayed one.
 * It is pure so callers can apply the decision in React, a stream handler, or a
 * local cache without accidentally accepting an out-of-order response.
 */
export function assessSnapshotAcceptance<TData, TProvenance>(
  current: VersionedSnapshot<TData, TProvenance> | null,
  incoming: VersionedSnapshot<TData, TProvenance>,
): SnapshotAcceptance {
  assertSnapshotIdentity(incoming);

  if (current === null) {
    return { shouldAccept: true, reason: "initial" };
  }
  assertSnapshotIdentity(current);

  if (current.streamId !== incoming.streamId) {
    return { shouldAccept: false, reason: "different-stream" };
  }
  if (incoming.version > current.version) {
    return { shouldAccept: true, reason: "newer-version" };
  }
  return { shouldAccept: false, reason: "stale-or-duplicate" };
}

/** Rejects before a synthetic read resolves when the consumer has cancelled it. */
export function waitForAbortableMicrotask(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const onAbort = () => {
      cleanup();
      reject(createAbortError());
    };
    const cleanup = () => signal?.removeEventListener("abort", onAbort);

    signal?.addEventListener("abort", onAbort, { once: true });
    queueMicrotask(() => {
      cleanup();
      resolve();
    });
  });
}

function assertSnapshotIdentity(snapshot: VersionedSnapshot<unknown>): void {
  if (snapshot.streamId.trim().length === 0) {
    throw new Error("A snapshot requires a non-empty stream ID.");
  }
  if (!Number.isSafeInteger(snapshot.version) || snapshot.version < 1) {
    throw new Error("A snapshot version must be a positive safe integer.");
  }
}

function createAbortError(): DOMException {
  return new DOMException("Snapshot read was cancelled.", "AbortError");
}
