"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { OfflinePlanSummary } from "../../packages/ui/offline-plan-summary";
import {
  OfflineDeviceControls as OfflineDeviceControlsView,
  type OfflineDeviceControlsState,
} from "../../packages/ui/offline-device-controls";
import { OfflineEnvelopeRepository } from "../../packages/data/src/offline-envelope-repository.ts";
import {
  OfflinePlanController,
  type OfflineVerificationKey,
} from "../../packages/data/src/offline-plan-controller.ts";
import {
  createOfflineRecoverySecret,
  decodeOfflineRecoverySecret,
} from "../../packages/security/offline-recovery.ts";
import { enrollOfflinePrf, unlockOfflinePrf } from "../../packages/security/offline-prf.ts";
import { createOfflineLockChannel } from "../../packages/security/offline-lock-channel.ts";
import type { OfflineAuthorizedPlan } from "../../packages/security/offline-authorization.ts";
import { verifyOfflineAuthorization } from "../../packages/security/offline-authorization.ts";
import type { OfflineEnvelopeContext } from "../../packages/security/offline-envelope.ts";

const POINTER_KEY = "yacht-club:offline-device";

type Pointer = Readonly<{ householdBinding: string; deviceId: string }>;
type Operation = Readonly<{ generation: number; signal: AbortSignal }>;
type UnlockMethod = "prf" | "recovery";

function deviceId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  try {
    return btoa(String.fromCharCode(...bytes))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  } finally {
    bytes.fill(0);
  }
}

function readPointer(binding: string): Pointer | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const value = JSON.parse(localStorage.getItem(POINTER_KEY) ?? "null") as unknown;
    if (
      value &&
      typeof value === "object" &&
      (value as Pointer).householdBinding === binding &&
      typeof (value as Pointer).deviceId === "string"
    )
      return value as Pointer;
  } catch {
    // A malformed pointer is treated as absent; the encrypted record remains inaccessible.
  }
  return null;
}

function readAnyPointer(): Pointer | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const value = JSON.parse(localStorage.getItem(POINTER_KEY) ?? "null") as unknown;
    if (
      value &&
      typeof value === "object" &&
      typeof (value as Pointer).householdBinding === "string" &&
      typeof (value as Pointer).deviceId === "string"
    )
      return value as Pointer;
  } catch {
    return null;
  }
  return null;
}

function pointerText(pointer: Pointer): string {
  return JSON.stringify(pointer);
}

function isExpired(context: OfflineEnvelopeContext, now = Date.now()): boolean {
  return now >= Date.parse(context.expiresAt);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Offline access could not be updated.";
}

function responseError(status: number, fallback: string): Error & { status?: number } {
  const error = new Error(fallback) as Error & { status?: number };
  error.status = status;
  return error;
}

