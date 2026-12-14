import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import {
  constants,
  closeSync,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { StorageDatabase } from "../storage/index.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import {
  normalizePatchModelBaseUrl,
  normalizePatchDiscoveredModels,
  validatePatchApiKey,
  validatePatchDiscoveredModel,
  validatePatchModelSettings,
  type PatchDiscoveredModel,
  type PatchModelSettings,
} from "../domain/src/patch-model-settings.ts";

const FAILURE = "Patch model settings are unavailable.";
const SETTINGS_LIMIT = 512 * 1024;
const RESPONSE_LIMIT = 256 * 1024;

export class PatchModelSettingsAuthorizationError extends Error {
  override name = "PatchModelSettingsAuthorizationError";
}

type StoredCatalog = Readonly<{
  baseUrl: string;
  allowPrivateHttp: boolean;
  credentialFingerprint: string;
  models: readonly PatchDiscoveredModel[];
}>;
type Stored = Readonly<{
  settings?: PatchModelSettings;
  apiKey?: string;
  catalog?: StoredCatalog;
  modelMetadata?: PatchDiscoveredModel;
}>;
function configuredPath(filePath: string | undefined): string {
  if (!filePath || !isAbsolute(filePath)) throw new Error(FAILURE);
  const target = resolve(filePath);
  const dir = realpathSync(dirname(target));
  const canonical = resolve(dir, basename(target));
  const repo = realpathSync(resolve(process.cwd()));
  const rel = relative(repo, canonical);
  if (!rel.startsWith(".." + sep) && !isAbsolute(rel)) throw new Error(FAILURE);
  return canonical;
}
function privateDirectory(path: string): string {
  const dir = dirname(path);
  const stat = lstatSync(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o777) !== 0o700)
    throw new Error(FAILURE);
  return resolve(dir);
}
function missing(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function credentialFingerprint(baseUrl: string, allowPrivateHttp: boolean, apiKey: string): string {
  return createHash("sha256")
    .update(`${baseUrl}\0${allowPrivateHttp ? "http" : "https"}\0${apiKey}`)
    .digest("hex");
}

function persistedSettings(value: unknown): PatchModelSettings {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(FAILURE);
  const old = value as Record<string, unknown>;
  // Old files carried UI-controlled tuning/capability fields. Keep the connection,
  // but discard those values and recover an effort only after catalog verification.
  const base = {
    baseUrl: old.baseUrl,
    model: old.model,
    allowPrivateHttp: old.allowPrivateHttp,
  };
  if (typeof old.reasoningEffort === "string") {
    try {
      return validatePatchModelSettings({ ...base, reasoningEffort: old.reasoningEffort });
    } catch {
      // A legacy user-supplied effort is discarded unless matched by the catalog later.
    }
  }
  return validatePatchModelSettings(base);
}

function persistedCatalog(value: unknown): StoredCatalog {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(FAILURE);
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).some(
      (key) => !["baseUrl", "allowPrivateHttp", "credentialFingerprint", "models"].includes(key),
    ) ||
    typeof v.allowPrivateHttp !== "boolean" ||
    typeof v.credentialFingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(v.credentialFingerprint) ||
    !Array.isArray(v.models) ||
    v.models.length > 200
  )
    throw new Error(FAILURE);
  const baseUrl = normalizePatchModelBaseUrl(v.baseUrl, v.allowPrivateHttp);
  return Object.freeze({
    baseUrl,
    allowPrivateHttp: v.allowPrivateHttp,
    credentialFingerprint: v.credentialFingerprint,
    models: Object.freeze(v.models.map(validatePatchDiscoveredModel)),
  });
}

