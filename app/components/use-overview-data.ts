"use client";

import { useEffect, useRef, useState } from "react";

import {
  assessSnapshotAcceptance,
  createSyntheticOverviewRepository,
  type OverviewSnapshot,
  type OverviewSnapshotRepository,
} from "../../packages/data/src/index.ts";

export type OverviewDataStatus = "loading" | "ready" | "error";

export interface OverviewDataState {
  readonly status: OverviewDataStatus;
  readonly snapshot: OverviewSnapshot | null;
  readonly error: Error | null;
}

const syntheticOverviewRepository = createSyntheticOverviewRepository();

/**
 * Reads a whole Overview collection. The caller selects a pay-period index from
 * the accepted snapshot; no fetch is needed for each period selection.
 */
export function useOverviewData(
  repository: OverviewSnapshotRepository = syntheticOverviewRepository,
): OverviewDataState {
  const acceptedSnapshot = useRef<OverviewSnapshot | null>(null);
  const [state, setState] = useState<OverviewDataState>({
    status: "loading",
    snapshot: null,
    error: null,
  });

  useEffect(() => {
    const controller = new AbortController();
    acceptedSnapshot.current = null;
    setState({ status: "loading", snapshot: null, error: null });

    void repository
      .readSnapshot({ signal: controller.signal })
      .then((incoming) => {
        if (controller.signal.aborted) return;

        const acceptance = assessSnapshotAcceptance(
          acceptedSnapshot.current,
          incoming,
        );
        if (!acceptance.shouldAccept) return;

        acceptedSnapshot.current = incoming;
        setState({ status: "ready", snapshot: incoming, error: null });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        setState({
          status: "error",
          snapshot: acceptedSnapshot.current,
          error:
            error instanceof Error
              ? error
              : new Error("Unable to read Overview data."),
        });
      });

    return () => controller.abort();
  }, [repository]);

  return state;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}
