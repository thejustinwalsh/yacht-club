import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { openBrowser } from "vitexec/cli";

const root = new URL("../../", import.meta.url);

export const appUrl = process.env.YACHT_TEST_URL ?? "https://yacht-club-test.localhost:1355";
export const patchUrl =
  process.env.YACHT_PATCH_TEST_URL ?? "https://yacht-club-patch.localhost:1355";

const destinations = {
  app: new URL("docs/engineering/previews/", root),
  patch: new URL("assets/patch/previews/browser/", root),
};

/** Authenticates only the isolated synthetic test browser; never logs tokens. */
export async function setAccessCookie(page, url, cookie) {
  if (!cookie) throw new Error("Source the private authenticated browser fixture.");
  await page.context().clearCookies();
  await page.context().addCookies([
    {
      name: "CF_Authorization",
      value: cookie.slice(cookie.indexOf("=") + 1),
      url,
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

/** Creates one instrumented page for a pre-existing local HTTPS app. */
export async function openHarness({
  target = "app",
  viewport = { width: 1180, height: 820 },
  colorScheme,
  gpu = true,
  sharedContext = false,
  deviceScaleFactor = 1,
} = {}) {
  if (target !== "app" && target !== "patch")
    throw new Error("Browser verification target must be app or patch.");
  const targetUrl = target === "patch" ? patchUrl : appUrl;
  const targetOrigin = requireLocalTestOrigin(targetUrl);
  // Seatbelt prevents macOS LaunchServices registration, aborting Chromium
  // before a page exists. Fail here rather than opening repeated crash dialogs.
  if (process.platform === "darwin" && process.env.CODEX_SANDBOX === "seatbelt") {
    throw new Error(
      "Browser verification requires an approved unsandboxed execution on macOS. " +
        "Do not retry Chromium inside Seatbelt; use the existing browser UI if approval is unavailable.",
    );
  }
  if (target === "app") await requireSyntheticEnvironment(targetOrigin);
  const browser = await openBrowser({ gpu, handleSignals: true });
  const contextOptions = {
    viewport,
    deviceScaleFactor,
    ignoreHTTPSErrors: true,
    ...(colorScheme ? { colorScheme } : {}),
  };
  let page;
  try {
    page = sharedContext
      ? await (await browser.newContext(contextOptions)).newPage()
      : await browser.newPage(contextOptions);
  } catch (error) {
    await browser.close();
    throw error;
  }
  page.setDefaultTimeout(90_000);
  const errors = [];
  const responseErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (error) => {
    errors.push(`page: ${error.message}`);
    console.error("PAGEERROR", error.message);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      responseErrors.push({ status: response.status(), url: response.url(), at: Date.now() });
      console.error("HTTP", response.status(), response.url());
    }
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      // ORT's WASM logger sends provider-placement warnings through console.error.
      // Preserve real runtime errors; this exact W marker is diagnostic output,
      // not a failed WebGPU session (shape operations deliberately use the CPU).
      if (message.text().includes("[W:onnxruntime:")) {
        console.log("ORT provider-placement warning");
        return;
      }
      consoleErrors.push({ message: message.text(), at: Date.now() });
      errors.push(`console: ${message.text()}`);
      console.error("CONSOLE", message.text(), message.location().url);
    }
  });

  return {
    browser,
    page,
    errors,
    responseErrors,
    url: targetUrl,
    async visit(path = "") {
      await page.goto(new URL(path, targetUrl).toString());
    },
    assertNoErrors() {
      if (errors.length > 0) throw new Error(errors.join("\n"));
    },
    async expectRejectedRequests(action, expected) {
      const errorStart = errors.length;
      const responseStart = responseErrors.length;
      const consoleStart = consoleErrors.length;
      await action();
      const observed = responseErrors.slice(responseStart);
      const matchesExpected = (response, expectation) =>
        response.status === expectation.status &&
        new URL(response.url).pathname === expectation.path;
      if (
        expected.some(
          (expectation) => !observed.some((response) => matchesExpected(response, expectation)),
        )
      ) {
        throw new Error(
          `Expected rejected requests were not observed: ${JSON.stringify(expected)}; observed ${JSON.stringify(observed)}`,
        );
      }
      const unexpectedResponses = observed.filter(
        (response) => !expected.some((expectation) => matchesExpected(response, expectation)),
      );
      if (unexpectedResponses.length > 0) {
        throw new Error(`Unexpected rejected requests: ${JSON.stringify(unexpectedResponses)}`);
      }
      const expectedResponseTimes = observed
        .filter((response) =>
          expected.some((expectation) => matchesExpected(response, expectation)),
        )
        .map((response) => response.at);
      const expectedConsoleErrors = consoleErrors
        .slice(consoleStart)
        .filter(
          ({ message, at }) =>
            /failed to load resource/i.test(message) &&
            expected.some(({ status }) => message.includes(String(status))) &&
            expectedResponseTimes.some((responseAt) => Math.abs(responseAt - at) < 2_000),
        );
      const expectedConsoleMessages = new Set(
        expectedConsoleErrors.map(({ message }) => `console: ${message}`),
      );
      const unexpectedErrors = errors
        .slice(errorStart)
        .filter((message) => !expectedConsoleMessages.has(message));
      if (unexpectedErrors.length > 0) throw new Error(unexpectedErrors.join("\n"));
      errors.splice(errorStart);
      responseErrors.splice(responseStart);
      consoleErrors.splice(consoleStart);
    },
    async settleVisuals() {
      await withDeadline(
        page.evaluate(async () => {
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          await document.fonts.ready;
        }),
        15_000,
        "Fonts and visible animations did not settle within 15 seconds.",
      );
      // Disclosure/layout changes can detach an animation after its finished
      // promise was captured. Inspect the current visible set instead.
      await page.waitForFunction(
        () =>
          !document.getAnimations().some((animation) => {
            const target = animation.effect?.target;
            if (
              !(target instanceof Element) ||
              !target.isConnected ||
              !target.checkVisibility() ||
              animation.playState !== "running"
            )
              return false;
            const bounds = target.getBoundingClientRect();
            return (
              bounds.width > 0 &&
              bounds.height > 0 &&
              bounds.bottom > 0 &&
              bounds.top < innerHeight &&
              Number.isFinite(animation.effect?.getComputedTiming().endTime)
            );
          }),
        undefined,
        { timeout: 15_000 },
      );
      await page.waitForFunction(
        () =>
          ![...document.querySelectorAll('[data-animating="true"]')].some((element) => {
            const bounds = element.getBoundingClientRect();
            return (
              bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0 && bounds.top < innerHeight
            );
          }),
      );
    },
    async outputPath(filename) {
      const directory = fileURLToPath(destinations[target]);
      await mkdir(directory, { recursive: true });
      return `${directory}${filename}`;
    },
    async close() {
      await browser.close();
    },
  };
}

function requireLocalTestOrigin(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Browser tests require an explicit local HTTPS fixture URL.");
  }
  const hostname = url.hostname.toLowerCase();
  const localHost =
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]";
  if (
    url.protocol !== "https:" ||
    !localHost ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Browser tests require an explicit local HTTPS fixture origin.");
  return url.origin;
}

async function requireSyntheticEnvironment(origin) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  let metadata;
  try {
    const response = await fetch(new URL("/api/environment", origin), {
      cache: "no-store",
      headers: { accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json"))
      throw new Error("invalid metadata response");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("missing metadata body");
    const chunks = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 4_096) {
        await reader.cancel();
        throw new Error("metadata response exceeded its size limit");
      }
      chunks.push(value);
    }
    metadata = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  } catch {
    throw new Error("Could not confirm the synthetic test environment; browser was not launched.");
  } finally {
    clearTimeout(timeout);
  }
  if (typeof metadata !== "object" || metadata === null || metadata.kind !== "synthetic")
    throw new Error("Refusing a non-synthetic or unverified app target; browser was not launched.");
}

/** A frozen renderer must fail verification instead of keeping an agent waiting forever. */
async function withDeadline(operation, milliseconds, message) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
