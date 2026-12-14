"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  householdLedgerAccountsView,
  householdPlanView,
  createMortgageHouseholdClient,
  mortgagesView,
} from "../../packages/data/src/mortgage-household-client";
import { broadcastOfflineSessionInvalidation } from "../../packages/data/src/offline-session-invalidation.ts";
import { usePathname } from "next/navigation";

type Session = Readonly<{
  loading: boolean;
  householdId?: string;
  role?: string;
  client?: ReturnType<typeof createMortgageHouseholdClient>;
  prefetch?: () => Promise<void>;
  prefetchedAt?: number;
  invalidate?: () => void;
}>;

const MortgageHouseholdSession = createContext<Session>({ loading: true });

export function MortgageHouseholdSessionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const routeEligible =
    pathname !== "/sign-in" &&
    !pathname.startsWith("/design-preview") &&
    !pathname.startsWith("/workshop");
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [client, setClient] = useState<Session["client"] | null>(null);
  const [loading, setLoading] = useState(true);
  const retained = useRef<{ dispose(): void } | null>(null);
  const identity = useRef<string | null>(null);
  const epoch = useRef(0);
  const mounted = useRef(true);
  const prefetchInFlight = useRef<Promise<void> | null>(null);
  const sessionCheckSerial = useRef(0);
  const [prefetchedAt, setPrefetchedAt] = useState(0);

  useEffect(() => {
    mounted.current = true;
    const abort = new AbortController();
    const clearSession = (broadcast = false) => {
      if (!mounted.current) return;
      if (broadcast) broadcastOfflineSessionInvalidation();
      epoch.current += 1;
      prefetchInFlight.current = null;
      retained.current?.dispose();
      retained.current = null;
      setHouseholdId(null);
      setRole(null);
      setClient(null);
      setPrefetchedAt(0);
      identity.current = null;
      setLoading(false);
    };
    if (!routeEligible) {
      clearSession();
      return () => {
        abort.abort();
        mounted.current = false;
        epoch.current += 1;
        prefetchInFlight.current = null;
        retained.current?.dispose();
        retained.current = null;
      };
    }
    setLoading(true);
    const checkSession = async () => {
      const serial = ++sessionCheckSerial.current;
      try {
        const response = await fetch("/api/session", {
          cache: "no-store",
          signal: abort.signal,
        });
        if (
          !mounted.current ||
          abort.signal.aborted ||
          serial !== sessionCheckSerial.current
        )
          return;
        if (!response.ok) {
          if (response.status === 401 || response.status === 403)
            clearSession(true);
          throw new Error("session");
        }
        const value = (await response.json()) as {
          householdId?: unknown;
          role?: unknown;
        };
        if (
          !mounted.current ||
          abort.signal.aborted ||
          serial !== sessionCheckSerial.current
        )
          return;
        const nextHouseholdId =
          typeof value.householdId === "string" ? value.householdId : null;
        const nextRole = typeof value.role === "string" ? value.role : null;
        const nextIdentity =
          nextHouseholdId && nextRole ? `${nextHouseholdId}:${nextRole}` : null;
        const identityChanged = identity.current !== nextIdentity;
        if (identity.current !== null && identityChanged)
          broadcastOfflineSessionInvalidation();
        epoch.current += 1;
        retained.current?.dispose();
        retained.current = null;
        prefetchInFlight.current = null;
        setHouseholdId(nextHouseholdId);
        setRole(nextRole);
        if (identityChanged)
          setClient(nextHouseholdId ? createMortgageHouseholdClient() : null);
        setPrefetchedAt(0);
        identity.current = nextIdentity;
        setLoading(false);
      } catch {
        if (!abort.signal.aborted && serial === sessionCheckSerial.current)
          clearSession();
      }
    };
    void checkSession();
    const interval = window.setInterval(() => void checkSession(), 60_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void checkSession();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      abort.abort();
      mounted.current = false;
      epoch.current += 1;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      retained.current?.dispose();
      retained.current = null;
    };
  }, [routeEligible]);

  const prefetch = useCallback(async () => {
    if (!routeEligible || !client || !householdId) return;
    if (prefetchInFlight.current) return prefetchInFlight.current;
    const requestEpoch = epoch.current;
    const request = {
      mortgages: { args: { householdId }, view: mortgagesView },
      ledger: { args: { householdId }, view: householdLedgerAccountsView },
      householdPlan: { args: { householdId }, view: householdPlanView },
    } as const;
    const operation = (async () => {
      // Freshness is only established by a successful network response. A cache-first
      // hit can be arbitrarily old while still resolving successfully.
      await client.request(request, { mode: "network-only" });
      if (!mounted.current || requestEpoch !== epoch.current) return;
      retained.current?.dispose();
      retained.current = client.retain(request);
      setPrefetchedAt(Date.now());
    })();
    prefetchInFlight.current = operation;
    try {
      await operation;
    } catch {
      if (mounted.current && requestEpoch === epoch.current) {
        retained.current?.dispose();
        retained.current = null;
        setPrefetchedAt(0);
      }
    } finally {
      if (prefetchInFlight.current === operation)
        prefetchInFlight.current = null;
    }
  }, [client, householdId, routeEligible]);

  const invalidate = useCallback(() => {
    epoch.current += 1;
    prefetchInFlight.current = null;
    retained.current?.dispose();
    retained.current = null;
    setPrefetchedAt(0);
  }, []);

  if (!routeEligible || !client || !householdId)
    return (
      <MortgageHouseholdSession.Provider value={{ loading, invalidate }}>
        {children}
      </MortgageHouseholdSession.Provider>
    );
  return (
    <MortgageHouseholdSession.Provider
      value={{
        loading: false,
        householdId,
        role: role ?? undefined,
        client,
        prefetch,
        prefetchedAt,
        invalidate,
      }}
    >
      {children}
    </MortgageHouseholdSession.Provider>
  );
}

export function useMortgageHouseholdSession() {
  return useContext(MortgageHouseholdSession);
}