export function OfflineDeviceControls({
  householdBinding,
  offlineOnly = false,
}: {
  householdBinding?: string;
  offlineOnly?: boolean;
}) {
  const [binding] = useState(() => householdBinding ?? readAnyPointer()?.householdBinding ?? "");
  const [state, setState] = useState<OfflineDeviceControlsState>({ kind: "loading" });
  const [recoveryInput, setRecoveryInput] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projection, setProjection] = useState<ReturnType<OfflinePlanController["read"]>>(null);
  const controllerRef = useRef<OfflinePlanController | null>(null);
  const repositoryRef = useRef<OfflineEnvelopeRepository | null>(null);
  const contextRef = useRef<OfflineEnvelopeContext | null>(null);
  const deviceRef = useRef("");
  const mountedRef = useRef(false);
  const generationRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const pointerRef = useRef<Pointer | null>(null);
  const expiryTimerRef = useRef<number | null>(null);
  const channelRef = useRef<ReturnType<typeof createOfflineLockChannel> | null>(null);
  const keyMethodRef = useRef<UnlockMethod>("recovery");
  const bindingRef = useRef(binding);

  const current = (operation: Operation) =>
    mountedRef.current && generationRef.current === operation.generation;
  const begin = (): Operation => {
    generationRef.current += 1;
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    return { generation: generationRef.current, signal: abort.signal };
  };
  const clearTimer = () => {
    if (expiryTimerRef.current !== null) window.clearTimeout(expiryTimerRef.current);
    expiryTimerRef.current = null;
  };
  const lockLocal = (broadcast: boolean) => {
    generationRef.current += 1;
    abortRef.current?.abort();
    clearTimer();
    controllerRef.current?.lock();
    setProjection(null);
    setSecret(null);
    setRecoveryInput("");
    setBusy(false);
    const context = contextRef.current;
    if (context && !isExpired(context)) scheduleExpiry(context, "locked", keyMethodRef.current);
    else if (context) setState({ kind: "expired" });
    else setState({ kind: offlineOnly ? "unavailable" : "ready" });
    if (broadcast) channelRef.current?.lock();
  };
  const ensureRuntime = (nextBinding: string) => {
    if (controllerRef.current && bindingRef.current === nextBinding) return;
    const repository = new OfflineEnvelopeRepository({
      householdBinding: nextBinding,
      deviceId: deviceRef.current,
    });
    const controller = new OfflinePlanController({
      householdBinding: nextBinding,
      deviceId: deviceRef.current,
      repository,
    });
    repositoryRef.current?.close();
    controllerRef.current?.lock();
    repositoryRef.current = repository;
    controllerRef.current = controller;
    bindingRef.current = nextBinding;
    channelRef.current?.dispose();
    channelRef.current = createOfflineLockChannel({
      householdBinding: nextBinding,
      lock: () => {
        // A replaced channel must not lock the newly enrolled household.
        if (mountedRef.current && controllerRef.current === controller) lockLocal(false);
      },
    });
  };
  function scheduleExpiry(
    context: OfflineEnvelopeContext,
    kind: "locked" | "unlocked",
    keyMethod: UnlockMethod,
  ) {
    contextRef.current = context;
    clearTimer();
    const delay = Date.parse(context.expiresAt) - Date.now();
    if (delay <= 0) {
      lockLocal(false);
      return;
    }
    expiryTimerRef.current = window.setTimeout(() => {
      lockLocal(false);
    }, delay);
    keyMethodRef.current = keyMethod;
    setState({ kind, asOf: context.asOf, expiresAt: context.expiresAt, keyMethod });
  }

  const ensureRuntimeForEffect = useEffectEvent(ensureRuntime);
  const lockFromEffect = useEffectEvent(lockLocal);
  const scheduleExpiryForEffect = useEffectEvent(scheduleExpiry);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    const generation = ++generationRef.current;
    const initialization = new AbortController();
    const isCurrent = () => active && generationRef.current === generation;
    const existing = readPointer(binding);
    const id = existing?.deviceId ?? deviceId();
    deviceRef.current = id;
    pointerRef.current = existing;
    if (binding) ensureRuntimeForEffect(binding);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") lockFromEffect(true);
    };
    const onPageHide = () => lockFromEffect(true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    const initialize = async () => {
      try {
        const stored = await repositoryRef.current?.getDevice();
        if (!isCurrent()) return;
        if (stored) {
          contextRef.current = stored.envelope.context;
          keyMethodRef.current = stored.wrappedKey.context.keyMethod;
          if (isExpired(stored.envelope.context)) setState({ kind: "expired" });
          else
            scheduleExpiryForEffect(
              stored.envelope.context,
              "locked",
              stored.wrappedKey.context.keyMethod,
            );
          return;
        }
        if (offlineOnly || !navigator.onLine) {
          setState({ kind: "unavailable" });
          return;
        }
        const response = await fetch("/api/offline/capability", {
          credentials: "include",
          cache: "no-store",
          signal: initialization.signal,
        });
        if (!isCurrent()) return;
        if (response.status === 503) {
          setState({ kind: "server-unavailable" });
          return;
        }
        if (!response.ok) throw responseError(response.status, "Offline access is unavailable.");
        const capability = (await response.json()) as { available?: unknown };
        setState({ kind: capability.available === true ? "ready" : "server-unavailable" });
      } catch (reason) {
        if (isCurrent()) {
          setState({ kind: "unavailable" });
          setError(errorText(reason));
        }
      }
    };
    void initialize();
    return () => {
      active = false;
      initialization.abort();
      mountedRef.current = false;
      generationRef.current += 1;
      abortRef.current?.abort();
      controllerRef.current?.lock();
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      channelRef.current?.dispose?.();
      repositoryRef.current?.close();
      controllerRef.current = null;
      repositoryRef.current = null;
      channelRef.current = null;
    };
  }, [binding, offlineOnly]);

  const beginRecovery = () => {
    setError(null);
    setRecoveryInput("");
    const next = createOfflineRecoverySecret();
    setSecret(next);
    setState({ kind: "recovery", secret: next });
  };

  const fetchEnrollment = async (operation: Operation) => {
    const currentRecord = await repositoryRef.current?.getDevice();
    if (!current(operation)) return null;
    const keyResponse = await fetch("/api/offline/key", {
      credentials: "include",
      cache: "no-store",
      signal: operation.signal,
    });
    if (!keyResponse.ok) throw responseError(keyResponse.status, "Offline access is unavailable.");
    const verificationKey = (await keyResponse.json()) as OfflineVerificationKey;
    const snapshotResponse = await fetch("/api/offline/snapshot", {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId: deviceRef.current }),
      signal: operation.signal,
    });
    if (!snapshotResponse.ok)
      throw responseError(snapshotResponse.status, "Could not save an offline snapshot.");
    const snapshot = (await snapshotResponse.json()) as OfflineAuthorizedPlan;
    if (!current(operation)) return null;
    if (householdBinding && snapshot.context.householdBinding !== householdBinding)
      throw new Error("The offline snapshot belongs to another household.");
    ensureRuntime(snapshot.context.householdBinding);
    const repository = repositoryRef.current!;
    const stored =
      currentRecord?.envelope.context.householdBinding === snapshot.context.householdBinding
        ? currentRecord
        : await repository.getDevice();
    if (!current(operation)) return null;
    return {
      snapshot,
      verificationKey,
      expectedSnapshotId: stored?.envelope.context.snapshotId ?? null,
      pointer: { householdBinding: snapshot.context.householdBinding, deviceId: deviceRef.current },
      oldPointer: localStorage.getItem(POINTER_KEY),
    };
  };

  const commitEnrollment = async (
    enrollment: Awaited<ReturnType<typeof fetchEnrollment>>,
    operation: Operation,
    material: Uint8Array,
    keyMethod: UnlockMethod,
    prf?: NonNullable<Parameters<OfflinePlanController["enroll"]>[0]["prf"]>,
  ) => {
    if (!enrollment || !current(operation)) return false;
    const pointer = pointerText(enrollment.pointer);
    localStorage.setItem(POINTER_KEY, pointer);
    pointerRef.current = enrollment.pointer;
    try {
      await controllerRef.current!.enroll({
        snapshot: enrollment.snapshot,
        verificationKey: enrollment.verificationKey,
        unlockMaterial: material,
        keyMethod,
        ...(prf ? { prf } : {}),
        expectedSnapshotId: enrollment.expectedSnapshotId,
      });
    } catch (reason) {
      if (localStorage.getItem(POINTER_KEY) === pointer) {
        if (enrollment.oldPointer === null) localStorage.removeItem(POINTER_KEY);
        else localStorage.setItem(POINTER_KEY, enrollment.oldPointer);
        pointerRef.current = enrollment.oldPointer ? readPointer(binding) : null;
      }
      throw reason;
    }
    if (!current(operation)) return false;
    scheduleExpiry(enrollment.snapshot.context, "locked", keyMethod);
    return true;
  };

  const enrollSnapshot = async ({
    operation,
    material,
    keyMethod,
    prf,
  }: {
    operation: Operation;
    material: Uint8Array;
    keyMethod: UnlockMethod;
    prf?: NonNullable<Parameters<OfflinePlanController["enroll"]>[0]["prf"]>;
  }) => {
    return commitEnrollment(await fetchEnrollment(operation), operation, material, keyMethod, prf);
  };

  const beginPasskey = async () => {
    const operation = begin();
    setBusy(true);
    setError(null);
    let material: Uint8Array | null = null;
    try {
      const enrollment = await fetchEnrollment(operation);
      if (!enrollment) return;
      const passkey = await enrollOfflinePrf({ signal: operation.signal });
      material = passkey.unlockMaterial;
      if (!current(operation)) return;
      await commitEnrollment(enrollment, operation, material, "prf", passkey.metadata);
      if (current(operation)) {
        setError(null);
        setRecoveryInput("");
      }
    } catch (reason) {
      if (current(operation)) setError(errorText(reason));
    } finally {
      material?.fill(0);
      if (current(operation)) setBusy(false);
    }
  };

  const confirmRecovery = async () => {
    if (state.kind !== "recovery" || !secret) return;
    const operation = begin();
    setBusy(true);
    setError(null);
    let expected: Uint8Array | null = null;
    let supplied: Uint8Array | null = null;
    try {
      expected = decodeOfflineRecoverySecret(secret);
      supplied = decodeOfflineRecoverySecret(recoveryInput);
      if (
        expected.length !== supplied.length ||
        expected.some((byte, index) => byte !== supplied![index])
      )
        throw new Error("Check the recovery key.");
      if (offlineOnly || !navigator.onLine) throw new Error("Connect to set up offline access.");
      await enrollSnapshot({ operation, material: supplied, keyMethod: "recovery" });
      if (!current(operation)) return;
      setSecret(null);
      setRecoveryInput("");
    } catch (reason) {
      if (current(operation)) setError(errorText(reason));
    } finally {
      expected?.fill(0);
      supplied?.fill(0);
      if (current(operation)) setBusy(false);
    }
  };

  const unlock = async () => {
    if (state.kind !== "locked" || (state.keyMethod === "recovery" && !recoveryInput.trim()))
      return;
    const operation = begin();
    setBusy(true);
    setError(null);
    let material: Uint8Array | null = null;
    try {
      const stored = await repositoryRef.current?.getDevice();
      if (!current(operation)) return;
      if (!stored) throw new Error("This device has no stored offline snapshot.");
      const keyMethod = stored.wrappedKey.context.keyMethod;
      if (keyMethod === "prf") {
        if (!stored.wrappedKey.context.prf)
          throw new Error("Stored passkey encryption metadata is invalid.");
        material = await unlockOfflinePrf(stored.wrappedKey.context.prf, {
          signal: operation.signal,
        });
      } else {
        material = decodeOfflineRecoverySecret(recoveryInput);
      }
      if (!current(operation)) return;
      if (navigator.onLine && !offlineOnly) {
        const keyResponse = await fetch("/api/offline/key", {
          credentials: "include",
          cache: "no-store",
          signal: operation.signal,
        });
        if (keyResponse.status === 401 || keyResponse.status === 403) {
          lockLocal(true);
          setError("Sign in again to unlock this device.");
          return;
        }
        if (!keyResponse.ok)
          throw responseError(keyResponse.status, "Offline access is unavailable.");
        const verificationKey = (await keyResponse.json()) as OfflineVerificationKey;
        const snapshotResponse = await fetch("/api/offline/snapshot", {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ deviceId: deviceRef.current }),
          signal: operation.signal,
        });
        if (snapshotResponse.status === 401 || snapshotResponse.status === 403) {
          lockLocal(true);
          setError("Sign in again to unlock this device.");
          return;
        }
        if (!snapshotResponse.ok)
          throw responseError(snapshotResponse.status, "Could not refresh the offline snapshot.");
        const snapshot = (await snapshotResponse.json()) as OfflineAuthorizedPlan;
        const currentRecord = await repositoryRef.current!.getDevice();
        if (!currentRecord) throw new Error("This device has no stored offline snapshot.");
        if (
          currentRecord.envelope.context.householdBinding !== snapshot.context.householdBinding ||
          currentRecord.envelope.context.deviceId !== snapshot.context.deviceId
        )
          throw new Error("The offline snapshot belongs to another household.");
        if (verificationKey.keyId !== snapshot.authorization.keyId)
          throw new Error("The current offline signing key is not trusted.");
        const publicKey = await crypto.subtle.importKey(
          "jwk",
          verificationKey.publicKey,
          { name: "ECDSA", namedCurve: "P-256" },
          false,
          ["verify"],
        );
        await verifyOfflineAuthorization(snapshot, publicKey, snapshot.context, new Date());
        if (!current(operation)) return;
        const projection = await controllerRef.current!.unlock(material);
        if (!current(operation)) return;
        if (!projection) throw new Error("This device has no stored offline snapshot.");
        setProjection(projection);
        scheduleExpiry(currentRecord.envelope.context, "unlocked", keyMethod);
      } else {
        const projection = await controllerRef.current!.unlock(material);
        if (!current(operation)) return;
        const context = contextRef.current;
        if (!projection || !context)
          throw new Error("This offline snapshot could not be unlocked.");
        setProjection(projection);
        scheduleExpiry(context, "unlocked", keyMethod);
      }
      setRecoveryInput("");
    } catch (reason) {
      if (current(operation) && !(reason instanceof DOMException && reason.name === "AbortError"))
        setError(errorText(reason));
    } finally {
      material?.fill(0);
      if (current(operation)) setBusy(false);
    }
  };

  const deleteDevice = async () => {
    lockLocal(true);
    const operation = begin();
    const repository = repositoryRef.current!;
    const pointer = pointerText({
      householdBinding: bindingRef.current,
      deviceId: deviceRef.current,
    });
    setBusy(true);
    setError(null);
    try {
      await repository.deleteDevice();
      if (localStorage.getItem(POINTER_KEY) === pointer) localStorage.removeItem(POINTER_KEY);
      if (!current(operation)) return;
      pointerRef.current = null;
      contextRef.current = null;
      setProjection(null);
      setSecret(null);
      setRecoveryInput("");
      setState({ kind: offlineOnly ? "unavailable" : "ready" });
    } catch (reason) {
      if (current(operation)) setError(errorText(reason));
    } finally {
      if (current(operation)) setBusy(false);
    }
  };

  const visibleProjection = state.kind === "unlocked" ? projection : null;
  const viewState: OfflineDeviceControlsState =
    offlineOnly && state.kind === "expired" ? { kind: "expired", offline: true } : state;
  return (
    <>
      <OfflineDeviceControlsView
        state={viewState.kind === "recovery" && secret ? { kind: "recovery", secret } : viewState}
        recoveryInput={recoveryInput}
        busy={busy}
        error={error}
        onRecoveryInputChange={setRecoveryInput}
        onBeginRecovery={beginRecovery}
        onBeginPasskey={() => void beginPasskey()}
        onConfirmRecovery={() => void confirmRecovery()}
        onCancel={() => {
          setSecret(null);
          setRecoveryInput("");
          setState(
            contextRef.current
              ? { kind: "locked", ...contextRef.current, keyMethod: keyMethodRef.current }
              : { kind: "ready" },
          );
        }}
        onUnlock={() => void unlock()}
        onLock={() => lockLocal(true)}
        onDelete={() => void deleteDevice()}
      />
      {visibleProjection ? <OfflinePlanSummary plan={visibleProjection} /> : null}
    </>
  );
}