function readCompatibleStored(value: unknown): Stored {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(FAILURE);
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).some((key) => !["settings", "apiKey", "catalog", "modelMetadata"].includes(key))
  )
    throw new Error(FAILURE);
  const settings = v.settings === undefined ? undefined : persistedSettings(v.settings);
  const apiKey = v.apiKey === undefined ? undefined : validatePatchApiKey(v.apiKey);
  if (settings && !apiKey) throw new Error(FAILURE);
  const catalog = v.catalog === undefined ? undefined : persistedCatalog(v.catalog);
  const modelMetadata =
    v.modelMetadata === undefined ? undefined : validatePatchDiscoveredModel(v.modelMetadata);
  return Object.freeze({
    ...(settings ? { settings } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(catalog ? { catalog } : {}),
    ...(modelMetadata ? { modelMetadata } : {}),
  });
}

function matchingCatalog(
  stored: Stored | null,
  baseUrl: string,
  allowPrivateHttp: boolean,
  apiKey: string,
) {
  const catalog = stored?.catalog;
  if (
    !catalog ||
    catalog.baseUrl !== baseUrl ||
    catalog.allowPrivateHttp !== allowPrivateHttp ||
    catalog.credentialFingerprint !== credentialFingerprint(baseUrl, allowPrivateHttp, apiKey)
  )
    return undefined;
  return catalog;
}

function trustedSettings(stored: Stored | null): Readonly<{
  settings?: PatchModelSettings;
  modelMetadata?: PatchDiscoveredModel;
  models: readonly PatchDiscoveredModel[];
}> {
  const settings = stored?.settings;
  const apiKey = stored?.apiKey;
  if (!settings || !apiKey) return Object.freeze({ models: stored?.catalog?.models ?? [] });
  const catalog = matchingCatalog(stored, settings.baseUrl, settings.allowPrivateHttp, apiKey);
  const discoveredModel = catalog?.models.find((model) => model.id === settings.model);
  const modelMetadata =
    discoveredModel &&
    stored?.modelMetadata &&
    JSON.stringify(discoveredModel) === JSON.stringify(stored.modelMetadata)
      ? stored.modelMetadata
      : undefined;
  const reasoningEffort = settings.reasoningEffort;
  const safeEffort =
    reasoningEffort && modelMetadata?.reasoningEfforts?.includes(reasoningEffort)
      ? reasoningEffort
      : undefined;
  const safeSettings = validatePatchModelSettings({
    baseUrl: settings.baseUrl,
    model: settings.model,
    allowPrivateHttp: settings.allowPrivateHttp,
    ...(safeEffort ? { reasoningEffort: safeEffort } : {}),
  });
  return Object.freeze({
    settings: safeSettings,
    ...(modelMetadata ? { modelMetadata } : {}),
    models: catalog?.models ?? Object.freeze([]),
  });
}

function readStored(path: string): Stored | null {
  const target = configuredPath(path);
  try {
    const dir = privateDirectory(target);
    const stat = lstatSync(target);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size > SETTINGS_LIMIT ||
      (stat.mode & 0o777) !== 0o600 ||
      (typeof process.getuid === "function" && stat.uid !== process.getuid())
    )
      throw new Error(FAILURE);
    const fd = openSync(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    let contents: string;
    try {
      const opened = fstatSync(fd);
      if (
        !opened.isFile() ||
        opened.size > SETTINGS_LIMIT ||
        (opened.mode & 0o777) !== 0o600 ||
        (typeof process.getuid === "function" && opened.uid !== process.getuid())
      )
        throw new Error(FAILURE);
      const buf = Buffer.alloc(SETTINGS_LIMIT + 1);
      const count = readSync(fd, buf, 0, buf.length, 0);
      if (count > SETTINGS_LIMIT) throw new Error(FAILURE);
      contents = buf.subarray(0, count).toString("utf8");
    } finally {
      closeSync(fd);
    }
    if (resolve(dirname(target)) !== dir) throw new Error(FAILURE);
    const parsed: unknown = JSON.parse(contents);
    return readCompatibleStored(parsed);
  } catch (error) {
    if (missing(error)) return null;
    throw new Error(FAILURE);
  }
}
function writeStored(path: string, value: Stored) {
  const target = configuredPath(path);
  const dir = privateDirectory(target);
  const tmp = join(dir, `.patch-model-${randomUUID()}.tmp`);
  let fd: number | undefined;
  try {
    const bytes = Buffer.from(JSON.stringify(value), "utf8");
    if (bytes.length > SETTINGS_LIMIT) throw new Error(FAILURE);
    fd = openSync(tmp, "wx", 0o600);
    fchmodSync(fd, 0o600);
    writeFileSync(fd, bytes);
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tmp, target);
    const stat = lstatSync(target);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      (stat.mode & 0o777) !== 0o600 ||
      (typeof process.getuid === "function" && stat.uid !== process.getuid())
    )
      throw new Error(FAILURE);
  } catch {
    if (fd !== undefined) closeSync(fd);
    try {
      unlinkSync(tmp);
    } catch {
      /* best effort */
    }
    throw new Error(FAILURE);
  }
}

