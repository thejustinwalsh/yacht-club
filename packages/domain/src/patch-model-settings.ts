export type PatchModelSettings = Readonly<{
  baseUrl: string;
  model: string;
  allowPrivateHttp: boolean;
  reasoningEffort?: string;
}>;

/** Public, normalized provider facts; never accepted from a settings save. */
export type PatchDiscoveredModel = Readonly<{
  id: string;
  reasoningEfforts?: readonly string[];
  reasoning?: boolean;
  contextWindow?: number;
  maxTokens?: number;
}>;

export type PatchModelSettingsInput = Readonly<{
  settings: unknown;
  apiKey?: unknown;
}>;

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,127}$/;
const EFFORT = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const MAX_CONTEXT_WINDOW = 10_000_000;
const MAX_OUTPUT_TOKENS = 1_000_000;

export function normalizePatchModelBaseUrl(value: unknown, allowPrivateHttp: boolean): string {
  if (typeof value !== "string" || value.length > 2048)
    throw new TypeError("Model URL is invalid.");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError("Model URL is invalid.");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !["https:", "http:"].includes(url.protocol)
  )
    throw new TypeError("Model URL must not contain credentials, query, or fragment.");
  if (url.protocol === "http:" && !allowPrivateHttp)
    throw new TypeError("Private HTTP must be explicitly enabled.");
  if (url.pathname.split("/").some((part) => part === "." || part === ".."))
    throw new TypeError("Model URL is invalid.");
  return url.href.replace(/\/$/, "");
}

export function validatePatchModelSettings(value: unknown): PatchModelSettings {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new TypeError("Model settings are invalid.");
  const v = value as Record<string, unknown>;
  const allowed = new Set(["baseUrl", "model", "allowPrivateHttp", "reasoningEffort"]);
  if (Object.keys(v).some((key) => !allowed.has(key)) || typeof v.allowPrivateHttp !== "boolean")
    throw new TypeError("Model settings are invalid.");
  if (typeof v.model !== "string" || !MODEL_ID.test(v.model))
    throw new TypeError("Model ID is invalid.");
  if (
    v.reasoningEffort !== undefined &&
    (typeof v.reasoningEffort !== "string" || !EFFORT.test(v.reasoningEffort))
  )
    throw new TypeError("Reasoning effort is invalid.");
  return Object.freeze({
    baseUrl: normalizePatchModelBaseUrl(v.baseUrl, v.allowPrivateHttp),
    model: v.model,
    allowPrivateHttp: v.allowPrivateHttp,
    ...(v.reasoningEffort === undefined ? {} : { reasoningEffort: v.reasoningEffort }),
  });
}

function optionalInteger(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : undefined;
}

