import assert from "node:assert/strict";
import { openHarness } from "./browser-harness.mjs";

const h = await openHarness({ gpu: true });
h.page.setDefaultTimeout(20_000);
const ownerCookie = process.env.YACHT_TEST_OWNER_COOKIE;
if (!ownerCookie) throw new Error("Source the private authenticated browser fixture.");
await h.page.context().addCookies([
  {
    name: "CF_Authorization",
    value: ownerCookie.slice(ownerCookie.indexOf("=") + 1),
    url: h.url,
    secure: true,
    httpOnly: true,
    sameSite: "Lax",
  },
]);

const routes = [
  ["/investments", "Investment decisions", "Tax assumptions"],
  ["/mortgages", "Mortgage", "Add statement"],
];
const requestSignature = (request) => {
  const url = new URL(request.url());
  let fields = "";
  if (request.method() === "POST") {
    try {
      const body = request.postDataJSON();
      if (body && typeof body === "object") {
        const operations = Array.isArray(body.operations)
          ? body.operations
              .map((operation) => `${operation?.kind}:${operation?.name ?? operation?.type}`)
              .filter((name) => typeof name === "string")
              .sort()
          : [];
        fields = ` keys=${Object.keys(body).sort().join(",")}${operations.length ? ` operations=${operations.join(",")}` : ""}`;
      }
    } catch {
      fields = "";
    }
  }
  return `${request.method()} ${url.pathname}${url.search}${fields}`;
};
const requestMutates = (request) => {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method())) return false;
  if (request.method() !== "POST") return true;
  // Fate batches reads over POST too. Unknown request shapes still fail closed.
  try {
    const body = request.postDataJSON();
    return !(
      [1, 2].includes(body?.version) &&
      Array.isArray(body.operations) &&
      body.operations.length > 0 &&
      body.operations.every((operation) => ["query", "byId", "list"].includes(operation?.kind))
    );
  } catch {
    return true;
  }
};
const waitDataReady = async () =>
  h.page.waitForFunction(() => {
    const route = document.querySelector("[data-route-content]");
    if (!route) return false;
    const text = route.textContent ?? "";
    return !/^(?:Opening|Loading)/m.test(text.trim()) && route.querySelector("h1");
  });
const scrollState = async () =>
  h.page.evaluate(() => {
    const candidates = [document.scrollingElement, ...document.querySelectorAll("*")];
    const items = candidates
      .filter((node) => node instanceof HTMLElement)
      .map((node) => ({
        scrollTop: node.scrollTop,
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
      }))
      .filter((item) => item.scrollHeight > item.clientHeight + 8)
      .sort((a, b) => b.scrollHeight - b.clientHeight - (a.scrollHeight - a.clientHeight));
    return items[0] ?? null;
  });
const observations = [];
try {
  await h.visit("/accounts");
  await waitDataReady();
  await h.page.getByRole("heading", { name: "Accounts & activity", exact: true }).waitFor();
  for (const [path, heading, readyLabel] of routes) {
    const target = h.page.locator(`nav[aria-label="Household"] a[href="${path}"]`);
    await target.waitFor();
    const hoverRequests = [];
    const onHoverRequest = (request) => {
      if (request.url().includes("/api/"))
        hoverRequests.push({
          signature: requestSignature(request),
          mutates: requestMutates(request),
        });
    };
    h.page.on("request", onHoverRequest);
    await target.hover();
    await h.page.waitForTimeout(250);
    h.page.off("request", onHoverRequest);
    assert.equal(
      hoverRequests.some((entry) => entry.mutates),
      false,
      `${path} hover issued a mutating API request`,
    );
    const records = new Map();
    const completed = [];
    const onRequest = (request) => {
      if (request.url().includes("/api/"))
        records.set(request, {
          signature: requestSignature(request),
          startedAt: performance.now(),
        });
    };
    const onResponse = (response) => {
      const record = records.get(response.request());
      if (record) {
        record.completedAt = performance.now();
        record.status = response.status();
        completed.push(record);
      }
    };
    h.page.on("request", onRequest);
    h.page.on("response", onResponse);
    const beforeScroll = await scrollState();
    const started = performance.now();
    await target.click();
    await h.page.waitForURL(`**${path}`);
    await h.page.getByRole("heading", { name: heading, exact: true }).waitFor();
    await waitDataReady();
    await h.page.getByRole("button", { name: readyLabel, exact: true }).waitFor();
    const readyAt = performance.now();
    const afterScroll = await scrollState();
    h.page.off("request", onRequest);
    h.page.off("response", onResponse);
    const signatures = completed.map((item) => item.signature);
    const duplicates = [
      ...new Set(signatures.filter((entry, index) => signatures.indexOf(entry) !== index)),
    ];
    const postRequests = signatures.filter((entry) => entry.startsWith("POST "));
    assert.ok(
      !afterScroll || !beforeScroll || afterScroll.scrollTop <= beforeScroll.scrollTop + 2,
      `${path} retained prior scroll position`,
    );
    observations.push({
      path,
      clickToReadyMs: Math.round(readyAt - started),
      apiRequests: completed.length,
      postRequests,
      signatures,
      duplicateRequests: duplicates,
      hoverPrefetch: hoverRequests,
      scroll: { before: beforeScroll?.scrollTop ?? 0, after: afterScroll?.scrollTop ?? 0 },
    });
    await h.page.screenshot({
      path: await h.outputPath(`navigation-${path.slice(1)}.png`),
      fullPage: true,
    });
  }
  h.assertNoErrors();
  console.log(`Navigation performance: ${JSON.stringify(observations)}`);
} catch (error) {
  await h.page.screenshot({
    path: await h.outputPath("navigation-performance-failure.png"),
    fullPage: true,
  });
  throw error;
} finally {
  await h.close();
}
