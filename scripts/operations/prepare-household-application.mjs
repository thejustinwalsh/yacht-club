import { open, lstat, realpath, readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareHouseholdDraft } from "../../packages/domain/src/household-draft-preparation.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const maxInputBytes = 5 * 1024 * 1024;

function fail() {
  process.stderr.write("Household draft preparation failed; input details were not printed.\n");
  process.exit(2);
}

function parseArgs(args) {
  if (args.length !== 6) fail();
  const options = new Map();
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    const value = args[index + 1];
    if (!["--source", "--mapping", "--output"].includes(key) || options.has(key)) fail();
    if (!isAbsolute(value)) fail();
    options.set(key, value);
  }
  if (options.size !== 3) fail();
  return options;
}

function outsideRepository(path) {
  const rel = relative(repoRoot, path);
  return (
    rel === ".." ||
    rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) ||
    isAbsolute(rel)
  );
}

async function readPrivateJson(path) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o777) !== 0o600) fail();
  const canonical = await realpath(path);
  if (!outsideRepository(canonical) || info.size > maxInputBytes) fail();
  const text = await readFile(canonical, "utf8");
  return JSON.parse(text);
}

const options = parseArgs(process.argv.slice(2));
try {
  const sourcePath = options.get("--source");
  const mappingPath = options.get("--mapping");
  const outputPath = resolve(options.get("--output"));
  const outputParent = await realpath(dirname(outputPath));
  const canonicalOutput = resolve(outputParent, basename(outputPath));
  if (!outsideRepository(canonicalOutput)) fail();
  const [canonicalSource, canonicalMapping] = await Promise.all([
    realpath(sourcePath),
    realpath(mappingPath),
  ]);
  if (canonicalOutput === canonicalSource || canonicalOutput === canonicalMapping) fail();

  const [source, mapping] = await Promise.all([
    readPrivateJson(sourcePath),
    readPrivateJson(mappingPath),
  ]);
  const result = prepareHouseholdDraft(source, mapping);
  if (result.missing.includes("mapping.invalid-shape-or-unsupported-fields")) fail();
  const outputHandle = await open(outputPath, "wx", 0o600);
  try {
    await outputHandle.writeFile(`${JSON.stringify(result, null, 2)}\n`, "utf8");
    await outputHandle.chmod(0o600);
  } finally {
    await outputHandle.close();
  }

  const readyComponents = [];
  if (result.setupDraft) readyComponents.push("setupDraft");
  if (result.incomeCandidates.length > 0) readyComponents.push("incomeCandidates");
  if (result.budgetCandidates.length > 0) readyComponents.push("budgetCandidates");
  if (result.strategyDraft) readyComponents.push("strategyDraft");
  if (result.reserveDraft) readyComponents.push("reserveDraft");
  if (result.investmentRuleCandidates?.length) readyComponents.push("investmentRuleCandidates");
  process.stdout.write(
    `${JSON.stringify({ version: 1, readyComponents, missing: result.missing })}\n`,
  );
} catch {
  fail();
}