function metadataObject(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function firstInteger(
  objects: readonly (Record<string, unknown> | undefined)[],
  keys: readonly string[],
  max: number,
) {
  for (const object of objects) {
    if (!object) continue;
    for (const key of keys) {
      const value = optionalInteger(object[key], 1, max);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

function effortList(
  objects: readonly (Record<string, unknown> | undefined)[],
): readonly string[] | undefined {
  for (const object of objects) {
    if (!object) continue;
    for (const key of ["reasoningEfforts", "reasoning_efforts", "supported_reasoning_efforts"]) {
      const value = object[key];
      if (value === undefined) continue;
      if (!Array.isArray(value) || value.length > 32) return undefined;
      const seen = new Set<string>();
      const normalized: string[] = [];
      for (const effort of value) {
        if (typeof effort !== "string" || !EFFORT.test(effort) || seen.has(effort))
          return undefined;
        seen.add(effort);
        normalized.push(effort);
      }
      return normalized.length ? Object.freeze(normalized) : undefined;
    }
  }
  return undefined;
}

function nestedReasoningEffortList(
  objects: readonly (Record<string, unknown> | undefined)[],
): readonly string[] | undefined {
  for (const object of objects) {
    if (!object) continue;
    const key = ["efforts", "supported_efforts", "allowed_options"].find(
      (candidate) => object[candidate] !== undefined,
    );
    if (!key) continue;
    const value = object[key];
    if (!Array.isArray(value) || value.length > 32) continue;
    const seen = new Set<string>();
    const normalized: string[] = [];
    let valid = true;
    for (const entry of value) {
      const effort = key === "efforts" ? metadataObject(entry)?.value : entry;
      if (typeof effort !== "string" || !EFFORT.test(effort) || seen.has(effort)) {
        valid = false;
        break;
      }
      seen.add(effort);
      normalized.push(effort);
    }
    if (valid && normalized.length) return Object.freeze(normalized);
  }
  return undefined;
}

function stringEffortList(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value) || value.length > 32) return undefined;
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const effort of value) {
    if (typeof effort !== "string" || !EFFORT.test(effort) || seen.has(effort)) return undefined;
    seen.add(effort);
    normalized.push(effort);
  }
  return normalized.length ? Object.freeze(normalized) : undefined;
}

function hasUnsupportedReasoning(
  item: Record<string, unknown>,
  capabilities: Record<string, unknown> | undefined,
  reasoningMetadata: readonly (Record<string, unknown> | undefined)[],
): boolean {
  return (
    item.reasoning === false ||
    capabilities?.reasoning === false ||
    reasoningMetadata.some((reasoning) => reasoning?.supported === false)
  );
}

export function validatePatchDiscoveredModel(value: unknown): PatchDiscoveredModel {
  const v = metadataObject(value);
  if (
    !v ||
    Object.keys(v).some(
      (key) => !["id", "reasoningEfforts", "reasoning", "contextWindow", "maxTokens"].includes(key),
    )
  )
    throw new TypeError("Discovered model metadata is invalid.");
  if (typeof v.id !== "string" || !MODEL_ID.test(v.id))
    throw new TypeError("Discovered model ID is invalid.");
  if (
    v.reasoningEfforts !== undefined &&
    (!Array.isArray(v.reasoningEfforts) ||
      v.reasoningEfforts.length < 1 ||
      v.reasoningEfforts.length > 32 ||
      v.reasoningEfforts.some((item) => typeof item !== "string" || !EFFORT.test(item)) ||
      new Set(v.reasoningEfforts).size !== v.reasoningEfforts.length)
  )
    throw new TypeError("Discovered reasoning efforts are invalid.");
  if (v.reasoning !== undefined && typeof v.reasoning !== "boolean")
    throw new TypeError("Discovered reasoning capability is invalid.");
  if (
    v.contextWindow !== undefined &&
    optionalInteger(v.contextWindow, 1, MAX_CONTEXT_WINDOW) === undefined
  )
    throw new TypeError("Discovered context size is invalid.");
  if (v.maxTokens !== undefined && optionalInteger(v.maxTokens, 1, MAX_OUTPUT_TOKENS) === undefined)
    throw new TypeError("Discovered output limit is invalid.");
  return Object.freeze({
    id: v.id,
    ...(v.reasoningEfforts === undefined
      ? {}
      : { reasoningEfforts: Object.freeze([...v.reasoningEfforts] as string[]) }),
    ...(v.reasoning === undefined ? {} : { reasoning: v.reasoning }),
    ...(v.contextWindow === undefined ? {} : { contextWindow: v.contextWindow as number }),
    ...(v.maxTokens === undefined ? {} : { maxTokens: v.maxTokens as number }),
  });
}

/**
 * Extract allowlisted `/models` metadata. Efforts come from root or `capabilities`
 * `reasoningEfforts`, `reasoning_efforts`, or `supported_reasoning_efforts` arrays,
 * or from explicit reasoning objects at the root, in `capabilities`, or in
 * `router.capabilities`. Those objects accept Hermes `supported_efforts` and
 * `allowed_options` string arrays, and `{ supported, efforts: [{ value }] }`.
 * The explicit `x_yamadori.reasoning_effort.values` extension is also accepted.
 * Reasoning support comes
 * from those advertised `supported` booleans, root/capabilities booleans, or an
 * advertised `supported_parameters` entry. Context accepts root/`architecture` context_window,
 * context_length, contextWindow, or contextLength. Output limits accept root or
 * `top_provider` max_tokens, max_output_tokens, or max_completion_tokens. Unknown
 * fields, including sampling defaults, are discarded.
 */
export function normalizePatchDiscoveredModels(value: unknown): readonly PatchDiscoveredModel[] {
  const envelope = metadataObject(value);
  if (!envelope || !Array.isArray(envelope.data) || envelope.data.length > 200)
    throw new TypeError("Model catalog is invalid.");
  const result: PatchDiscoveredModel[] = [];
  const ids = new Set<string>();
  for (const raw of envelope.data) {
    const item = metadataObject(raw);
    if (!item || typeof item.id !== "string" || !MODEL_ID.test(item.id) || ids.has(item.id))
      throw new TypeError("Model catalog is invalid.");
    ids.add(item.id);
    const capabilities = metadataObject(item.capabilities);
    const router = metadataObject(item.router);
    const routerCapabilities = metadataObject(router?.capabilities);
    const architecture = metadataObject(item.architecture);
    const provider = metadataObject(item.top_provider);
    const yamadori = metadataObject(item.x_yamadori);
    const yamadoriReasoningEffort = metadataObject(yamadori?.reasoning_effort);
    const reasoningMetadata = [
      metadataObject(item.reasoning),
      metadataObject(capabilities?.reasoning),
      metadataObject(routerCapabilities?.reasoning),
    ];
    const unsupported = hasUnsupportedReasoning(item, capabilities, reasoningMetadata);
    const efforts = unsupported
      ? undefined
      : (effortList([item, capabilities]) ??
        nestedReasoningEffortList(reasoningMetadata) ??
        stringEffortList(yamadoriReasoningEffort?.values));
    const supported = item.supported_parameters;
    const explicitlySupported = reasoningMetadata.some(
      (reasoning) => reasoning?.supported === true,
    );
    const reasoning = unsupported
      ? false
      : typeof item.reasoning === "boolean"
        ? item.reasoning
        : typeof capabilities?.reasoning === "boolean"
          ? capabilities.reasoning
          : explicitlySupported ||
              (Array.isArray(supported) &&
                supported.some((entry) => entry === "reasoning" || entry === "reasoning_effort")) ||
              Boolean(efforts)
            ? true
            : undefined;
    result.push(
      validatePatchDiscoveredModel({
        id: item.id,
        ...(efforts ? { reasoningEfforts: efforts } : {}),
        ...(reasoning === undefined ? {} : { reasoning }),
        ...(() => {
          const contextWindow = firstInteger(
            [item, architecture],
            ["context_window", "context_length", "contextWindow", "contextLength"],
            MAX_CONTEXT_WINDOW,
          );
          return contextWindow === undefined ? {} : { contextWindow };
        })(),
        ...(() => {
          const maxTokens = firstInteger(
            [item, provider],
            ["max_tokens", "max_output_tokens", "max_completion_tokens"],
            MAX_OUTPUT_TOKENS,
          );
          return maxTokens === undefined ? {} : { maxTokens };
        })(),
      }),
    );
  }
  return Object.freeze(result);
}

export function validatePatchApiKey(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 8192 ||
    /[\r\n\0]/.test(value) ||
    value.trim() !== value
  )
    throw new TypeError("API key is invalid.");
  return value;
}