/** Returns server-only configuration. Never pass apiKey to a browser response. */
export function readPatchModelSettings(filePath: string | undefined): Readonly<{
  settings: PatchModelSettings;
  apiKey: string;
  modelMetadata?: PatchDiscoveredModel;
  models: readonly PatchDiscoveredModel[];
}> | null {
  if (!filePath) return null;
  const stored = readStored(filePath);
  const trusted = trustedSettings(stored);
  if (!stored?.apiKey || !trusted.settings) return null;
  return Object.freeze({
    settings: trusted.settings,
    apiKey: stored.apiKey,
    ...(trusted.modelMetadata ? { modelMetadata: trusted.modelMetadata } : {}),
    models: trusted.models,
  });
}

async function boundedModels(response: Response): Promise<readonly PatchDiscoveredModel[]> {
  if (!response.ok || !response.body) throw new Error("discovery-failed");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > RESPONSE_LIMIT) {
        await reader.cancel();
        throw new Error("discovery-failed");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("discovery-failed");
  }
  try {
    return normalizePatchDiscoveredModels(parsed);
  } catch {
    throw new Error("discovery-failed");
  }
}

export function createPatchModelSettingsService(options: {
  verifier: AccessIdentityVerifier;
  storage: Pick<StorageDatabase, "getMembership">;
  filePath: string | undefined;
  environment: Record<string, string | undefined>;
  fetch?: typeof fetch;
}) {
  async function authorize(accessToken: string, householdId: string) {
    const actor = await options.verifier.authenticate(accessToken);
    const membership = options.storage.getMembership({ ...actor, householdId });
    if (!membership || membership.householdId !== householdId || membership.role !== "owner")
      throw new PatchModelSettingsAuthorizationError("Household owner access is required.");
  }
  function path() {
    const selected = options.filePath ?? options.environment.YACHT_MODEL_CONFIG_FILE;
    if (options.environment.NODE_ENV === "test" && !selected) throw new Error(FAILURE);
    return selected;
  }
  return Object.freeze({
    async read(input: { accessToken: string; householdId: string }) {
      await authorize(input.accessToken, input.householdId);
      const configPath = path();
      const saved = configPath ? readStored(configPath) : null;
      const trusted = trustedSettings(saved);
      const discovery = saved?.catalog;
      return Object.freeze({
        configured: Boolean(trusted.settings && saved?.apiKey),
        ...(trusted.settings ? { settings: trusted.settings } : {}),
        models: trusted.models.length ? trusted.models : (discovery?.models ?? Object.freeze([])),
        ...(discovery
          ? {
              discovery: {
                baseUrl: discovery.baseUrl,
                allowPrivateHttp: discovery.allowPrivateHttp,
              },
            }
          : {}),
        ...(trusted.modelMetadata ? { modelMetadata: trusted.modelMetadata } : {}),
      });
    },
    async save(input: {
      accessToken: string;
      householdId: string;
      settings: unknown;
      apiKey?: unknown;
    }) {
      await authorize(input.accessToken, input.householdId);
      const settings = validatePatchModelSettings(input.settings);
      const target = path()!;
      const current = readStored(target);
      const apiKey =
        input.apiKey === undefined ? current?.apiKey : validatePatchApiKey(input.apiKey);
      if (!apiKey) throw new TypeError("Enter an API key.");
      const catalog = matchingCatalog(current, settings.baseUrl, settings.allowPrivateHttp, apiKey);
      const modelMetadata = catalog?.models.find((item) => item.id === settings.model);
      if (
        settings.reasoningEffort &&
        !modelMetadata?.reasoningEfforts?.includes(settings.reasoningEffort)
      )
        throw new TypeError("Choose a reasoning effort advertised for this model.");
      const savedSettings = validatePatchModelSettings({
        baseUrl: settings.baseUrl,
        model: settings.model,
        allowPrivateHttp: settings.allowPrivateHttp,
        ...(settings.reasoningEffort ? { reasoningEffort: settings.reasoningEffort } : {}),
      });
      const next: Stored = Object.freeze({
        settings: savedSettings,
        apiKey,
        ...(catalog ? { catalog } : {}),
        ...(modelMetadata ? { modelMetadata } : {}),
      });
      writeStored(target, next);
      const trusted = trustedSettings(next);
      return Object.freeze({
        configured: true,
        settings: trusted.settings,
        models: trusted.models,
        ...(trusted.modelMetadata ? { modelMetadata: trusted.modelMetadata } : {}),
      });
    },
    async discover(input: {
      accessToken: string;
      householdId: string;
      baseUrl: unknown;
      allowPrivateHttp: unknown;
      apiKey?: unknown;
    }) {
      await authorize(input.accessToken, input.householdId);
      if (typeof input.allowPrivateHttp !== "boolean")
        throw new TypeError("Discovery options are invalid.");
      const baseUrl = normalizePatchModelBaseUrl(input.baseUrl, input.allowPrivateHttp);
      const current = readStored(path()!);
      const apiKey =
        input.apiKey === undefined ? current?.apiKey : validatePatchApiKey(input.apiKey);
      if (!apiKey) throw new TypeError("Enter an API key.");
      const url = new URL(`${baseUrl}/models`);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      let models: readonly PatchDiscoveredModel[];
      try {
        const response = await (options.fetch ?? fetch)(url, {
          method: "GET",
          headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
          redirect: "error",
          signal: controller.signal,
        });
        models = await boundedModels(response);
      } catch {
        throw new Error("discovery-failed");
      } finally {
        clearTimeout(timeout);
      }
      await authorize(input.accessToken, input.householdId);
      const target = path()!;
      const currentAfterFetch = readStored(target);
      const catalog: StoredCatalog = Object.freeze({
        baseUrl,
        allowPrivateHttp: input.allowPrivateHttp,
        credentialFingerprint: credentialFingerprint(baseUrl, input.allowPrivateHttp, apiKey),
        models,
      });
      const next: Stored = Object.freeze({
        ...(currentAfterFetch?.settings ? { settings: currentAfterFetch.settings } : {}),
        ...(currentAfterFetch?.apiKey ? { apiKey: currentAfterFetch.apiKey } : {}),
        catalog,
        ...(currentAfterFetch?.modelMetadata
          ? { modelMetadata: currentAfterFetch.modelMetadata }
          : {}),
      });
      writeStored(target, next);
      return Object.freeze({ models });
    },
    async clear(input: { accessToken: string; householdId: string }) {
      await authorize(input.accessToken, input.householdId);
      const target = configuredPath(path()!);
      privateDirectory(target);
      try {
        unlinkSync(target);
      } catch (error) {
        if (!missing(error)) throw new Error(FAILURE);
      }
      return Object.freeze({ configured: false });
    },
  });
}
