/**
 * Operator-only encrypted SQLite backup and restore utility.
 *
 * The encrypted envelope is deliberately small and versioned:
 *   magic (4) | version (1) | scrypt salt (16) | AES-GCM IV (12) | ciphertext | tag (16)
 *
 * It accepts a passphrase from YACHT_BACKUP_KEY or an owner-only key file. It
 * never prints the key, database contents, or filesystem paths.
 */
import { backup, DatabaseSync } from "node:sqlite";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import {
  chmodSync,
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { finished } from "node:stream/promises";

const MAGIC = Buffer.from("YCBK");
const VERSION = 1;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + 1 + SALT_BYTES + IV_BYTES;
const PRIVATE_MODE_MASK = 0o077;

export class BackupOperationError extends Error {
  override name = "BackupOperationError";
}

export interface BackupSqliteOptions {
  readonly sourcePath: string;
  readonly outputPath: string;
  readonly key: string;
}

export interface RestoreSqliteOptions {
  readonly inputPath: string;
  readonly destinationPath: string;
  readonly key: string;
}

/** Creates an online SQLite snapshot, validates it, then publishes its encrypted form atomically. */
export async function backupSqlite(options: BackupSqliteOptions): Promise<void> {
  const sourcePath = requiredAbsolutePath(options.sourcePath, "source");
  const outputPath = requiredAbsolutePath(options.outputPath, "output");
  const outputDirectory = parentDirectory(outputPath);
  assertRegularFile(sourcePath, "source");
  assertNewDestination(outputPath, "output");

  const snapshotPath = temporaryPath(outputDirectory, "sqlite-snapshot");
  const encryptedPath = temporaryPath(outputDirectory, "encrypted-backup");
  let completed = false;
  try {
    // node:sqlite overwrites an existing backup target. Pre-create this private
    // temporary file so a process umask can never expose an in-progress plaintext snapshot.
    createPrivateEmptyFile(snapshotPath);
    const salt = randomBytes(SALT_BYTES);
    const encryptionKey = deriveKey(options.key, salt);
    try {
      const source = new DatabaseSync(sourcePath, {
        readOnly: true,
        timeout: 5_000,
      });
      try {
        await backup(source, snapshotPath, { rate: 100 });
      } finally {
        source.close();
      }
      chmodSync(snapshotPath, 0o600);
      validateSqliteSnapshot(snapshotPath);
      await encryptFile(snapshotPath, encryptedPath, encryptionKey, salt);
      publishNewFile(encryptedPath, outputPath);
      completed = true;
    } finally {
      encryptionKey.fill(0);
    }
  } finally {
    const snapshotCleanupFailed = cleanupTemporary(snapshotPath);
    const encryptedCleanupFailed = cleanupTemporary(encryptedPath);
    const cleanupFailed = snapshotCleanupFailed || encryptedCleanupFailed;
    if (completed && cleanupFailed) {
      throw new BackupOperationError("Backup completed but secure temporary cleanup failed.");
    }
  }
}

/** Authenticates, decrypts, and validates a backup before atomically creating a new database file. */
export async function restoreSqlite(options: RestoreSqliteOptions): Promise<void> {
  const inputPath = requiredAbsolutePath(options.inputPath, "input");
  const destinationPath = requiredAbsolutePath(options.destinationPath, "destination");
  const destinationDirectory = parentDirectory(destinationPath);
  assertRegularFile(inputPath, "input");
  assertNewDestination(destinationPath, "destination");

  const restoredPath = temporaryPath(destinationDirectory, "sqlite-restore");
  let completed = false;
  try {
    const { header, salt, iv, tag, ciphertextStart, ciphertextEnd } = readEnvelope(inputPath);
    const key = deriveKey(options.key, salt);
    try {
      await decryptFile(
        inputPath,
        restoredPath,
        header,
        iv,
        tag,
        key,
        ciphertextStart,
        ciphertextEnd,
      );
    } finally {
      key.fill(0);
    }
    chmodSync(restoredPath, 0o600);
    validateSqliteSnapshot(restoredPath);
    // A restored budget may predate requests already made to the provider.
    // Persist the conservative hold inside the same file before publication.
    const recovery = new DatabaseSync(restoredPath);
    try {
      recovery.exec(
        "PRAGMA journal_mode=DELETE; CREATE TABLE IF NOT EXISTS durable_runtime_state (key TEXT PRIMARY KEY, blocked_until_ms INTEGER NOT NULL)",
      );
      recovery
        .prepare(
          "INSERT INTO durable_runtime_state VALUES ('restore', ?) ON CONFLICT(key) DO UPDATE SET blocked_until_ms=max(blocked_until_ms, excluded.blocked_until_ms)",
        )
        .run(Date.now() + 86400000);
    } finally {
      recovery.close();
    }
    publishNewFile(restoredPath, destinationPath);
    completed = true;
  } finally {
    const cleanupFailed = cleanupTemporary(restoredPath);
    if (completed && cleanupFailed) {
      throw new BackupOperationError("Restore completed but secure temporary cleanup failed.");
    }
  }
}

/** Reads an operator key from a private file or environment without printing it. */
export function readBackupKey(
  options: Readonly<{
    keyFile?: string;
    env?: Record<string, string | undefined>;
  }>,
): string {
  if (options.keyFile) {
    const keyFile = requiredAbsolutePath(options.keyFile, "key file");
    const details = lstatSync(keyFile);
    if (!details.isFile() || details.isSymbolicLink()) {
      throw new BackupOperationError("Backup key file must be a regular file.");
    }
    if ((details.mode & PRIVATE_MODE_MASK) !== 0) {
      throw new BackupOperationError("Backup key file must not be readable by group or others.");
    }
    return normalizeKey(readFileSync(keyFile, "utf8"));
  }
  return normalizeKey(options.env?.YACHT_BACKUP_KEY ?? process.env.YACHT_BACKUP_KEY ?? "");
}

function normalizeKey(value: string): string {
  // A final newline is conventional for a file secret. Do not trim other whitespace.
  const normalized = value.endsWith("\r\n")
    ? value.slice(0, -2)
    : value.endsWith("\n")
      ? value.slice(0, -1)
      : value;
  if (Buffer.byteLength(normalized, "utf8") < 16) {
    throw new BackupOperationError("Backup key must contain at least 16 UTF-8 bytes.");
  }
  return normalized;
}

function deriveKey(secret: string, salt: Buffer): Buffer {
  return scryptSync(secret, salt, 32, {
    N: 16_384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
}

function requiredAbsolutePath(value: string, label: string): string {
  if (!value || !isAbsolute(value)) {
    throw new BackupOperationError(
      `${label[0]?.toUpperCase()}${label.slice(1)} path must be absolute.`,
    );
  }
  return resolve(value);
}

function parentDirectory(path: string): string {
  const directory = dirname(path);
  const details = statSync(directory);
  if (!details.isDirectory()) throw new BackupOperationError("Backup parent must be a directory.");
  return directory;
}

function assertRegularFile(path: string, label: string): void {
  const details = lstatSync(path);
  if (!details.isFile() || details.isSymbolicLink()) {
    throw new BackupOperationError(
      `${label[0]?.toUpperCase()}${label.slice(1)} must be a regular file.`,
    );
  }
}

function assertNewDestination(path: string, label: string): void {
  if (existsSync(path)) {
    throw new BackupOperationError(
      `${label[0]?.toUpperCase()}${label.slice(1)} already exists; refusing to overwrite it.`,
    );
  }
}

function temporaryPath(directory: string, purpose: string): string {
  return resolve(directory, `.${purpose}-${process.pid}-${randomBytes(12).toString("hex")}.tmp`);
}

function createPrivateEmptyFile(path: string): void {
  const descriptor = openSync(path, "wx", 0o600);
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  chmodSync(path, 0o600);
}

function validateSqliteSnapshot(path: string): void {
  const database = new DatabaseSync(path, { readOnly: true, timeout: 5_000 });
  try {
    const integrityRows = database.prepare("PRAGMA integrity_check").all();
    if (integrityRows.length !== 1 || integrityRows[0]?.integrity_check !== "ok") {
      throw new BackupOperationError("SQLite integrity check failed.");
    }
    if (database.prepare("PRAGMA foreign_key_check").all().length !== 0) {
      throw new BackupOperationError("SQLite foreign key check failed.");
    }
    const names = new Set(
      database
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => (typeof row.name === "string" ? row.name : "")),
    );
    if (!names.has("schema_migrations") || !names.has("households")) {
      throw new BackupOperationError("SQLite schema is not a Yacht Club storage database.");
    }

    const appVersions = database
      .prepare("SELECT version FROM schema_migrations")
      .all()
      .map((row) => row.version)
      .filter((version): version is number => typeof version === "number");
    const required = new Set<string>();
    if (Math.max(0, ...appVersions) >= 15) {
      required.add("durable_dispatch_jobs").add("durable_runtime_state");
    }
    if (Math.max(0, ...appVersions) >= 19) {
      required.add("push_subscriptions").add("push_subscription_requests");
    }
    if (Math.max(0, ...appVersions) >= 20) {
      required.add("push_notification_intents").add("push_notification_deliveries");
    }
    if (Math.max(0, ...appVersions) >= 46) {
      required
        .add("household_invitations")
        .add("charge_category_assignment_revisions")
        .add("charge_category_merchant_rule_revisions")
        .add("charge_category_assignment_requests")
        .add("charge_category_jobs")
        .add("charge_category_automation");
    }

    if (names.has("openworkflow_migrations")) {
      const workflowVersions = database
        .prepare("SELECT version FROM openworkflow_migrations")
        .all()
        .map((row) => row.version)
        .filter((version): version is number => typeof version === "number");
      const workflowVersion = Math.max(0, ...workflowVersions);
      if (workflowVersion >= 1) required.add("workflow_runs").add("step_attempts");
      if (workflowVersion >= 5) required.add("workflow_signals");
    }

    if (names.has("durable_metadata") && !names.has("durable_schema"))
      required.add("durable_schema");
    if (names.has("durable_schema")) {
      const piSchema = database
        .prepare("SELECT version FROM durable_schema WHERE singleton = 1")
        .get();
      if (!piSchema || typeof piSchema.version !== "number" || piSchema.version < 1)
        throw new BackupOperationError("Pi Durable schema metadata is invalid.");
      for (const table of [
        "durable_metadata",
        "record_ids",
        "conversations",
        "entries",
        "tasks",
        "submissions",
        "documents",
        "document_revisions",
      ])
        required.add(table);
    }

    const missing = [...required].filter((table) => !names.has(table));
    if (missing.length > 0) {
      throw new BackupOperationError(
        `SQLite schema is missing applied tables: ${missing.join(", ")}.`,
      );
    }
  } finally {
    database.close();
  }
}

async function encryptFile(
  sourcePath: string,
  outputPath: string,
  key: Buffer,
  salt: Buffer,
): Promise<void> {
  const iv = randomBytes(IV_BYTES);
  const header = Buffer.concat([MAGIC, Buffer.from([VERSION]), salt, iv]);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(header);

  const output = createWriteStream(outputPath, { flags: "wx", mode: 0o600 });
  output.write(header);
  await pipeline(createReadStream(sourcePath), cipher, output, { end: false });
  output.write(cipher.getAuthTag());
  output.end();
  await finished(output);
  chmodSync(outputPath, 0o600);
  syncFile(outputPath);
}

interface Envelope {
  readonly header: Buffer;
  readonly salt: Buffer;
  readonly iv: Buffer;
  readonly tag: Buffer;
  readonly ciphertextStart: number;
  readonly ciphertextEnd: number;
}

function readEnvelope(path: string): Envelope {
  const size = statSync(path).size;
  if (size < HEADER_BYTES + TAG_BYTES)
    throw new BackupOperationError("Invalid encrypted backup format.");
  const descriptor = openSync(path, "r");
  try {
    const header = Buffer.alloc(HEADER_BYTES);
    if (readSync(descriptor, header, 0, header.length, 0) !== header.length) {
      throw new BackupOperationError("Invalid encrypted backup format.");
    }
    if (!header.subarray(0, MAGIC.length).equals(MAGIC) || header[MAGIC.length] !== VERSION) {
      throw new BackupOperationError("Unsupported encrypted backup format.");
    }
    const tag = Buffer.alloc(TAG_BYTES);
    if (readSync(descriptor, tag, 0, tag.length, size - TAG_BYTES) !== tag.length) {
      throw new BackupOperationError("Invalid encrypted backup format.");
    }
    return {
      header,
      salt: header.subarray(MAGIC.length + 1, MAGIC.length + 1 + SALT_BYTES),
      iv: header.subarray(MAGIC.length + 1 + SALT_BYTES),
      tag,
      ciphertextStart: HEADER_BYTES,
      ciphertextEnd: size - TAG_BYTES - 1,
    };
  } finally {
    closeSync(descriptor);
  }
}

async function decryptFile(
  inputPath: string,
  outputPath: string,
  header: Buffer,
  iv: Buffer,
  tag: Buffer,
  key: Buffer,
  ciphertextStart: number,
  ciphertextEnd: number,
): Promise<void> {
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  await pipeline(
    createReadStream(inputPath, { start: ciphertextStart, end: ciphertextEnd }),
    decipher,
    createWriteStream(outputPath, { flags: "wx", mode: 0o600 }),
  );
  chmodSync(outputPath, 0o600);
  syncFile(outputPath);
}

/** Publishes only through a hard link: unlike rename it cannot replace an existing destination. */
function publishNewFile(temporary: string, destination: string): void {
  assertNewDestination(destination, "destination");
  linkSync(temporary, destination);
  unlinkSync(temporary);
  chmodSync(destination, 0o600);
  syncFile(destination);
  syncDirectory(dirname(destination));
}

function syncFile(path: string): void {
  const descriptor = openSync(path, "r");
  try {
    if (!fstatSync(descriptor).isFile())
      throw new BackupOperationError("Expected a regular output file.");
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function syncDirectory(path: string): void {
  const descriptor = openSync(path, "r");
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

function cleanupTemporary(path: string): boolean {
  try {
    rmSync(path, { force: true });
    return false;
  } catch {
    return true;
  }
}

interface ParsedArguments {
  readonly command: "backup" | "restore";
  readonly sourcePath?: string;
  readonly outputPath?: string;
  readonly inputPath?: string;
  readonly destinationPath?: string;
  readonly keyFile?: string;
}

function parseArguments(arguments_: readonly string[]): ParsedArguments {
  const [command, ...remaining] = arguments_;
  if (command !== "backup" && command !== "restore") throw new BackupOperationError(usage());
  const values = new Map<string, string>();
  for (let index = 0; index < remaining.length; index += 2) {
    const flag = remaining[index];
    const value = remaining[index + 1];
    if (!flag?.startsWith("--") || !value || values.has(flag))
      throw new BackupOperationError(usage());
    values.set(flag, value);
  }
  const allowed =
    command === "backup"
      ? new Set(["--source", "--output", "--key-file"])
      : new Set(["--input", "--destination", "--key-file"]);
  if ([...values.keys()].some((flag) => !allowed.has(flag)))
    throw new BackupOperationError(usage());
  return {
    command,
    sourcePath: values.get("--source"),
    outputPath: values.get("--output"),
    inputPath: values.get("--input"),
    destinationPath: values.get("--destination"),
    keyFile: values.get("--key-file"),
  };
}

function usage(): string {
  return "Usage: encrypted-sqlite-backup.ts backup --source ABSOLUTE_DB --output ABSOLUTE_BACKUP [--key-file ABSOLUTE_KEY_FILE] | restore --input ABSOLUTE_BACKUP --destination ABSOLUTE_NEW_DB [--key-file ABSOLUTE_KEY_FILE]";
}

async function main(): Promise<void> {
  const parsed = parseArguments(process.argv.slice(2));
  const key = readBackupKey({ keyFile: parsed.keyFile });
  if (parsed.command === "backup") {
    if (!parsed.sourcePath || !parsed.outputPath) throw new BackupOperationError(usage());
    await backupSqlite({
      sourcePath: parsed.sourcePath,
      outputPath: parsed.outputPath,
      key,
    });
  } else {
    if (!parsed.inputPath || !parsed.destinationPath) throw new BackupOperationError(usage());
    await restoreSqlite({
      inputPath: parsed.inputPath,
      destinationPath: parsed.destinationPath,
      key,
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    () => process.stdout.write("Operation complete.\n"),
    (error: unknown) => {
      process.stderr.write(
        `${error instanceof Error ? error.message : "Backup operation failed."}\n`,
      );
      process.exitCode = 1;
    },
  );
}
