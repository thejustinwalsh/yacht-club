import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { fillCalendarDate } from "./form-controls.mjs";
import assert from "node:assert/strict";
import { openStorage } from "../../packages/storage/index.ts";
const harness = await openHarness({
  target: "app",
  viewport: { width: 1440, height: 1100 },
  colorScheme: "dark",
});
const { page } = harness;
page.setDefaultTimeout(25_000);
try {
  if (process.env.YACHT_APP_TEST_SLICE === "responsive-layout") {
    await setAccessCookie(page, harness.url, process.env.YACHT_TEST_OWNER_COOKIE);
    await harness.visit("/plan");
    await page.getByRole("heading", { name: "Mortgage freedom", exact: true }).waitFor();
    await harness.settleVisuals();
    const widths = [
      390, 507, 639, 640, 641, 700, 820, 895, 896, 899, 900, 901, 1000, 1199, 1200, 1201, 1280,
      1440, 1600,
    ];
    const sampleWidths = new Set([390, 820, 1200, 1600]);
    const inspectPlan = async (width, direction) => {
      const result = await page.evaluate(() => {
        const section = document.querySelector('[aria-label="Mortgage outcome and coverage"]');
        const grid = section?.querySelector(':scope > [data-layout="grid"]');
        const item = grid?.querySelector(':scope > [data-layout="item"]');
        if (!section || !grid || !item) throw Error("Mortgage outcome grid contract is missing");
        const rect = (node) => {
          const r = node.getBoundingClientRect();
          return { x: r.x, width: r.width, right: r.right };
        };
        const frameWidth = section.getBoundingClientRect().width;
        const tracks = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length;
        const expectedTracks = frameWidth <= 640 ? 1 : frameWidth <= 896 ? 6 : 12;
        return {
          frameWidth,
          tracks,
          expectedTracks,
          section: rect(section),
          grid: rect(grid),
          item: rect(item),
          scrollWidth: document.documentElement.scrollWidth,
          viewport: innerWidth,
        };
      });
      assert.equal(
        result.tracks,
        result.expectedTracks,
        `Unexpected Mortgage grid track count at ${width}px (${direction})`,
      );
      assert.ok(
        Math.abs(result.item.width - result.grid.width) <= 2,
        `Full-width Mortgage item is not full width at ${width}px (${direction}): ${result.item.width}/${result.grid.width}`,
      );
      assert.ok(
        result.scrollWidth <= result.viewport + 1,
        `Document overflows horizontally at ${width}px (${direction})`,
      );
      if (sampleWidths.has(width)) {
        await harness.settleVisuals();
        await page.screenshot({
          path: await harness.outputPath(`responsive-layout-plan-${width}-dark.png`),
        });
      }
    };
    for (const [pass, sequence] of [
      ["up", widths],
      ["down", [...widths].reverse()],
    ]) {
      for (const width of sequence) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        await inspectPlan(width, pass);
      }
    }
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      await page.waitForFunction(
        (theme) => document.querySelector("[data-theme]")?.getAttribute("data-theme") === theme,
        colorScheme,
      );
      await page.waitForFunction(
        (theme) => document.querySelector("[data-theme]")?.getAttribute("data-theme") === theme,
        colorScheme,
      );
      for (const width of [390, 820, 1200, 1600]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        await harness.settleVisuals();
        await page.screenshot({
          path: await harness.outputPath(`responsive-layout-plan-${width}-${colorScheme}.png`),
        });
      }
    }
    await page.goto(new URL("/paycheck-reviews", harness.url).href);
    await page.getByRole("heading", { name: "Paycheck reviews", exact: true }).waitFor();
    const completed = page
      .locator("details")
      .filter({ hasText: /Completed reviews/ })
      .first();
    await completed.waitFor();
    if (!(await completed.evaluate((element) => element.open)))
      await completed.locator("summary").click();
    await completed.getByRole("button", { name: "Open review", exact: true }).first().click();
    const nested = page.locator("[data-active-review]").first();
    await nested.waitFor();
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const nestedState = await nested.evaluate((root) => {
      const frames = [...root.querySelectorAll("*")].filter((element) => {
        const style = getComputedStyle(element);
        return (
          style.containerType.includes("inline-size") &&
          style.containerName.split(/\s+/).includes("bento")
        );
      });
      const frame = frames[0];
      const grid = frame?.querySelector(":scope > div");
      if (!frame || !grid) throw Error("Nested paycheck Bento frame/grid is missing");
      const tracks = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length;
      const frameWidth = frame.getBoundingClientRect().width;
      const expected = frameWidth <= 640 ? 1 : frameWidth <= 896 ? 6 : 12;
      const fr = frame.getBoundingClientRect(),
        gr = grid.getBoundingClientRect();
      const items = [...grid.children].map((element) => {
        const r = element.getBoundingClientRect();
        return {
          x: r.x,
          y: r.y,
          width: r.width,
          right: r.right,
          span: getComputedStyle(element).gridColumnEnd,
        };
      });
      return {
        tracks,
        expected,
        frameWidth,
        frame: { x: fr.x, right: fr.right },
        grid: { x: gr.x, right: gr.right },
        items,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    assert.equal(
      nestedState.tracks,
      nestedState.expected,
      "Nested paycheck Bento uses an unexpected track count",
    );
    assert.ok(
      Math.abs(nestedState.grid.x - nestedState.frame.x) <= 2 &&
        Math.abs(nestedState.grid.right - nestedState.frame.right) <= 2,
      "Nested paycheck grid escapes its frame",
    );
    assert.ok(
      nestedState.items.length >= 3,
      "Completed paycheck review should show its nested summary, allocation and activity items",
    );
    assert.ok(
      Math.abs(nestedState.items[1].y - nestedState.items[2].y) <= 2,
      "Completed paycheck allocation and activity items should remain paired at desktop width",
    );
    assert.ok(
      nestedState.items.every(
        (item) => item.x >= nestedState.grid.x - 2 && item.right <= nestedState.grid.right + 2,
      ),
      "Nested paycheck item escaped its grid",
    );
    assert.equal(nestedState.overflow, false, "Nested paycheck review causes document overflow");
    await harness.settleVisuals();
    await page.screenshot({
      path: await harness.outputPath("responsive-layout-paycheck-1200-dark.png"),
    });
    harness.assertNoErrors();
    console.log(
      "PASS responsive-layout: actual full-width Plan mortgage placement and nested paycheck Bento at 19 widths up/down, eight theme/width captures, no unexpected tracks or document overflow.",
    );
  } else if (process.env.YACHT_APP_TEST_SLICE === "plan-secondary") {
    assert.ok(process.env.YACHT_TEST_FIXTURE_DIR, "Requires the disposable synthetic fixture.");
    await setAccessCookie(page, harness.url, process.env.YACHT_TEST_OWNER_COOKIE);
    const goalPolicyResponses = [];
    page.on("response", (response) => {
      if (new URL(response.url()).pathname === "/api/goal-policy") {
        goalPolicyResponses.push({
          status: response.status(),
          method: response.request().method(),
        });
      }
    });
    await harness.visit("/plan");
    await page.getByRole("heading", { name: "Mortgage freedom", exact: true }).waitFor();
    const secondary = page.getByRole("region", { name: "Budget and reserves", exact: true });
    const budget = secondary.getByLabel("Budget summary", { exact: true });
    const monthEnd = secondary.getByRole("region", { name: "Month-end review", exact: true });
    const reserves = secondary.getByRole("region", { name: "Household reserves", exact: true });
    await budget.waitFor();
    await monthEnd.waitFor();
    await reserves.getByText("No reserve target", { exact: true }).waitFor();
    assert.equal(await budget.count(), 1, "Secondary section has one compact Budget summary");
    assert.equal(await monthEnd.count(), 1, "Secondary section has one month-end panel");
    assert.equal(await reserves.count(), 1, "Secondary section has one reserve panel");
    assert.equal(await secondary.locator("[data-budget-ring]").count(), 1);

    const inspectSecondary = async (width, colorScheme, populated) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1100 });
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      await harness.settleVisuals();
      const geometry = await secondary.evaluate((root) => {
        const bounds = (element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom };
        };
        const budget = root.querySelector('[aria-label="Budget summary"]');
        const monthEnd = root.querySelector('[aria-label="Month-end review"]');
        const reserves = root.querySelector('[aria-label="Household reserves"]');
        if (!budget || !monthEnd || !reserves) throw Error("Secondary Plan panels are incomplete");
        return {
          budget: bounds(budget),
          monthEnd: bounds(monthEnd),
          reserves: bounds(reserves),
          scrollWidth: document.documentElement.scrollWidth,
          viewport: innerWidth,
        };
      });
      assert.ok(
        geometry.scrollWidth <= geometry.viewport + 1,
        `Plan secondary section overflows at ${width}px (${colorScheme})`,
      );
      if (width === 390) {
        assert.ok(
          geometry.budget.y < geometry.monthEnd.y && geometry.monthEnd.y < geometry.reserves.y,
          `Phone order should be Budget, month-end, reserves (${colorScheme})`,
        );
      } else {
        assert.ok(
          Math.abs(geometry.budget.y - geometry.monthEnd.y) <= 2,
          `Budget and month-end should align at the top (${width}px, ${colorScheme})`,
        );
        assert.ok(
          Math.abs(geometry.budget.bottom - geometry.reserves.bottom) <= 2,
          `Budget and reserve surfaces should align at the bottom (${width}px, ${colorScheme})`,
        );
        assert.ok(
          Math.abs(geometry.monthEnd.x - geometry.budget.right - 16) <= 2,
          `Budget and right stack should keep a 16px gap (${width}px, ${colorScheme})`,
        );
      }
      await page.evaluate(() => document.fonts.ready);
      const suffix = `${width}-${colorScheme}-${populated ? "populated" : "empty"}`;
      await secondary.screenshot({
        path: await harness.outputPath(`plan-secondary-${suffix}.png`),
      });
      await page.screenshot({
        path: await harness.outputPath(`plan-secondary-context-${suffix}.png`),
        fullPage: true,
      });
    };

    for (const colorScheme of ["light", "dark"]) {
      for (const width of [390, 820, 1456]) await inspectSecondary(width, colorScheme, false);
    }

    await page.getByRole("link", { name: "Reserve details", exact: true }).click();
    await page.waitForURL("**/budget#household-reserves");
    const editor = page.getByRole("form", { name: "Reserve policy editor", exact: true });
    const addReserve = page.getByRole("button", { name: "Add reserve", exact: true });
    await addReserve.waitFor();
    await page.waitForFunction(() => {
      const destination = document.getElementById("household-reserves");
      if (!destination) return false;
      const rect = destination.getBoundingClientRect();
      return rect.top >= -2 && rect.top < innerHeight && rect.bottom > 0;
    });
    await addReserve.click();
    await editor.waitFor();
    await page.waitForFunction(() => {
      const form = document.querySelector('[aria-label="Reserve policy editor"]');
      if (!form) return false;
      const rect = form.getBoundingClientRect();
      return rect.top < innerHeight && rect.bottom > 0;
    });
    await editor.getByLabel("Reserve label", { exact: false }).fill("Synthetic emergency reserve");
    await fillCalendarDate(editor, "Policy as of", "2026-10-03");
    await editor.getByLabel("Fixed reserve target", { exact: false }).fill("3000");
    await editor.getByLabel("Protected minimum", { exact: false }).fill("250");
    await editor.getByLabel("Reported reserve balance", { exact: false }).fill("1500");
    await fillCalendarDate(editor, "Balance as of", "2026-10-03");
    await editor.getByLabel("Balance source", { exact: false }).fill("Synthetic test balance");
    await editor.getByLabel("Reserve source", { exact: false }).fill("Synthetic fixture");
    await editor.getByRole("button", { name: "Save reserve", exact: true }).click();
    await page.getByText("Reserve saved.", { exact: true }).waitFor();
    await page.waitForFunction(
      () => Number(document.querySelector("#household-reserves canvas")?.dataset.drawCount) > 0,
    );
    assert.ok(
      goalPolicyResponses.some(
        ({ method, status }) => method === "POST" && status >= 200 && status < 300,
      ),
      "Owner save must be confirmed by the authorized goal-policy API",
    );

    const readPersistedReserve = () => {
      const storage = openStorage({
        path: `${process.env.YACHT_TEST_FIXTURE_DIR}/household.sqlite`,
      });
      try {
        const snapshot = storage.goalPolicies().latestSnapshot("synthetic-household");
        const reserve = snapshot?.reserves.find(
          (item) => item.label === "Synthetic emergency reserve",
        );
        assert.ok(reserve, "The reserve must be persisted in the synthetic SQLite fixture");
        assert.equal(reserve.target.minor, "300000");
        assert.equal(reserve.minimum.minor, "25000");
        assert.equal(reserve.balanceEvidence.amount.minor, "150000");
        assert.equal(reserve.balanceEvidence.asOfOn, "2026-10-03");
        assert.equal(reserve.balanceEvidence.source, "Synthetic test balance");
        assert.equal(reserve.source, "Synthetic fixture");
        return snapshot;
      } finally {
        storage.close();
      }
    };
    const savedSnapshot = readPersistedReserve();

    await harness.visit("/plan");
    await page.getByRole("heading", { name: "Mortgage freedom", exact: true }).waitFor();
    await page
      .getByRole("region", { name: "Household reserves", exact: true })
      .getByRole("group", { name: "Synthetic emergency reserve coverage", exact: true })
      .waitFor();
    const savedPanel = page.getByRole("region", { name: "Household reserves", exact: true });
    const ring = savedPanel.getByRole("group", {
      name: "Synthetic emergency reserve coverage",
      exact: true,
    });
    await page.waitForFunction(
      () => Number(document.querySelector("#household-reserves canvas")?.dataset.drawCount) > 0,
    );
    assert.equal(await ring.getAttribute("data-renderer"), "typegpu-slug");
    assert.equal(
      await page.getByRole("form", { name: "Reserve policy editor", exact: true }).count(),
      0,
    );
    assert.equal(await page.getByRole("button", { name: "Add reserve", exact: true }).count(), 0);
    await ring.focus();
    await ring.press("ArrowRight");
    assert.match(await savedPanel.locator("[data-reserve-id]").innerText(), /Target remaining/);
    await ring.press("Escape");
    for (const colorScheme of ["light", "dark"]) {
      for (const width of [390, 820, 1456]) await inspectSecondary(width, colorScheme, true);
    }

    await setAccessCookie(page, harness.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
    await harness.visit("/budget");
    await page.getByRole("heading", { name: "Budget", exact: true }).waitFor();
    await page.getByRole("region", { name: "Household reserves", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Edit budget", exact: true }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Add reserve", exact: true }).count(), 0);
    assert.equal(
      await page.getByRole("form", { name: "Reserve policy editor", exact: true }).count(),
      0,
    );
    assert.deepEqual(readPersistedReserve(), savedSnapshot);
    harness.assertNoErrors();
    console.log(
      "PASS plan-secondary: empty and saved Budget/month-end/reserve composition across phone/tablet/desktop light/dark; owner reserve save confirmed by API and SQLite; async details anchor, GPU/keyboard interaction, read-only denial.",
    );
  } else {
    await harness.visit("/design-preview");
    await page.getByTestId("safe-to-spend").waitFor();
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll('canvas[data-renderer="typegpu-slug"]')).some(
        (canvas) => Number(canvas.dataset.drawCount) > 0,
      ),
    );
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const assert = async (ok, message) => {
      if (!(await ok)) throw Error(message);
    };
    await assert(
      page
        .getByTestId("safe-to-spend")
        .innerText()
        .then((x) => x === "$1,280"),
      "Initial amount",
    );
    await page.locator('[data-allocation="savings"]:visible').click();
    await page
      .getByText("View exact allocation data", { exact: true })
      .filter({ visible: true })
      .click();
    await assert(
      page
        .locator('tr[data-highlighted="true"]:visible')
        .innerText()
        .then((x) => x.includes("$360")),
      "Linked row did not highlight",
    );
    await page.locator('[data-allocation="reserved-obligations"]:visible').hover();
    await assert(
      page
        .locator('[data-allocation="savings"]:visible')
        .getAttribute("aria-pressed")
        .then((x) => x === "true"),
      "Hover overrode pin",
    );
    await page.locator('[data-allocation="savings"]:visible').focus();
    await page.keyboard.press("Escape");
    await assert(
      page
        .locator('[data-allocation="savings"]:visible')
        .getAttribute("aria-pressed")
        .then((x) => x === "false"),
      "Escape failed",
    );
    await page.getByLabel("Pay period", { exact: true }).selectOption("1");
    await page.waitForTimeout(300);
    await assert(
      page
        .getByTestId("safe-to-spend")
        .innerText()
        .then((x) => x === "$1,600"),
      "Changed period amount",
    );
    await page.getByRole("button", { name: "Review this pay period", exact: true }).click();
    await assert(page.locator("#paycheck-review").isVisible(), "Review did not open");
    await page.getByRole("button", { name: "Components", exact: true }).click();
    await page.waitForTimeout(200);
    await page.getByLabel("Example goal name").fill("A quiet harbor");
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await page.waitForTimeout(200);
    await assert(
      page
        .getByTestId("safe-to-spend")
        .innerText()
        .then((x) => x === "$1,600"),
      "Activity lost period state",
    );
    await page.locator('[data-allocation="savings"]:visible').filter({ visible: true }).click();
    await assert(
      page
        .locator('[data-allocation="savings"]:visible')
        .filter({ visible: true })
        .getAttribute("aria-pressed")
        .then((x) => x === "true"),
      "Activity failed behavior reconnect",
    );
    await page.getByRole("button", { name: "Components", exact: true }).click();
    await page.waitForTimeout(200);
    await assert(
      page
        .getByLabel("Example goal name")
        .inputValue()
        .then((x) => x === "A quiet harbor"),
      "Activity lost input state",
    );
    await page.screenshot({ path: await harness.outputPath("wave1-workshop.png"), fullPage: true });
    await page.getByRole("button", { name: "Overview", exact: true }).click();
    await page.waitForTimeout(200);
    await page.getByLabel("Pay period", { exact: true }).selectOption("0");
    await page.waitForTimeout(300);
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(
      () => document.querySelector("[data-theme]")?.getAttribute("data-theme") === "light",
    );
    await assert(
      page
        .locator("[data-theme]")
        .first()
        .getAttribute("data-theme")
        .then((x) => x === "light"),
      "Light theme",
    );
    await assert(
      page
        .getByRole("button", { name: /Switch to .* theme/ })
        .count()
        .then((x) => x === 0),
      "Theme toggle remains",
    );
    await page.screenshot({ path: await harness.outputPath("wave1-light.png"), fullPage: true });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(
      () => document.querySelector("[data-theme]")?.getAttribute("data-theme") === "dark",
    );
    for (const [width, height] of [
      [1440, 1100],
      [1180, 820],
      [820, 1180],
      [507, 900],
      [320, 800],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      await assert(
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "Overflow at " + width,
      );
      await page.screenshot({
        path: await harness.outputPath(`wave1-${width}.png`),
        fullPage: true,
      });
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByLabel("Pay period", { exact: true }).selectOption("1");
    await page.waitForTimeout(300);
    await assert(
      page
        .getByTestId("safe-to-spend")
        .innerText()
        .then((x) => x === "$1,600"),
      "Reduced motion amount",
    );
    harness.assertNoErrors();
    console.log(
      "Passed: exact totals, linked selection, pin precedence, Escape, period review, Activity state/reconnect, themes, 5 responsive widths, reduced motion; no page errors.",
    );
  }
} catch (e) {
  await page.screenshot({
    path: await harness.outputPath(`verify-app-failure-${Date.now()}.png`),
    fullPage: true,
  });
  console.error(await page.locator("body").innerText());
  throw e;
} finally {
  await harness.close();
}
