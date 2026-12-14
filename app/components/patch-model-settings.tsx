"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";

import { Button, Cluster, FieldGroup, Stack, Status } from "../../packages/ui";
import { Field } from "../../packages/ui/field";
import { SelectField } from "../../packages/ui/select";
import { tokens } from "../../packages/ui/tokens.stylex";
import type {
  PatchDiscoveredModel,
  PatchModelSettings as PatchModelSettingsValues,
} from "../../packages/domain/src/patch-model-settings";

type ModelSettingsResponse = Readonly<{
  configured: boolean;
  settings?: PatchModelSettingsValues;
  models: readonly PatchDiscoveredModel[];
}>;
type Operation = "load" | "discover" | "save" | "clear" | null;

const styles = stylex.create({
  root: { display: "grid", gap: tokens.space4, maxWidth: "48rem", minWidth: 0 },
  heading: {
    margin: 0,
    color: tokens.colorText,
    fontFamily: tokens.fontHeading,
    fontSize: "1.25rem",
    fontWeight: 650,
    letterSpacing: "-0.025em",
    lineHeight: 1.2,
    textWrap: "balance",
  },
  intro: { margin: 0, color: tokens.colorTextMuted, fontSize: ".875rem", lineHeight: 1.45 },
  fields: {
    display: "grid",
    gap: tokens.space3,
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 16rem), 1fr))",
  },
  full: { gridColumn: "1 / -1" },
  check: {
    display: "flex",
    alignItems: "center",
    gap: tokens.space2,
    minHeight: 44,
    color: tokens.colorText,
    fontSize: ".875rem",
    lineHeight: 1.35,
  },
  checkbox: { width: 18, height: 18, accentColor: tokens.colorPrimary, flex: "0 0 auto" },
  actions: { display: "flex", flexWrap: "wrap", gap: tokens.space2, alignItems: "center" },
  unavailable: { margin: 0, color: tokens.colorTextMuted, fontSize: ".875rem", lineHeight: 1.45 },
});

function isSettingsResponse(value: unknown): value is ModelSettingsResponse {
  if (
    typeof value !== "object" ||
    value === null ||
    !("configured" in value) ||
    typeof value.configured !== "boolean"
  )
    return false;
  if (
    !("models" in value) ||
    !Array.isArray(value.models) ||
    !value.models.every(isDiscoveredModel)
  )
    return false;
  if (!("settings" in value) || value.settings === undefined) return true;
  return isModelSettings(value.settings);
}

function isModelSettings(value: unknown): value is PatchModelSettingsValues {
  return (
    typeof value === "object" &&
    value !== null &&
    "baseUrl" in value &&
    typeof value.baseUrl === "string" &&
    "model" in value &&
    typeof value.model === "string" &&
    "allowPrivateHttp" in value &&
    typeof value.allowPrivateHttp === "boolean"
  );
}

function isDiscoveredModel(value: unknown): value is PatchDiscoveredModel {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "string"
  )
    return false;
  return (
    (!("reasoningEfforts" in value) ||
      value.reasoningEfforts === undefined ||
      (Array.isArray(value.reasoningEfforts) &&
        value.reasoningEfforts.every((effort) => typeof effort === "string"))) &&
    (!("reasoning" in value) ||
      value.reasoning === undefined ||
      typeof value.reasoning === "boolean") &&
    (!("contextWindow" in value) ||
      value.contextWindow === undefined ||
      typeof value.contextWindow === "number") &&
    (!("maxTokens" in value) ||
      value.maxTokens === undefined ||
      typeof value.maxTokens === "number")
  );
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function requestError(response: Response, body: unknown, action: "read" | "write"): string {
  if (response.status === 401) return "Sign in to manage Patch’s model.";
  if (response.status === 403) return "Managed by household owner.";
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
  )
    return body.error;
  return action === "read"
    ? "Patch model settings could not be loaded."
    : "Patch model settings could not be saved.";
}

function abortOutstandingRequests(requests: Set<AbortController>) {
  for (const request of requests) request.abort();
  requests.clear();
}

function defaultReasoningEffort(efforts: readonly string[] | undefined): string {
  return efforts?.includes("minimal") ? "minimal" : "";
}

