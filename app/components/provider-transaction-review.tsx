"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LedgerClassification } from "../../packages/domain/src/ledger-reconciliation";
import { SUPPORTED_PROVIDER_CURRENCY_EXPONENTS } from "../../packages/domain/src/provider-staging";
import {
  ProviderTransactionReview as Review,
  type TransactionReviewItem,
} from "../../packages/ui/provider-transaction-review";
import { ProviderReplacementPicker } from "../../packages/ui/provider-replacement-picker";
import type { ProviderReplacementCandidate } from "../../packages/storage/provider-staged-transactions";
import { formatMoneyValue } from "../../packages/ui/money-input";
import { Button, Stack } from "../../packages/ui";
import { SignInAction } from "./sign-in-action";

type ApiTransaction = Readonly<{
  providerTransactionId: string;
  revision: number;
  sourceSnapshotId: string;
  amount: string;
  currency: string;
  description: string;
  postedAt: string;
  pending: boolean;
  matchReviewRequired: boolean;
  importedSourceId: string | null;
  ledgerAccountId: string | null;
  priorImportedSources: readonly Readonly<{
    sourceId: string;
    revision: number;
    postingStatus: "pending" | "posted";
    ledgerAccountId: string;
  }>[];
}>;
type Page = Readonly<{
  snapshotId: string;
  mappingRevision: number | null;
  nextCursor: string | null;
  transactions: readonly ApiTransaction[];
  replacementCandidates?: readonly ProviderReplacementCandidate[];
  replacementCandidatesTruncated?: boolean;
}>;

export type ProviderTransactionReviewProps = Readonly<{
  householdId: string;
  localConnectionId: string;
  providerConnectionId: string;
  providerAccountId: string;
  snapshotId: string;
  mappingRevision: number;
  readOnly: boolean;
  onStale?(): void;
  onImported?(): void;
}>;

