import { randomUUID } from "node:crypto";
import {
  constants,
  closeSync,
  fstatSync,
  fchmodSync,
  lstatSync,
  fsyncSync,
  openSync,
  realpathSync,
  readSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { environmentKind } from "../http/environment.ts";

export type AlpacaCredentials = Readonly<{ keyId: string; secretKey: string }>;
const FAILURE = "Alpaca credentials are unavailable.";
const KEY_ID = /^[A-Za-z0-9_-]{1,128}$/;
const SECRET = /^[A-Za-z0-9_-]{1,256}$/;

export function validateAlpacaCredentials(value: unknown): AlpacaCredentials {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !("keyId" in value) ||
    !("secretKey" in value) ||
    typeof value.keyId !== "string" ||
    typeof value.secretKey !== "string" ||
    !KEY_ID.test(value.keyId) ||
    !SECRET.test(value.secretKey)
  )
    throw new TypeError("Enter a valid Alpaca key and secret.");
  return Object.freeze({ keyId: value.keyId, secretKey: value.secretKey });
}

function configuredPath(filePath: string | undefined): string {
  if (!filePath || !isAbsolute(filePath)) throw new Error(FAILURE);
  const target = resolve(filePath);
  const directory = resolve(dirname(target));
  const canonicalDirectory = realpathSync(directory);
  const canonicalTarget = resolve(canonicalDirectory, basename(target));
  const root = realpathSync(resolve(process.cwd()));
  const withinRepository = relative(root, canonicalTarget);
  if (!withinRepository.startsWith(".." + sep) && !isAbsolute(withinRepository))
    throw new Error(FAILURE);
  return canonicalTarget;
}

function privateDirectory(filePath: string): string {
  const directory = dirname(filePath);
  const stat = lstatSync(directory);
  if (!stat.isDirectory() || (stat.mode & 0o777) !== 0o700) throw new Error(FAILURE);
  return resolve(directory);
}

function isMissing(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

function readFileCredentials(filePath: string): AlpacaCredentials | null {
  const target = configuredPath(filePath);
  try {
    const directory = privateDirectory(target);
    const stat = lstatSync(target);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size > 1024 ||
      (stat.mode & 0o777) !== 0o600 ||
      (typeof process.getuid === "function" && stat.uid !== process.getuid())
    )
      throw new Error(FAILURE);
    if (resolve(dirname(target)) !== directory) throw new Error(FAILURE);
    const descriptor = openSync(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    let contents: string;
    try {
      const opened = fstatSync(descriptor);
      if (
        !opened.isFile() ||
        opened.size > 1024 ||
        (opened.mode & 0o777) !== 0o600 ||
        (typeof process.getuid === "function" && opened.uid !== process.getuid())
      )
        throw new Error(FAILURE);
      const bytes = Buffer.alloc(1025);
      const count = readSync(descriptor, bytes, 0, bytes.length, 0);
      if (count > 1024) throw new Error(FAILURE);
      contents = bytes.subarray(0, count).toString("utf8");
    } finally {
      closeSync(descriptor);
    }
    return validateAlpacaCredentials(JSON.parse(contents));
  } catch (error) {
    if (isMissing(error)) return null;
    throw new Error(FAILURE);
  }
}

export function alpacaCredentialsConfigured(options: {
  filePath: string | undefined;
  environment: Record<string, string | undefined>;
}): boolean {
  if (environmentKind(options.environment) === "synthetic" || !options.filePath) return false;
  return readFileCredentials(options.filePath) !== null;
}

export function loadAlpacaCredentials(options: {
  filePath: string | undefined;
  environment: Record<string, string | undefined>;
}): AlpacaCredentials {
  if (environmentKind(options.environment) === "synthetic" || !options.filePath)
    throw new Error(FAILURE);
  const credentials = readFileCredentials(options.filePath);
  if (!credentials) throw new Error(FAILURE);
  return credentials;
}

/** Atomic, owner-only, server-path-selected credential storage. */
export function saveAlpacaCredentials(options: {
  filePath: string | undefined;
  environment: Record<string, string | undefined>;
  credentials: unknown;
}): void {
  if (environmentKind(options.environment) === "synthetic" || !options.filePath)
    throw new Error(FAILURE);
  const credentials = validateAlpacaCredentials(options.credentials);
  const target = configuredPath(options.filePath);
  const directory = privateDirectory(target);
  const tempPath = join(directory, `.alpaca-${randomUUID()}.tmp`);
  let descriptor: number | undefined;
  try {
    const bytes = Buffer.from(JSON.stringify(credentials), "utf8");
    descriptor = openSync(tempPath, "wx", 0o600);
    fchmodSync(descriptor, 0o600);
    writeFileSync(descriptor, bytes);
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    renameSync(tempPath, target);
    const finalStat = lstatSync(target);
    if (
      !finalStat.isFile() ||
      finalStat.isSymbolicLink() ||
      (finalStat.mode & 0o777) !== 0o600 ||
      (typeof process.getuid === "function" && finalStat.uid !== process.getuid())
    )
      throw new Error(FAILURE);
  } catch {
    if (descriptor !== undefined) closeSync(descriptor);
    try {
      unlinkSync(tempPath);
    } catch {
      /* Best-effort cleanup without exposing the path. */
    }
    throw new Error(FAILURE);
  }
}
