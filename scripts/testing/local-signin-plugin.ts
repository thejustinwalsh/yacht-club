import type { Plugin } from "vite";
import { readFile } from "node:fs/promises";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { randomBytes } from "node:crypto";
import { importJWK, jwtVerify, SignJWT } from "jose";
import { createDevPasskeys } from "./dev-passkeys.ts";

/** Local synthetic household only. Production builds never install this middleware. */
export function localFixtureSignIn(): Plugin {
  return {
    name: "yacht-local-passkey-signin",
    apply: "serve",
    configureServer(server) {
      const keyPath = process.env.YACHT_LOCAL_FIXTURE_KEY,
        origin = process.env.YACHT_APPLICATION_ORIGIN,
        issuer = process.env.YACHT_ACCESS_ISSUER,
        audience = process.env.YACHT_ACCESS_AUDIENCE;
      if (!keyPath || !origin || !issuer || !audience) return;
      if (
        process.env.YACHT_HOUSEHOLD_ID !== "synthetic-household" ||
        process.env.YACHT_BOOTSTRAP_OWNER_SUBJECT !== "synthetic-owner" ||
        !new URL(origin).hostname.endsWith(".localhost") ||
        !new URL(issuer).hostname.endsWith(".localhost") ||
        new URL(origin).protocol !== "https:"
      )
        throw Error(
          "Development passkeys require the synthetic localhost household.",
        );
      const databasePath =
        process.env.YACHT_DEV_PASSKEY_DATABASE ??
        join(
          homedir(),
          ".local",
          "share",
          "yacht-club",
          "dev-auth",
          `${new URL(origin).hostname}.sqlite`,
        );
      mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
      const passkeys = createDevPasskeys({
        databasePath,
        origin,
        rpID: new URL(origin).hostname,
      });
      server.httpServer?.once("close", () => passkeys.close());
      server.middlewares.use(async (req, res, next) => {
        const path = new URL(req.url ?? "/", origin).pathname;
        if (path === "/__local/sign-in") {
          res.setHeader("Cache-Control", "no-store");
          res.statusCode = 303;
          res.setHeader("Location", "/sign-in");
          res.end();
          return;
        }
        if (!path.startsWith("/__local/auth/")) return next();
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Type", "application/json");
        res.setHeader("X-Content-Type-Options", "nosniff");
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.end(JSON.stringify(body));
        };
        const cookie = (name: string) => {
          const found = (req.headers.cookie ?? "")
            .split(";")
            .map((x) => x.trim())
            .filter((x) => x.startsWith(name + "="));
          return found.length === 1 ? found[0]!.slice(name.length + 1) : "";
        };
        const ceremonyCookie = (value: string, age = 300) =>
          `__Host-yc-dev-ceremony=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`;
        if (path === "/__local/auth/status" && req.method === "GET") {
          send(200, { registered: passkeys.hasCredentials() });
          return;
        }
        if (
          req.method !== "POST" ||
          req.headers.origin !== origin ||
          (req.headers["sec-fetch-site"] &&
            req.headers["sec-fetch-site"] !== "same-origin") ||
          req.headers["content-type"]?.split(";")[0] !== "application/json"
        ) {
          send(403, { error: "Request not permitted." });
          return;
        }
        try {
          let bytes = 0;
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            const value = Buffer.from(chunk);
            bytes += value.length;
            if (bytes > 65536) {
              send(413, { error: "Request too large." });
              return;
            }
            chunks.push(value);
          }
          const body = JSON.parse(
            Buffer.concat(chunks).toString("utf8") || "{}",
          );
          if (path === "/__local/auth/logout") {
            res.setHeader("Set-Cookie", [
              "CF_Authorization=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
              ceremonyCookie("", 0),
            ]);
            send(200, { ok: true });
            return;
          }
          const jwk = JSON.parse(await readFile(keyPath, "utf8")),
            key = await importJWK(jwk, "RS256");
          if (path.endsWith("/options")) {
            const binding = randomBytes(32).toString("base64url");
            let options;
            if (path === "/__local/auth/register/options") {
              let authorized = false;
              try {
                const verified = await jwtVerify(
                  cookie("CF_Authorization"),
                  key,
                  { issuer, audience, algorithms: ["RS256"] },
                );
                authorized = verified.payload.sub === "synthetic-owner";
              } catch {}
              options = await passkeys.registrationOptions(binding, authorized);
            } else if (path === "/__local/auth/authenticate/options")
              options = await passkeys.authenticationOptions(binding);
            else {
              send(404, { error: "Not found." });
              return;
            }
            res.setHeader("Set-Cookie", ceremonyCookie(binding));
            send(200, options);
            return;
          }
          const binding = cookie("__Host-yc-dev-ceremony");
          if (path === "/__local/auth/register/verify")
            await passkeys.verifyRegistration(binding, body);
          else if (path === "/__local/auth/authenticate/verify")
            await passkeys.verifyAuthentication(binding, body);
          else {
            send(404, { error: "Not found." });
            return;
          }
          const assertion = await new SignJWT({})
            .setProtectedHeader({ alg: "RS256", kid: jwk.kid, typ: "JWT" })
            .setIssuer(issuer)
            .setAudience(audience)
            .setSubject("synthetic-owner")
            .setIssuedAt()
            .setExpirationTime("7d")
            .sign(key);
          res.setHeader("Set-Cookie", [
            `CF_Authorization=${assertion}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800`,
            ceremonyCookie("", 0),
          ]);
          send(200, { ok: true });
        } catch {
          send(400, {
            error: "Passkey verification failed. Start sign-in again.",
          });
        }
      });
    },
  };
}
