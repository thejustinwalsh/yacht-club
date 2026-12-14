import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
const h = await openHarness({
  viewport: { width: 820, height: 1180 },
  gpu: true,
});
h.page.setDefaultTimeout(20_000);
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  // Visual stress state only, inside the guarded synthetic harness. No writes.
  if (process.env.YACHT_CHART_BUDGET_MATRIX === "1") {
    await h.page.route("**/api/household-strategy", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      function populate(value) {
        if (!value || typeof value !== "object") return;
        if (value.snapshot?.householdId === "synthetic-household" && value.catalog) {
          const kinds = [
            "obligation",
            "debt",
            "mortgage-principal",
            "reserve",
            "investment",
            "budget-category",
          ];
          value.snapshot.allocations = kinds.map((kind, index) => ({
            id: `visual-${kind}`,
            label: `Synthetic ${kind}`,
            target: { kind, id: `visual-${kind}` },
            funding: "available-cash",
            amount: {
              kind: "fixed",
              amount: { currency: "USD", minor: String((6 - index) * 5000) },
            },
            schedule: { kind: "irregular", expectedOn: ["2026-10-09"] },
            startsOn: "2026-10-09",
            endsOn: null,
          }));
          value.snapshot.categories = [
            { id: "visual-budget-category", label: "Synthetic discretionary" },
          ];
          value.catalog.targets = value.snapshot.allocations.map(({ target, label }) => ({
            ...target,
            label,
            currency: "USD",
          }));
        }
        for (const item of Object.values(value)) populate(item);
      }
      populate(body);
      await route.fulfill({ response, json: body });
    });
  }
  await h.visit("/plan");
  await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((r) => r.json())
        .then((s) => s.householdId),
    ),
    "synthetic-household",
  );
  const budget = h.page.locator("[data-budget-breakdown]");
  const ring = budget.locator("[data-budget-ring]");
  await budget.waitFor();
  assert.equal(
    await h.page.locator("[data-household-budget]").count(),
    0,
    "Plan has no budget editor.",
  );
  assert.equal(
    await h.page.getByRole("table", { name: "Saved allocation policy" }).count(),
    0,
    "Plan has no saved policy table.",
  );
  assert.equal(
    await budget.locator("details").count(),
    0,
    "Plan hides the budget data disclosure.",
  );
  if (process.env.YACHT_CHART_BUDGET_MATRIX === "1")
    assert.equal(await budget.locator("[data-budget-group]").count(), 6);
  for (const [width, height, theme] of [
    [1456, 900, "dark"],
    [820, 1180, "light"],
    [390, 844, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme: theme });
    if (width === 1456) {
      await h.page.evaluate(() => document.fonts.ready);
      await h.page.evaluate(() => window.scrollTo(0, 0));
      await h.settleVisuals();
      await h.page.screenshot({
        path: await h.outputPath("plan-first-screen-1456-dark.png"),
        fullPage: false,
      });
    }
    await budget.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await h.settleVisuals();
    await h.page.waitForFunction(() => {
      const canvas = document.querySelector("[data-budget-ring] canvas");
      return (
        canvas?.dataset.renderer === "typegpu-slug" &&
        Number(canvas.dataset.drawCount) > 0 &&
        Number(canvas.dataset.pathCount) > 0
      );
    });
    assert.equal(await ring.getAttribute("data-renderer"), "typegpu-slug");
    await budget.screenshot({
      path: await h.outputPath(`budget-graph-${width}-${theme}.png`),
    });
    const raster = (await ring.locator("canvas").screenshot()).toString("base64");
    assert.ok(
      await h.page.evaluate(async (raster) => {
        const img = new Image();
        img.src = `data:image/png;base64,${raster}`;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let ink = 0;
        for (let y = 0; y < canvas.height; y++)
          for (let x = 0; x < canvas.width; x++) {
            const radius = Math.hypot((x / canvas.width) * 2 - 1, (y / canvas.height) * 2 - 1);
            if (radius < 0.71 || radius > 0.93) continue;
            const i = (y * canvas.width + x) * 4;
            if (
              Math.abs(pixels[i] - pixels[0]) +
                Math.abs(pixels[i + 1] - pixels[1]) +
                Math.abs(pixels[i + 2] - pixels[2]) >
              30
            )
              ink++;
          }
        return ink > 100;
      }, raster),
      "Budget pixels come from the actual GPU canvas",
    );
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.ok(
      await budget.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return [...element.querySelectorAll("[data-budget-group]")].every((choice) => {
          const rect = choice.getBoundingClientRect();
          return rect.height >= 44 && rect.left >= bounds.left && rect.right <= bounds.right + 1;
        });
      }),
      "Budget choices retain touch targets within the graph composition",
    );
  }
  const cashAmount = await budget.getAttribute("data-budget-cash-minor");
  await ring.focus();
  const firstKind = await ring.getAttribute("data-selected-budget");
  assert.ok(firstKind);
  await ring.press("ArrowRight");
  if (Number(await ring.locator("canvas").getAttribute("data-path-count")) > 1)
    assert.notEqual(await ring.getAttribute("data-selected-budget"), firstKind);
  else assert.equal(await ring.getAttribute("data-selected-budget"), firstKind);
  await ring.press("Escape");
  assert.equal(await ring.getAttribute("data-selected-budget"), "");
  await h.visit("/budget");
  await h.page.getByRole("heading", { name: "Budget", exact: true }).waitFor();
  await h.page.locator("[data-household-budget]").waitFor();
  await h.page.getByText("Allocation details", { exact: true }).click();
  await h.page.getByRole("table", { name: "Saved allocation policy" }).waitFor();
  const choices = budget.locator("[data-budget-group]");
  const savedGroups = h.page.locator("[data-household-budget] [data-budget-saved-group]");
  const allGroupKinds = await savedGroups.evaluateAll((elements) =>
    elements.map((element) => element.dataset.budgetSavedGroup),
  );
  const policyRowCount = await h.page
    .getByRole("table", { name: "Saved allocation policy" })
    .locator("tbody tr")
    .count();
  await choices.first().click();
  const pinned = await choices.first().getAttribute("data-budget-group");
  assert.ok(
    (
      await savedGroups.evaluateAll((elements) =>
        elements.map((element) => element.dataset.budgetSavedGroup),
      )
    ).every((kind) => kind === pinned),
    "Pinned chart category reveals only its saved allocation rows",
  );
  if (pinned === "obligation" && !(await savedGroups.count())) {
    await h.page
      .getByText("These commitments come from your saved bills.", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await h.page.getByRole("link", { name: "Review commitments" }).getAttribute("href"),
      "/setup",
    );
  }
  await choices.last().hover();
  assert.equal(
    await ring.getAttribute("data-selected-budget"),
    pinned,
    "Pinned budget choice wins over hover",
  );
  assert.equal(
    await h.page
      .getByRole("table", { name: "Saved allocation policy" })
      .locator("tbody tr")
      .count(),
    policyRowCount,
    "Category selection preserves the complete exportable allocation policy",
  );
  await h.page.getByRole("button", { name: "All allocations", exact: true }).click();
  assert.deepEqual(
    await savedGroups.evaluateAll((elements) =>
      elements.map((element) => element.dataset.budgetSavedGroup),
    ),
    allGroupKinds,
  );
  await choices.last().hover();
  assert.deepEqual(
    await savedGroups.evaluateAll((elements) =>
      elements.map((element) => element.dataset.budgetSavedGroup),
    ),
    allGroupKinds,
    "Transient chart inspection leaves the saved controls in place",
  );
  await choices.last().click();
  await ring.press("Escape");
  assert.deepEqual(
    await savedGroups.evaluateAll((elements) =>
      elements.map((element) => element.dataset.budgetSavedGroup),
    ),
    allGroupKinds,
    "Escape restores all saved groups",
  );
  const budgetData = budget.locator("details");
  await budgetData.locator("summary").click();
  const knownCashRows = budgetData.locator("tbody tr").filter({ hasText: "Available cash" });
  const knownCash = await knownCashRows.locator("td:nth-child(3)").allTextContents();
  assert.equal(
    knownCash.reduce((sum, value) => sum + BigInt(value.replace(/[^\d]/g, "")), 0n),
    BigInt(cashAmount),
  );
  await budgetData.getByRole("button", { name: "Copy CSV", exact: true }).click();
  const budgetClipboard = await h.page.evaluate(() => navigator.clipboard.readText());
  const budgetDownloadPromise = h.page.waitForEvent("download");
  await budgetData.getByRole("button", { name: "Export CSV", exact: true }).click();
  const budgetDownload = await budgetDownloadPromise;
  assert.equal(await readFile(await budgetDownload.path(), "utf8"), budgetClipboard);
  await budgetData.locator("summary").click();
  if (process.env.YACHT_CHART_BUDGET_ONLY === "1") {
    await h.page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
    await h.page.reload();
    await budget.scrollIntoViewIfNeeded();
    await h.page.waitForFunction(
      () => document.querySelector("[data-budget-ring]")?.dataset.renderer === "svg-fallback",
    );
    assert.equal(await budget.getAttribute("data-budget-cash-minor"), cashAmount);
    assert.ok((await ring.locator("svg path").count()) > 0);
    await h.settleVisuals();
    await budget.screenshot({
      path: await h.outputPath("budget-graph-fallback-390-dark.png"),
    });
    h.assertNoErrors();
    console.log(
      "PASS budget: actual GPU pixels in three responsive themes, exact period totals, Koota keyboard/pin, CSV parity and separate SVG fallback",
    );
  } else {
    await h.visit("/plan");
    await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
    await h.page.setViewportSize({ width: 1456, height: 900 });
    await h.page.emulateMedia({ colorScheme: "dark" });
    await h.page.evaluate(() => window.scrollTo(0, 0));
    await h.settleVisuals();
    await h.page.waitForFunction(() => {
      const payoff = document.querySelector("[data-payoff-chart], [data-mortgage-asset-chart]");
      return (
        payoff?.dataset.renderer === "typegpu-slug" &&
        Number(payoff.querySelector("canvas")?.dataset.drawCount) > 0
      );
    });
    await h.page.screenshot({
      path: await h.outputPath("plan-graph-composition-1456-dark.png"),
      fullPage: true,
    });
    const allocation = h.page
      .locator("figure")
      .filter({ has: h.page.locator("[data-allocation-interaction]") })
      .first();
    await allocation.scrollIntoViewIfNeeded();
    const graph = allocation.locator("[data-selected-allocation]");
    const canvas = graph.locator("canvas");
    await h.page.waitForFunction(() =>
      [...document.querySelectorAll("[data-selected-allocation] canvas")].some(
        (c) => Number(c.dataset.drawCount) > 0,
      ),
    );
    const originalPaths = await graph.locator("[data-allocation-interaction] path").count();
    const expand = allocation.getByRole("button", { name: /^Expand / }).first();
    assert.ok(
      await expand.count(),
      "The connected allocation must expose a source-backed category branch.",
    );
    const parentAmount = (await expand.textContent()).match(/USD\s*([\d,]+\.\d{2})/)?.[1];
    assert.ok(parentAmount, "Synthetic branch has an exact USD parent amount.");
    await expand.click();
    await allocation.getByRole("button", { name: /^Collapse / }).waitFor();
    assert.ok(
      (await graph.locator("[data-allocation-interaction] path").count()) > originalPaths,
      "Expanded children continue from the root; roots are retained.",
    );
    const minor = (value) => BigInt(value.replace(/[^\d]/g, ""));
    const childAmounts = await allocation
      .locator("button")
      .evaluateAll((elements) =>
        elements.flatMap((element) =>
          [...element.textContent.matchAll(/USD\s*([\d,]+\.\d{2})/g)].map((match) => match[1]),
        ),
      );
    assert.equal(
      childAmounts.reduce((sum, value) => sum + minor(value), 0n),
      minor(parentAmount),
      "Visible exact child amounts conserve their parent.",
    );
    const childPaths = graph.locator("[data-allocation-interaction] path[data-parent-allocation]");
    await childPaths.last().focus();
    await childPaths.last().press("Enter");
    assert.ok(await graph.getAttribute("data-selected-allocation"));
    for (const [width, height, theme] of [
      [390, 844, "dark"],
      [820, 1180, "light"],
      [1180, 820, "dark"],
    ]) {
      console.log(`Allocation branch: ${width}px ${theme}`);
      await h.page.setViewportSize({ width, height });
      await h.page.emulateMedia({ colorScheme: theme });
      await allocation.scrollIntoViewIfNeeded();
      await h.settleVisuals();
      await h.page.waitForFunction(() =>
        [...document.querySelectorAll("[data-selected-allocation] canvas")].some(
          (c) => Number(c.dataset.pathCount) > 0,
        ),
      );
      assert.equal(await graph.getAttribute("data-renderer"), "typegpu-slug");
      assert.ok(Number(await canvas.getAttribute("data-draw-count")) > 0);
      assert.ok(
        Number(await canvas.getAttribute("data-path-count")) > originalPaths,
        "Actual GPU draws include the child branch.",
      );
      const raster = (await canvas.screenshot()).toString("base64");
      assert.ok(
        await h.page.evaluate(async (raster) => {
          const img = new Image();
          img.src = `data:image/png;base64,${raster}`;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.width;
          c.height = img.height;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const data = ctx.getImageData(0, 0, c.width, c.height).data;
          let ink = 0;
          for (let i = 0; i < data.length; i += 4)
            if (
              Math.max(data[i], data[i + 1], data[i + 2]) -
                Math.min(data[i], data[i + 1], data[i + 2]) >
              45
            )
              ink++;
          return ink > 100;
        }, raster),
        "GPU ribbon pixels exist, separately from the transparent SVG hit surfaces.",
      );
      assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await allocation.screenshot({
        path: await h.outputPath(`allocation-branch-${width}-${theme}.png`),
      });
    }
    await childPaths.last().press("Escape");
    assert.equal(await allocation.getByRole("button", { name: /^Collapse / }).count(), 0);
    assert.equal(await graph.locator("[data-allocation-interaction] path").count(), originalPaths);
    for (const [width, height, theme] of [
      [390, 844, "dark"],
      [820, 1180, "light"],
      [1456, 900, "dark"],
    ]) {
      await h.page.setViewportSize({ width, height });
      await h.page.emulateMedia({ colorScheme: theme });
      await allocation.scrollIntoViewIfNeeded();
      await h.settleVisuals();
      await allocation.screenshot({
        path: await h.outputPath(`allocation-root-${width}-${theme}.png`),
      });
    }
    await h.page.evaluate(() => window.scrollTo(0, 0));
    await h.settleVisuals();
    const mortgage = h.page.getByRole("region", {
      name: "Mortgage freedom",
      exact: true,
    });
    const mortgageBounds = await mortgage.boundingBox();
    assert.ok(
      mortgageBounds.height <
        ((await mortgage.locator("[data-plan-mortgage-coverage]").count()) ? 520 : 420),
      `Mortgage tools do not crowd out the supporting graph row (${mortgageBounds.height}px).`,
    );
    await h.page.screenshot({
      path: await h.outputPath("plan-graph-composition-1456-dark.png"),
      fullPage: true,
    });
    await h.visit("/mortgages");
    await h.page.getByRole("heading", { name: "Mortgage", exact: true }).waitFor();
    const coverage = h.page.getByRole("region", { name: "Investment mortgage coverage" });
    await coverage.waitFor();
    const coverageDetails = coverage.locator("details").first();
    assert.equal(
      await coverageDetails.getAttribute("open"),
      null,
      "Coverage editor starts collapsed.",
    );
    const coverageBounds = await coverage.boundingBox();
    await coverageDetails.locator(":scope > summary").click();
    await coverage
      .getByRole("button", { name: /^(Edit coverage|Choose eligible holdings)$/ })
      .click();
    await coverage.getByRole("button", { name: /Mortgage goal$/ }).waitFor();
    const editorBounds = await coverage.locator("form").boundingBox();
    assert.ok(
      editorBounds.width > coverageBounds.width * 0.9,
      "Expanded coverage editor uses the full mortgage detail width.",
    );
    await coverage.screenshot({
      path: await h.outputPath("mortgage-coverage-editor-1456-dark.png"),
    });
    await coverageDetails.locator(":scope > summary").click();
    assert.equal(await coverageDetails.getAttribute("open"), null);
    const scheduleDetails = h.page
      .locator("details")
      .filter({
        has: h.page.locator("summary").filter({ hasText: "Payment schedule" }),
      })
      .first();
    await scheduleDetails.waitFor();
    await scheduleDetails.locator("summary").click();
    await scheduleDetails.getByRole("button", { name: "Copy CSV", exact: true }).click();
    await scheduleDetails.getByRole("status").filter({ hasText: "CSV copied." }).waitFor();
    const clipboard = await h.page.evaluate(() => navigator.clipboard.readText());
    assert.ok(clipboard.includes("\r\n"));
    const downloadPromise = h.page.waitForEvent("download");
    await scheduleDetails.getByRole("button", { name: "Export CSV", exact: true }).click();
    const download = await downloadPromise;
    assert.ok(download.suggestedFilename().endsWith(".csv"));
    assert.equal(await readFile(await download.path(), "utf8"), clipboard);
    await scheduleDetails.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    await h.page.screenshot({
      path: await h.outputPath("chart-data-table.png"),
    });
    await h.page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await h.visit("/plan");
    await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
    const sourceAmount = await allocation.locator("[data-allocation-source] strong").textContent();
    await h.page.addInitScript(() => Object.defineProperty(navigator, "gpu", { value: undefined }));
    await h.page.reload();
    await allocation.scrollIntoViewIfNeeded();
    const fallback = graph.locator('svg[data-webgpu-fallback="unavailable"]');
    await fallback.waitFor();
    assert.equal(await graph.getAttribute("data-renderer"), "svg-fallback");
    assert.equal(
      await fallback.locator("rect").count(),
      originalPaths + 1,
      "Fallback retains one source cap and each root destination.",
    );
    assert.equal(
      await allocation.locator("[data-allocation-source] strong").textContent(),
      sourceAmount,
    );
    await h.settleVisuals();
    await allocation.screenshot({
      path: await h.outputPath("allocation-fallback-390-dark.png"),
    });
    h.assertNoErrors();
    console.log(
      "PASS connected TypeGPU branch keeps roots, conserves exact parent amounts, keyboard collapse, GPU raster at phone/tablet/desktop; Copy CSV matches export",
    );
  }
} finally {
  await h.browser.close();
}
