#!/usr/bin/env node
import { readFile, realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { installationEnvironment } from "./local-installation.mjs";

const directory = process.env.YACHT_LOCAL_INSTALLATION_DIRECTORY;
if (!directory || !process.env.PORTLESS_URL || !process.env.PORT)
  throw new Error("Start local production through run-local-production.mjs and Portless.");
const env = await installationEnvironment(directory, process.env.PORTLESS_URL);
const metadata = JSON.parse(await readFile(join(directory, "current-release.json"), "utf8"));
const release = await realpath(metadata.release);
const releases = await realpath(join(directory, "releases"));
const location = relative(releases, release);
if (!location || location.startsWith(`..${sep}`) || location === "..")
  throw new Error("Production release must belong to this installation.");
for (const key of Object.keys(process.env)) if (key.startsWith("YACHT_")) delete process.env[key];
Object.assign(process.env, env, { HOST: "127.0.0.1" });
process.chdir(release);
await import(pathToFileURL(join(release, "scripts", "start-server.mjs")).href);