function requestId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `provider-review-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

class ReviewLoadError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export function ProviderTransactionReview(props: ProviderTransactionReviewProps) {
  if (props.readOnly) return null;
  return (
    <ScopedProviderTransactionReview
      key={JSON.stringify([
        props.householdId,
        props.localConnectionId,
        props.providerConnectionId,
        props.providerAccountId,
        props.snapshotId,
        props.mappingRevision,
      ])}
      {...props}
    />
  );
}

function ScopedProviderTransactionReview(props: ProviderTransactionReviewProps) {
  const {
    householdId,
    localConnectionId,
    providerConnectionId,
    providerAccountId,
    snapshotId,
    mappingRevision,
    readOnly,
    onStale,
    onImported,
  } = props;
  const [page, setPage] = useState<Page | null>(null);
  const [pageCursors, setPageCursors] = useState<readonly (string | null)[]>([null]);
  const [selected, setSelected] = useState<Record<string, LedgerClassification>>({});
  const [replacements, setReplacements] = useState<Record<string, string>>({});
  const [separateEntries, setSeparateEntries] = useState<Record<string, boolean>>({});
  const [matching, setMatching] = useState<string | null>(null);
  const [matchQuery, setMatchQuery] = useState("");
  const [matchBusy, setMatchBusy] = useState(false);
  const [matchError, setMatchError] = useState<string>();
  const [matchCandidates, setMatchCandidates] = useState<readonly ProviderReplacementCandidate[]>(
    [],
  );
  const [matchTruncated, setMatchTruncated] = useState(false);
  const [matchedLabels, setMatchedLabels] = useState<Record<string, string>>({});
  const matchGeneration = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [authenticationRequired, setAuthenticationRequired] = useState(false);
  const [refreshGeneration, setRefreshGeneration] = useState(0);
  const request = useRef(requestId());
  const requestSignature = useRef("");
  const scopeKey = JSON.stringify([
    householdId,
    localConnectionId,
    providerConnectionId,
    providerAccountId,
    snapshotId,
    mappingRevision,
  ]);

  const load = useCallback(
    async (signal?: AbortSignal, nextCursor?: string | null, replacementQuery?: string) => {
      const query = new URLSearchParams({
        localConnectionId,
        providerConnectionId,
        providerAccountId,
        pageSize: "50",
      });
      if (nextCursor) query.set("cursor", nextCursor);
      if (replacementQuery !== undefined) query.set("replacementQuery", replacementQuery);
      const response = await fetch(`/api/connections/simplefin/transactions?${query}`, {
        cache: "no-store",
        signal,
      });
      if (!response.ok) {
        if (response.status === 409) {
          onStale?.();
          throw new ReviewLoadError(
            "This review is stale. Refresh to load the current transactions.",
            409,
          );
        }
        if (response.status === 401)
          throw new ReviewLoadError("Sign in to review provider transactions.", 401);
        throw new ReviewLoadError("Provider transactions could not be loaded.", response.status);
      }
      const body = (await response.json()) as Page;
      if (body.snapshotId !== snapshotId || body.mappingRevision !== mappingRevision) {
        onStale?.();
        throw new ReviewLoadError(
          "This review is stale. Refresh to load the current transactions.",
          409,
        );
      }
      return body;
    },
    [
      localConnectionId,
      mappingRevision,
      onStale,
      providerAccountId,
      providerConnectionId,
      snapshotId,
    ],
  );

  const refresh = useCallback(() => {
    matchGeneration.current++;
    setMatching(null);
    setMatchCandidates([]);
    setMatchedLabels({});
    setPage(null);
    setPageCursors([null]);
    setSelected({});
    setReplacements({});
    setSeparateEntries({});
    setError(undefined);
    request.current = requestId();
    requestSignature.current = "";
    setRefreshGeneration((generation) => generation + 1);
  }, []);

  useEffect(() => {
    if (readOnly) return;
    const controller = new AbortController();
    request.current = requestId();
    void load(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setPage(next);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error ? reason.message : "Provider transactions could not be loaded.",
          );
        if (
          !controller.signal.aborted &&
          reason instanceof ReviewLoadError &&
          reason.status === 401
        )
          setAuthenticationRequired(true);
      });
    return () => controller.abort();
  }, [load, readOnly, refreshGeneration, scopeKey]);

  useEffect(
    () => () => {
      matchGeneration.current++;
    },
    [scopeKey],
  );
  if (readOnly) return null;
  const searchMatches = async (query: string) => {
    const generation = ++matchGeneration.current;
    setMatchBusy(true);
    setMatchError(undefined);
    try {
      const result = await load(undefined, undefined, query);
      if (generation !== matchGeneration.current) return;
      setMatchCandidates(result.replacementCandidates ?? []);
      setMatchTruncated(result.replacementCandidatesTruncated ?? false);
    } catch (reason) {
      if (generation === matchGeneration.current)
        setMatchError(
          reason instanceof Error ? reason.message : "Imported entries could not be loaded.",
        );
    } finally {
      if (generation === matchGeneration.current) setMatchBusy(false);
    }
  };

  const unavailableReason = (transaction: ApiTransaction): string | undefined => {
    if (transaction.importedSourceId) return "Already imported";
    if (
      transaction.priorImportedSources.some(
        (source) => source.ledgerAccountId !== transaction.ledgerAccountId,
      )
    )
      return "The imported entry belongs to a different account. Review the account mapping.";
    if (transaction.pending && transaction.priorImportedSources.length > 0)
      return "A pending revision cannot replace an imported entry yet";
    if (!(transaction.currency in SUPPORTED_PROVIDER_CURRENCY_EXPONENTS))
      return "Currency is not supported for ledger import";
    if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(transaction.amount))
      return "Amount needs source review";
    const fraction = transaction.amount.split(".")[1] ?? "";
    const exponent = SUPPORTED_PROVIDER_CURRENCY_EXPONENTS[transaction.currency as "USD"];
    if (fraction.slice(exponent).replaceAll("0", "")) return "Amount has unsupported precision";
    return undefined;
  };

  const replacementOptions = (transaction: ApiTransaction) =>
    !transaction.pending && transaction.priorImportedSources.length > 0
      ? transaction.priorImportedSources.map((source, index) => ({
          id: source.sourceId,
          label: `${source.postingStatus === "pending" ? "Pending" : "Posted"} imported entry ${index + 1}`,
        }))
      : [];

  const items: TransactionReviewItem[] = (page?.transactions ?? []).map((transaction) => ({
    id: `${transaction.providerTransactionId}:${transaction.revision}`,
    description: transaction.description,
    postedAt: transaction.postedAt,
    amount: transaction.amount,
    currency: transaction.currency,
    pending: transaction.pending,
    matchReviewRequired: transaction.matchReviewRequired,
    confirmedSeparateEntry:
      separateEntries[`${transaction.providerTransactionId}:${transaction.revision}`] ?? false,
    replacementLabel: matchedLabels[`${transaction.providerTransactionId}:${transaction.revision}`],
    ...(replacementOptions(transaction).length
      ? {
          replacementOptions: replacementOptions(transaction),
          ...(replacements[`${transaction.providerTransactionId}:${transaction.revision}`]
            ? {
                replacementSourceId:
                  replacements[`${transaction.providerTransactionId}:${transaction.revision}`],
              }
            : {}),
        }
      : {}),
    ...(selected[`${transaction.providerTransactionId}:${transaction.revision}`]
      ? { classification: selected[`${transaction.providerTransactionId}:${transaction.revision}`] }
      : {}),
    ...(unavailableReason(transaction)
      ? { unavailableReason: unavailableReason(transaction) }
      : {}),
  }));

  const classify = (id: string, classification: LedgerClassification) =>
    setSelected((current) => ({ ...current, [id]: classification }));
  const replace = (id: string, sourceId: string) =>
    setReplacements((current) => ({ ...current, [id]: sourceId }));

  const confirm = async () => {
    if (!page || matching) return;
    const approvals = page.transactions
      .filter((transaction) => !unavailableReason(transaction))
      .map((transaction) => {
        const id = `${transaction.providerTransactionId}:${transaction.revision}`;
        const classification = selected[id];
        const options = replacementOptions(transaction);
        const replacementSourceId = replacements[id];
        if (options.length > 0 && !replacementSourceId) return null;
        if (transaction.matchReviewRequired && !replacementSourceId && !separateEntries[id])
          return null;
        return classification
          ? {
              providerTransactionId: transaction.providerTransactionId,
              revision: transaction.revision,
              classification,
              ...(replacementSourceId
                ? { replacesSourceId: replacementSourceId }
                : separateEntries[id]
                  ? { confirmedSeparateEntry: true }
                  : {}),
            }
          : null;
      })
      .filter((approval): approval is NonNullable<typeof approval> => approval !== null);
    if (approvals.length === 0) return;
    setBusy(true);
    setError(undefined);
    try {
      const signature = JSON.stringify({ snapshotId, mappingRevision, approvals });
      if (requestSignature.current !== signature) {
        request.current = requestId();
        requestSignature.current = signature;
      }
      const response = await fetch("/api/connections/simplefin/transactions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          localConnectionId,
          providerConnectionId,
          providerAccountId,
          snapshotId,
          mappingRevision,
          requestId: request.current,
          approvals,
        }),
      });
      if (!response.ok) {
        if (response.status === 409) {
          onStale?.();
          throw new ReviewLoadError(
            "This review is stale. Refresh before importing transactions.",
            409,
          );
        }
        if (response.status === 401)
          throw new ReviewLoadError("Sign in to import provider transactions.", 401);
        throw new ReviewLoadError("Provider transactions could not be imported.", response.status);
      }
      onImported?.();
      const completed = new Set(
        approvals.map((item) => `${item.providerTransactionId}:${item.revision}`),
      );
      setSelected((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !completed.has(id))),
      );
      setReplacements((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !completed.has(id))),
      );
      setSeparateEntries((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !completed.has(id))),
      );
      const next = await load(undefined, pageCursors.at(-1));
      setPage(next);
      request.current = requestId();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Provider transactions could not be imported.",
      );
      if (reason instanceof ReviewLoadError && reason.status === 401)
        setAuthenticationRequired(true);
    } finally {
      setBusy(false);
    }
  };

  const changePage = async (direction: "next" | "previous") => {
    if (!page || busy) return;
    const cursors =
      direction === "next"
        ? page.nextCursor
          ? [...pageCursors, page.nextCursor]
          : null
        : pageCursors.length > 1
          ? pageCursors.slice(0, -1)
          : null;
    if (!cursors) return;
    setBusy(true);
    setError(undefined);
    try {
      const next = await load(undefined, cursors.at(-1));
      setPage(next);
      setPageCursors(cursors);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Provider transactions could not be loaded.",
      );
      if (reason instanceof ReviewLoadError && reason.status === 401)
        setAuthenticationRequired(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="md">
      {authenticationRequired && page ? <SignInAction /> : null}
      {matching ? (
        <ProviderReplacementPicker
          transactionDescription={
            page?.transactions.find((t) => `${t.providerTransactionId}:${t.revision}` === matching)
              ?.description ?? "Transaction"
          }
          query={matchQuery}
          onQueryChange={setMatchQuery}
          onSearch={() => void searchMatches(matchQuery)}
          candidates={matchCandidates.filter(
            (candidate) =>
              candidate.providerTransactionId !==
              page?.transactions.find(
                (t) => `${t.providerTransactionId}:${t.revision}` === matching,
              )?.providerTransactionId,
          )}
          truncated={matchTruncated}
          busy={matchBusy}
          error={matchError ?? null}
          onCancel={() => {
            matchGeneration.current++;
            setMatching(null);
          }}
          onSelect={(sourceId) => {
            const candidate = matchCandidates.find((item) => item.sourceId === sourceId);
            if (!candidate) return;
            setReplacements((current) => ({ ...current, [matching]: sourceId }));
            setSeparateEntries((current) => ({ ...current, [matching]: false }));
            setSelected((current) => ({ ...current, [matching]: candidate.classification }));
            setMatchedLabels((current) => ({
              ...current,
              [matching]: `${candidate.description} · ${formatMoneyValue(candidate.amount)}`,
            }));
            matchGeneration.current++;
            setMatching(null);
          }}
        />
      ) : null}
      {page ? (
        <Review
          items={items}
          busy={busy || matching !== null}
          error={error}
          onMatch={(id) => {
            setMatching(id);
            setMatchQuery("");
            setMatchCandidates([]);
            void searchMatches("");
          }}
          onSeparate={(id, confirmed) => {
            setSeparateEntries((current) => ({ ...current, [id]: confirmed }));
          }}
          onClearMatch={(id) => {
            setSeparateEntries((current) => ({ ...current, [id]: true }));
            setReplacements((current) =>
              Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)),
            );
            setMatchedLabels((current) =>
              Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)),
            );
          }}
          onClassify={classify}
          onReplace={replace}
          onConfirm={confirm}
          onRefresh={refresh}
        />
      ) : (
        <Stack gap="sm">
          {error ? (
            <p role="alert">{error}</p>
          ) : (
            <p role="status">Loading provider transactions…</p>
          )}
          {authenticationRequired ? <SignInAction /> : null}
          {error ? (
            <Button variant="secondary" onClick={refresh}>
              Refresh transactions
            </Button>
          ) : null}
        </Stack>
      )}
      {pageCursors.length > 1 ? (
        <Button
          variant="secondary"
          disabled={busy || matching !== null}
          onClick={() => void changePage("previous")}
        >
          Previous transactions
        </Button>
      ) : null}
      {page?.nextCursor ? (
        <Button
          variant="secondary"
          disabled={busy || matching !== null}
          onClick={() => void changePage("next")}
        >
          Next transactions
        </Button>
      ) : null}
    </Stack>
  );
}
