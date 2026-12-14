import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { readPatchModelSettings } from "../server/patch-model-settings.ts";
import type { PatchModelConfig } from "../agent/pi-durable-runtime.ts";
import { ConfigurationError } from "./config.ts";

/** Server-only configuration. Never serialize this object into a client response. */
export function readModelConfig(
  env: Record<string, string | undefined>,
  readSecret: (path: string) => string = (path) => readFileSync(path, "utf8"),
): PatchModelConfig | null {
  // A managed household connection is authoritative, including after disconnect.
  // Never silently revive legacy environment credentials when its file is absent.
  const managedFile = env.YACHT_MODEL_CONFIG_FILE?.trim();
  if (managedFile) {
    try {
      const stored = readPatchModelSettings(managedFile);
      if (!stored) return null;
      const { allowPrivateHttp: _httpOptIn, ...settings } = stored.settings;
      const metadata = stored.modelMetadata;
      return {
        ...settings,
        reasoning: metadata?.reasoning ?? Boolean(metadata?.reasoningEfforts?.length),
        ...(metadata?.contextWindow === undefined ? {} : { contextWindow: metadata.contextWindow }),
        ...(metadata?.maxTokens === undefined ? {} : { maxTokens: metadata.maxTokens }),
        apiKey: stored.apiKey,
      };
    } catch {
      throw new ConfigurationError("Patch model settings could not be read.");
    }
  }
  const baseUrl = env.YACHT_MODEL_BASE_URL?.trim();
  const model = env.YACHT_MODEL_ID?.trim();
  const reasoningEffort = env.YACHT_MODEL_REASONING_EFFORT?.trim() || undefined;
  if (
    reasoningEffort !== undefined &&
    reasoningEffort !== "low" &&
    reasoningEffort !== "medium" &&
    reasoningEffort !== "high"
  )
    throw new ConfigurationError("Model reasoning effort must be low, medium, or high.");
  const keyFile = env.YACHT_MODEL_API_KEY_FILE?.trim();
  if (!baseUrl && !model && !keyFile) return null;
  if (!baseUrl || !model || !keyFile)
    throw new ConfigurationError("Configure the model URL, model ID, and API key file together.");
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new ConfigurationError("Invalid model URL.");
  }
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new ConfigurationError(
      "Model URL must use HTTP(S) without embedded credentials, query, or fragment.",
    );
  if (url.protocol === "http:" && env.YACHT_MODEL_ALLOW_PRIVATE_HTTP !== "true")
    throw new ConfigurationError(
      "HTTP model endpoints require explicit private-network configuration.",
    );
  if (!isAbsolute(keyFile))
    throw new ConfigurationError("Model API key file must use an absolute path.");
  let apiKey: string;
  try {
    apiKey = readSecret(keyFile).trim();
  } catch {
    throw new ConfigurationError("Model API key file could not be read.");
  }
  if (!apiKey || /[\r\n]/.test(apiKey) || apiKey.length > 8192)
    throw new ConfigurationError("Model API key file is invalid.");
  return {
    baseUrl: url.href.replace(/\/$/, ""),
    model,
    apiKey,
    ...(reasoningEffort ? { reasoningEffort: reasoningEffort } : {}),
  };
}
