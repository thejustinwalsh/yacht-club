#!/usr/bin/env node
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const jwksPath = process.env.YACHT_TEST_JWKS_PATH;
const port = Number(process.env.PORT);

if (!jwksPath || !Number.isSafeInteger(port) || port < 1) {
  throw new Error("YACHT_TEST_JWKS_PATH and the Portless-assigned PORT are required.");
}

const jwks = await readFile(jwksPath, "utf8");
JSON.parse(jwks);

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (request.method === "GET" && url.pathname === "/cdn-cgi/access/certs") {
    response.writeHead(200, {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
    });
    response.end(jwks);
    return;
  }
  response.writeHead(404, { "cache-control": "no-store" });
  response.end();
});

server.listen(port, "127.0.0.1");

function stop() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 2_000).unref();
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
