import { cpSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const [jwksFile, destination] = process.argv.slice(2);
if (!jwksFile || !destination || !/^\/(?:private\/)?tmp\/yacht-persistence-[^/]+\/identity$/.test(destination)) {
  throw new Error("Expected public-jwks-path and /tmp/yacht-persistence-NAME/identity (new directory).");
}
const jwks = JSON.parse(readFileSync(jwksFile, "utf8"));
if (!Array.isArray(jwks.keys) || !jwks.keys.length || jwks.keys.some(key =>
  key.kty !== "RSA" || typeof key.n !== "string" || typeof key.e !== "string" ||
  ["d", "p", "q", "dp", "dq", "qi", "oth", "k"].some(field => field in key))) {
  throw new Error("Only public RSA test verification keys may enter the container fixture.");
}
mkdirSync(destination, { mode: 0o700 }); // Exclusive: never overwrite a live fixture.
writeFileSync(join(destination, "jwks.json"), JSON.stringify(jwks), { mode: 0o600 });
const repository = fileURLToPath(new URL("../../", import.meta.url));
cpSync(join(repository, "node_modules/portless/dist"), join(destination, "portless"), { recursive: true });
cpSync(join(repository, "scripts/testing/identity-server.mjs"), join(destination, "identity-server.mjs"));
cpSync(join(repository, "scripts/testing/run-container-identity.sh"), join(destination, "run.sh"));
writeFileSync(join(destination, "hosts"), "127.0.0.1 yacht-club-test-access.localhost\n");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes",
  "-keyout", resolve(destination, "key.pem"), "-out", resolve(destination, "cert.pem"),
  "-days", "2", "-subj", "/CN=yacht-club-test-access.localhost",
  "-addext", "subjectAltName=DNS:yacht-club-test-access.localhost"], { stdio: "ignore" });
chmodSync(join(destination, "key.pem"), 0o600);
console.log("Prepared isolated public-JWKS fixture and two-day test TLS certificate.");
