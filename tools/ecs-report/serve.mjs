import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const path = new URL("../../docs/engineering/reports/ecs-library.html", import.meta.url);
// Serve only the self-contained public engineering report, never the workspace.
createServer(async (request, response) => {
  if (request.url !== "/" && request.url !== "/ecs-library.html") {
    response.writeHead(404);
    response.end();
    return;
  }
  try {
    const html = await readFile(path);
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(html);
  } catch {
    response.writeHead(503);
    response.end("Report not built.");
  }
}).listen(Number(process.env.PORT), "127.0.0.1", () =>
  console.log("Yacht Club engineering report ready."),
);
