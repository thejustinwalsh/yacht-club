"use client";
import { useEffect, useRef, useState } from "react";
import {
  createSentenceSpeechBridge,
  type SentenceSpeechBridge,
  type SpeechBridgeSnapshot,
} from "../../packages/agent/sentence-speech";
import {
  createWebGpuSpeechSink,
  type WebGpuSpeechSink,
  type WebGpuSpeechSnapshot,
} from "../../packages/agent/webgpu-speech";
const mutePreferenceKey = "yacht-club.patch.muted";

export function usePatchSpeech() {
  const [enabled, updateEnabled] = useState(true);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const [bridge, setBridge] = useState<SentenceSpeechBridge | null>(null);
  const [state, setState] = useState<SpeechBridgeSnapshot | null>(null);
  const [modelState, setModelState] = useState<WebGpuSpeechSnapshot | null>(null);
  const sinkRef = useRef<WebGpuSpeechSink | null>(null);
  const bridgeRef = useRef<SentenceSpeechBridge | null>(null);
  const applyEnabled = (value: boolean) => {
    enabledRef.current = value;
    updateEnabled(value);
    if (!value) {
      bridgeRef.current?.cancel();
      sinkRef.current?.cancel();
    }
  };
  const setEnabled = (value: boolean) => {
    applyEnabled(value);
    try {
      localStorage.setItem(mutePreferenceKey, String(!value));
    } catch {
      // The current session still respects mute when storage is unavailable.
    }
  };
  useEffect(() => {
    try {
      applyEnabled(localStorage.getItem(mutePreferenceKey) !== "true");
    } catch {
      // Voice defaults on; storage is an optional preference convenience.
    }
    const syncPreference = (event: StorageEvent) => {
      if (event.key === mutePreferenceKey || event.key === null) {
        try {
          if (event.storageArea === localStorage) {
            applyEnabled(localStorage.getItem(mutePreferenceKey) !== "true");
          }
        } catch {
          /* Keep the current session preference. */
        }
      }
    };
    window.addEventListener("storage", syncPreference);
    return () => window.removeEventListener("storage", syncPreference);
  }, []);
  useEffect(() => {
    const sink = createWebGpuSpeechSink();
    sinkRef.current = sink;
    const next = createSentenceSpeechBridge(sink, { maxQueuedSentences: 8 });
    bridgeRef.current = next;
    setBridge(next);
    setState(next.getSnapshot());
    setModelState(sink.getSnapshot());
    const unsubscribe = next.subscribe(() => setState(next.getSnapshot()));
    const unsubscribeModel = sink.subscribe(() => setModelState(sink.getSnapshot()));
    const hidden = () => {
      if (document.hidden) {
        next.cancel();
        sink.cancel();
      }
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      unsubscribe();
      unsubscribeModel();
      document.removeEventListener("visibilitychange", hidden);
      next.dispose();
      sink.dispose();
      sinkRef.current = null;
      bridgeRef.current = null;
    };
  }, []);
  useEffect(() => {
    if (!enabled) {
      bridge?.cancel();
      sinkRef.current?.cancel();
    }
  }, [enabled, bridge]);
  return {
    bridge,
    state,
    modelState,
    failure:
      enabled && (modelState?.phase === "error" || modelState?.phase === "unsupported")
        ? {
            phase: modelState.phase,
            message: modelState.message ?? "Local voice is unavailable.",
            retryable: modelState.phase === "error",
          }
        : null,
    enabled,
    setEnabled,
    enabledRef,
    unlock: () => {
      if (!enabledRef.current) return Promise.resolve();
      const sink = sinkRef.current;
      if (!sink) return Promise.resolve();
      // Resume and begin local preload inside the calling gesture. Failures are
      // retained in modelState/failure for the UI instead of disappearing into
      // an unhandled event-handler rejection.
      return sink
        .unlock()
        .then(() => (enabledRef.current ? sink.load() : undefined))
        .catch(() => undefined);
    },
    load: () => sinkRef.current?.load() ?? Promise.reject(new Error("Voice is initializing.")),
    cancel: () => {
      bridge?.cancel();
      sinkRef.current?.cancel();
    },
    pause: async () => {
      bridgeRef.current?.pause();
      try {
        await sinkRef.current?.pause();
      } catch {
        // The sink publishes a UI-safe error snapshot; event handlers stay rejection-free.
      }
    },
    resume: async () => {
      try {
        await sinkRef.current?.resume();
        bridgeRef.current?.resume();
      } catch {
        // Keep the bridge paused until audio resumes successfully.
      }
    },
    replay: (turnId: string, text: string) => {
      if (!enabledRef.current || !bridgeRef.current || !text.trim()) return;
      bridgeRef.current.replayText(turnId, text);
    },
  };
}