export function PatchModelSettings({ embedded = false }: { embedded?: boolean }) {
  const [configured, setConfigured] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [allowPrivateHttp, setAllowPrivateHttp] = useState(false);
  const [models, setModels] = useState<readonly PatchDiscoveredModel[]>([]);
  const [discoveryBaseUrl, setDiscoveryBaseUrl] = useState<string | null>(null);
  const [discoveryFailed, setDiscoveryFailed] = useState(false);
  const [reasoningEffort, setReasoningEffort] = useState("");
  const [operation, setOperation] = useState<Operation>("load");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ownerOnly, setOwnerOnly] = useState(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const secretInput = useRef<HTMLInputElement>(null);
  const requests = useRef(new Set<AbortController>());

  const load = useCallback(async (signal?: AbortSignal, initial = false) => {
    const requestId = ++generation.current;
    const ownedController = signal === undefined ? new AbortController() : undefined;
    if (ownedController) requests.current.add(ownedController);
    const requestSignal = signal ?? ownedController?.signal;
    if (!requestSignal) return;
    if (!initial) {
      setOperation("load");
      setError(null);
      setOwnerOnly(false);
    }
    try {
      const response = await fetch("/api/assistant/model", {
        method: "GET",
        cache: "no-store",
        signal: requestSignal,
      });
      const body = await readJson(response);
      if (!mounted.current || requestId !== generation.current) return;
      if (!response.ok) {
        if (response.status === 403) {
          setOwnerOnly(true);
          setOperation(null);
          return;
        }
        throw new Error(requestError(response, body, "read"));
      }
      if (!isSettingsResponse(body)) throw new Error("Patch model settings could not be loaded.");
      setConfigured(body.configured);
      setLoaded(true);
      setModels(body.models);
      if (body.settings) {
        setBaseUrl(body.settings.baseUrl);
        setModel(body.settings.model);
        setAllowPrivateHttp(body.settings.allowPrivateHttp);
        setDiscoveryBaseUrl(body.settings.baseUrl);
        const efforts = body.models.find(
          (entry) => entry.id === body.settings?.model,
        )?.reasoningEfforts;
        const savedEffort = body.settings.reasoningEffort ?? "";
        setReasoningEffort(
          efforts?.includes(savedEffort) ? savedEffort : defaultReasoningEffort(efforts),
        );
      }
      setOperation(null);
    } catch (caught) {
      if (!mounted.current || requestSignal.aborted || requestId !== generation.current) return;
      setError(
        caught instanceof Error ? caught.message : "Patch model settings could not be loaded.",
      );
      setOperation(null);
    } finally {
      if (ownedController) requests.current.delete(ownedController);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const controller = new AbortController();
    const outstandingRequests = requests.current;
    queueMicrotask(() => {
      if (mounted.current) void load(controller.signal, true);
    });
    return () => {
      mounted.current = false;
      generation.current += 1;
      controller.abort();
      abortOutstandingRequests(outstandingRequests);
    };
  }, [load]);

  const privateHttpOnly = /^http:\/\//i.test(baseUrl.trim());
  const busy = operation !== null;
  const selectedModel =
    discoveryBaseUrl === baseUrl.trim() ? models.find((entry) => entry.id === model) : undefined;
  const effortOptions = selectedModel?.reasoningEfforts ?? [];
  const selectedEffort = effortOptions.includes(reasoningEffort) ? reasoningEffort : "";

  function chooseModel(id: string) {
    const changed = id !== model;
    setModel(id);
    const nextModel = models.find((entry) => entry.id === id);
    if (changed || !nextModel?.reasoningEfforts?.includes(reasoningEffort)) {
      setReasoningEffort(defaultReasoningEffort(nextModel?.reasoningEfforts));
    }
  }

  async function discover() {
    const requestId = ++generation.current;
    const controller = new AbortController();
    requests.current.add(controller);
    setOperation("discover");
    setError(null);
    setNotice(null);
    setDiscoveryFailed(false);
    try {
      const response = await fetch("/api/assistant/model", {
        method: "POST",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "discover",
          baseUrl: baseUrl.trim(),
          allowPrivateHttp: privateHttpOnly && allowPrivateHttp,
          ...(apiKey ? { apiKey } : {}),
        }),
        signal: controller.signal,
      });
      const body = await readJson(response);
      if (!mounted.current || requestId !== generation.current) return;
      if (!response.ok) throw new Error(requestError(response, body, "write"));
      const found: PatchDiscoveredModel[] =
        typeof body === "object" && body !== null && "models" in body && Array.isArray(body.models)
          ? body.models.filter(isDiscoveredModel)
          : [];
      setModels(found);
      setDiscoveryBaseUrl(baseUrl.trim());
      const selected = found.find((entry) => entry.id === model);
      if (!selected?.reasoningEfforts?.includes(reasoningEffort)) {
        setReasoningEffort(defaultReasoningEffort(selected?.reasoningEfforts));
      }
      if (found.length === 0) {
        setDiscoveryFailed(true);
        setNotice("No models returned. Enter a model ID below.");
      }
      setOperation(null);
    } catch (caught) {
      if (!mounted.current || controller.signal.aborted || requestId !== generation.current) return;
      setDiscoveryFailed(true);
      setNotice("Model discovery is unavailable. Enter a model ID below.");
      setError(
        caught instanceof Error && caught.message !== "Patch model settings could not be saved."
          ? caught.message
          : null,
      );
      setOperation(null);
    } finally {
      requests.current.delete(controller);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanBaseUrl = baseUrl.trim();
    const cleanModel = model.trim();
    if (!cleanBaseUrl || !cleanModel) {
      setError("Add an endpoint and model ID to continue.");
      return;
    }
    const secret = apiKey;
    setApiKey("");
    if (secretInput.current) secretInput.current.value = "";
    const selectedModel =
      discoveryBaseUrl === cleanBaseUrl
        ? models.find((entry) => entry.id === cleanModel)
        : undefined;
    const selectedEffort = selectedModel?.reasoningEfforts?.includes(reasoningEffort)
      ? reasoningEffort
      : undefined;
    const settings: PatchModelSettingsValues = {
      baseUrl: cleanBaseUrl,
      model: cleanModel,
      allowPrivateHttp: privateHttpOnly && allowPrivateHttp,
      ...(selectedEffort ? { reasoningEffort: selectedEffort } : {}),
    };
    const requestId = ++generation.current;
    const controller = new AbortController();
    requests.current.add(controller);
    setOperation("save");
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/assistant/model", {
        method: "POST",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "save", settings, ...(secret ? { apiKey: secret } : {}) }),
        signal: controller.signal,
      });
      const body = await readJson(response);
      if (!mounted.current || requestId !== generation.current) return;
      if (!response.ok) throw new Error(requestError(response, body, "write"));
      setConfigured(true);
      setNotice("Patch model settings saved.");
      setOperation(null);
    } catch (caught) {
      if (!mounted.current || controller.signal.aborted || requestId !== generation.current) return;
      setError(
        caught instanceof Error ? caught.message : "Patch model settings could not be saved.",
      );
      setOperation(null);
    } finally {
      requests.current.delete(controller);
    }
  }

  async function clear() {
    setApiKey("");
    if (secretInput.current) secretInput.current.value = "";
    const requestId = ++generation.current;
    const controller = new AbortController();
    requests.current.add(controller);
    setOperation("clear");
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/assistant/model", {
        method: "POST",
        cache: "no-store",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "clear" }),
        signal: controller.signal,
      });
      const body = await readJson(response);
      if (!mounted.current || requestId !== generation.current) return;
      if (!response.ok) throw new Error(requestError(response, body, "write"));
      setConfigured(false);
      setBaseUrl("");
      setModel("");
      setAllowPrivateHttp(false);
      setModels([]);
      setDiscoveryBaseUrl(null);
      setReasoningEffort("");
      setNotice("Patch model disconnected.");
      setOperation(null);
    } catch (caught) {
      if (!mounted.current || controller.signal.aborted || requestId !== generation.current) return;
      setError(caught instanceof Error ? caught.message : "Patch model could not be disconnected.");
      setOperation(null);
    } finally {
      requests.current.delete(controller);
    }
  }

  if (ownerOnly) return <p {...stylex.props(styles.unavailable)}>Managed by household owner.</p>;

  return (
    <section
      {...stylex.props(styles.root)}
      aria-labelledby={embedded ? undefined : "patch-model-heading"}
      aria-label={embedded ? "Patch model settings" : undefined}
      aria-busy={busy}
    >
      {!embedded ? (
        <Stack gap="xs">
          <h2 id="patch-model-heading" {...stylex.props(styles.heading)}>
            Patch model
          </h2>
          <p {...stylex.props(styles.intro)}>Choose the model shared by your household.</p>
        </Stack>
      ) : null}
      {operation === "load" && !loaded ? (
        <Status tone="neutral">Loading model settings…</Status>
      ) : null}
      {error ? <Status tone="danger">{error}</Status> : null}
      {notice ? (
        <Status
          tone={notice.includes("saved") || notice.includes("disconnected") ? "success" : "neutral"}
        >
          {notice}
        </Status>
      ) : null}
      {!loaded && operation !== "load" && error ? (
        <Button variant="secondary" size="compact" onClick={() => void load()}>
          Retry
        </Button>
      ) : null}
      {loaded ? (
        <form onSubmit={(event) => void save(event)}>
          <Stack gap="md">
            <FieldGroup legend="Connection" bordered={false}>
              <div {...stylex.props(styles.fields)}>
                <Field
                  label="Endpoint"
                  hint="OpenAI-compatible model service"
                  className={stylex.props(styles.full).className}
                >
                  <input
                    type="url"
                    autoComplete="url"
                    inputMode="url"
                    required
                    value={baseUrl}
                    onChange={(event) => {
                      const next = event.target.value;
                      if (next.trim() !== discoveryBaseUrl) {
                        if (models.some((entry) => entry.id === model)) setModel("");
                        setModels([]);
                        setDiscoveryBaseUrl(null);
                        setDiscoveryFailed(false);
                        setReasoningEffort("");
                      }
                      setBaseUrl(next);
                    }}
                    disabled={busy}
                    placeholder="https://…"
                  />
                </Field>
                {privateHttpOnly ? (
                  <label {...stylex.props(styles.check, styles.full)}>
                    <input
                      {...stylex.props(styles.checkbox)}
                      type="checkbox"
                      checked={allowPrivateHttp}
                      onChange={(event) => setAllowPrivateHttp(event.target.checked)}
                      disabled={busy}
                    />
                    Private-network HTTP
                  </label>
                ) : null}
                <Field label="API key" className={stylex.props(styles.full).className}>
                  <input
                    ref={secretInput}
                    type="password"
                    autoComplete="new-password"
                    placeholder={configured ? "•••••••• · Key saved" : "Enter API key"}
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    disabled={busy}
                  />
                </Field>
                <div {...stylex.props(styles.full, styles.actions)}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="compact"
                    onClick={() => void discover()}
                    disabled={busy || !baseUrl.trim()}
                  >
                    Find models
                  </Button>
                </div>
                {models.length > 0 && !discoveryFailed && discoveryBaseUrl === baseUrl.trim() ? (
                  <SelectField
                    label="Available models"
                    value={models.some((entry) => entry.id === model) ? model : ""}
                    onChange={chooseModel}
                    options={models.map(({ id }) => ({ id, label: id }))}
                    placeholder="Choose a model"
                    disabled={busy}
                  />
                ) : null}
                <Field
                  label="Model"
                  hint={
                    models.length
                      ? "Enter a model ID manually if needed"
                      : "Enter a model ID if discovery is unavailable"
                  }
                  className={stylex.props(styles.full).className}
                >
                  <input
                    type="text"
                    autoComplete="off"
                    required
                    value={model}
                    onChange={(event) => chooseModel(event.target.value)}
                    disabled={busy}
                    placeholder="Model ID"
                  />
                </Field>
                <div {...stylex.props(styles.full)}>
                  <SelectField
                    label="Reasoning effort"
                    hint={
                      effortOptions.length
                        ? "Minimal is selected by default when available."
                        : "Effort choices appear when discovery advertises them; otherwise the endpoint default is used."
                    }
                    value={selectedEffort}
                    onChange={(value) => {
                      if (effortOptions.includes(value)) setReasoningEffort(value);
                    }}
                    options={effortOptions.map((effort) => ({ id: effort, label: effort }))}
                    placeholder="Use endpoint default"
                    disabled={busy || effortOptions.length === 0}
                  />
                </div>
              </div>
            </FieldGroup>

            <Cluster gap="sm">
              <Button type="submit" disabled={busy}>
                {operation === "save" ? "Saving…" : "Save model"}
              </Button>
              {configured ? (
                <Button type="button" variant="quiet" onClick={() => void clear()} disabled={busy}>
                  {operation === "clear" ? "Disconnecting…" : "Disconnect"}
                </Button>
              ) : null}
            </Cluster>
          </Stack>
        </form>
      ) : null}
    </section>
  );
}
