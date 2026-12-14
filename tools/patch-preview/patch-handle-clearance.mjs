import assert from "node:assert/strict";
import { setAccessCookie } from "./browser-harness.mjs";

/** Focused UI checks against the shared authenticated synthetic app. No writes or model calls. */
export async function verifyPatchHandleClearance(h) {
  h.page.setDefaultTimeout(15000);
  const normalMotion = process.env.YACHT_PATCH_NORMAL_MOTION === "1";
  const sizes = [
    ["desktop", 1456, 1000],
    ["landscape", 1180, 820],
    ["portrait", 820, 1180],
    ["split", 507, 1000],
    ["phone", 390, 844],
    ["narrow", 320, 844],
  ];
  async function geometry() {
    return h.page.evaluate(() => {
      const b = document.querySelector(".patch-drawer");
      const r = b.getBoundingClientRect();
      const obstacles = [
        ...document.querySelectorAll(
          'main button,main input,main select,main [role="combobox"],[data-app-navigation]',
        ),
      ]
        .filter(
          (e) =>
            e.checkVisibility({ visibilityProperty: true }) && !e.closest('[aria-hidden="true"]'),
        )
        .map((e) => ({
          label: e.getAttribute("aria-label") || e.textContent?.slice(0, 40),
          r: e.getBoundingClientRect(),
        }))
        .filter(
          ({ r: a }) =>
            a.width > 0 &&
            a.height > 0 &&
            a.top < innerHeight &&
            a.bottom > 0 &&
            a.right > r.left &&
            a.left < r.right &&
            a.bottom > r.top &&
            a.top < r.bottom,
        )
        .map(({ label }) => label);
      return {
        box: { x: r.x, y: r.y, width: r.width, height: r.height },
        overlaps: obstacles,
        viewport: { width: innerWidth, height: innerHeight },
      };
    });
  }
  async function protectedPlacement(label) {
    const handle = h.page.getByRole("button", { name: "Let Patch out", exact: true });
    await handle.click();
    const launcher = h.page.locator(".patch-assistant .patch-launcher");
    const questions = h.page.locator('.patch-assistant [aria-label="Patch suggestions"]');
    await launcher.waitFor({ state: "visible" });
    await questions.waitFor({ state: "visible" });
    await h.settleVisuals();
    const placement = await questions.evaluate((element) => getComputedStyle(element).position);
    const orbitButtons = questions.locator(".patch-suggestion-orbit .patch-suggestion");
    const rankedCount = await orbitButtons.count();
    assert.ok(
      rankedCount > 0 && rankedCount <= 3,
      `${label} exposes at most three ranked suggestions`,
    );
    const more = questions.getByRole("button", { name: "More suggestions", exact: true });
    if ((await orbitButtons.count()) && !(await orbitButtons.first().isVisible())) {
      assert.notEqual(placement, "fixed", `${label} hidden orbit should use the in-flow fallback`);
      await more.click();
    }
    if (placement !== "fixed" && (await more.count())) {
      if ((await more.getAttribute("aria-expanded")) !== "true") await more.click();
    }
    const accessibleSuggestions =
      placement === "fixed" ? orbitButtons : questions.locator(".patch-more-suggestions button");
    await accessibleSuggestions.first().waitFor({ state: "visible" });
    const suggestionNames = await accessibleSuggestions.evaluateAll((buttons) =>
      buttons.slice(0, 3).map((button) => ({
        label: button.getAttribute("aria-label") || button.textContent?.trim(),
        tabIndex: button.tabIndex,
      })),
    );
    assert.equal(suggestionNames.length, rankedCount, `${label} has reachable ranked suggestions`);
    assert.ok(suggestionNames.every(({ label, tabIndex }) => label && tabIndex >= 0));
    assert.ok(
      await accessibleSuggestions.evaluateAll((buttons) =>
        buttons.slice(0, 3).every((button) => button.checkVisibility()),
      ),
      `${label} top suggestions are visible to keyboard users`,
    );

    const markers = h.page.locator("[data-patch-protected]");
    const markerCount = await markers.count();
    assert.ok(markerCount > 0, `${label} route must identify protected chart surfaces`);
    for (let index = 0; index < markerCount; index += 1) {
      const marker = markers.nth(index);
      await marker.scrollIntoViewIfNeeded();
      await h.settleVisuals();
      const clearance = await h.page.evaluate((markerIndex) => {
        const marker = document.querySelectorAll("[data-patch-protected]")[markerIndex];
        const launcher = document.querySelector(".patch-assistant .patch-launcher");
        const questions = document.querySelector(
          '.patch-assistant [aria-label="Patch suggestions"]',
        );
        if (!marker || !launcher || !questions)
          throw Error("Protected placement surfaces are missing");
        const box = (element) => {
          const r = element.getBoundingClientRect();
          return {
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
          };
        };
        const overlaps = (a, b) =>
          a.width > 0 &&
          a.height > 0 &&
          b.width > 0 &&
          b.height > 0 &&
          a.left < b.right &&
          a.right > b.left &&
          a.top < b.bottom &&
          a.bottom > b.top;
        const visibleBox = (element) => {
          const rect = box(element);
          for (let parent = element.parentElement; parent; parent = parent.parentElement) {
            const style = getComputedStyle(parent);
            const clip = box(parent);
            if (["auto", "scroll", "hidden", "clip"].includes(style.overflowX)) {
              rect.left = Math.max(rect.left, clip.left);
              rect.right = Math.min(rect.right, clip.right);
            }
            if (["auto", "scroll", "hidden", "clip"].includes(style.overflowY)) {
              rect.top = Math.max(rect.top, clip.top);
              rect.bottom = Math.min(rect.bottom, clip.bottom);
            }
          }
          rect.width = Math.max(0, rect.right - rect.left);
          rect.height = Math.max(0, rect.bottom - rect.top);
          return rect;
        };
        const chart = box(marker);
        const cat = box(launcher);
        const suggestions = [
          ...questions.querySelectorAll(".patch-suggestion, .patch-more-suggestions button"),
        ]
          .filter((element) => element.checkVisibility())
          .map(visibleBox);
        const nav = [...document.querySelectorAll("[data-app-navigation] nav a")]
          .filter((element) => element.checkVisibility())
          .map(box);
        const point = document.elementFromPoint(
          Math.max(0, Math.min(innerWidth - 1, (chart.left + chart.right) / 2)),
          Math.max(0, Math.min(innerHeight - 1, (chart.top + chart.bottom) / 2)),
        );
        return {
          chart,
          cat,
          launcherClearance: launcher.getAttribute("data-clearance"),
          catOverChart: overlaps(cat, chart),
          suggestionOverChart: suggestions.some((suggestion) => overlaps(suggestion, chart)),
          catOverNavigation: nav.some((item) => overlaps(cat, item)),
          suggestionsOverNavigation: suggestions.some((suggestion) =>
            nav.some((item) => overlaps(suggestion, item)),
          ),
          // Some chart controls are a sibling overlay rather than a child of
          // the renderer wrapper. Patch must not intercept their hit target.
          chartReceivesPointer: !!point && !point.closest(".patch-assistant"),
          viewport: { width: innerWidth, height: innerHeight },
        };
      }, index);
      assert.ok(
        clearance.chart.width > 0 && clearance.chart.height > 0,
        `${label} chart marker is visible`,
      );
      assert.ok(
        ["clear", "compact"].includes(clearance.launcherClearance),
        `${label} cat launcher could not find a protected placement`,
      );
      assert.ok(
        clearance.cat.left >= 0 &&
          clearance.cat.right <= clearance.viewport.width + 1 &&
          clearance.cat.top >= 0 &&
          clearance.cat.bottom <= clearance.viewport.height + 1,
        `${label} cat model escapes the visible viewport`,
      );
      assert.equal(clearance.catOverChart, false, `${label} Patch model covers chart ${index}`);
      assert.equal(
        clearance.suggestionOverChart,
        false,
        `${label} suggestions cover chart ${index}`,
      );
      assert.equal(clearance.catOverNavigation, false, `${label} Patch model covers navigation`);
      assert.equal(
        clearance.suggestionsOverNavigation,
        false,
        `${label} suggestions cover navigation`,
      );
      assert.equal(
        clearance.chartReceivesPointer,
        true,
        `${label} chart remains pointer-accessible`,
      );
      if (label.includes("phone") || label.includes("portrait") || label.includes("desktop"))
        await h.page.screenshot({
          path: await h.outputPath(`patch-chart-${label.replaceAll(" ", "-")}-${index}.png`),
        });
    }
    for (const button of await accessibleSuggestions.all()) {
      if (!(await button.isVisible())) continue;
      await button.focus();
      assert.equal(await button.evaluate((element) => document.activeElement === element), true);
    }
    if (
      placement !== "fixed" &&
      (await questions.getByRole("button", { name: "Fewer suggestions", exact: true }).count())
    )
      await questions.getByRole("button", { name: "Fewer suggestions", exact: true }).click();
    if (label.includes("phone") || label.includes("portrait") || label.includes("desktop"))
      await h.page.screenshot({
        path: await h.outputPath(`patch-protected-${label.replaceAll(" ", "-")}.png`),
      });
  }
  async function clear(label) {
    await h.page.locator(".patch-drawer").waitFor({ state: "visible" });
    await h.settleVisuals();
    const g = await geometry();
    assert.ok(
      g.box.width >= 44 && g.box.height >= 44,
      label + " target size " + JSON.stringify(g.box),
    );
    assert.ok(
      g.box.x >= 0 &&
        g.box.x + g.box.width <= g.viewport.width + 1 &&
        g.box.y >= 0 &&
        g.box.y + g.box.height <= g.viewport.height + 1,
      label + " containment",
    );
    assert.deepEqual(g.overlaps, [], label + " overlapping control");
    return g.box;
  }
  async function navigation(path, heading) {
    const link = h.page.locator(`[data-app-navigation] nav a[href="${path}"]`);
    await link.click();
    await h.page.waitForURL("**" + path);
    await h.page.getByRole("heading", { name: heading, exact: true }).waitFor();
  }
  try {
    await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
    await h.page.addInitScript(() => localStorage.setItem("yacht-club.patch.muted", "true"));
    await h.page.route("**/api/assistant/chat", (r) => r.fulfill({ status: 204, body: "" }));
    let inferenceRequests = 0;
    h.page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/assistant/chat") inferenceRequests += 1;
    });
    for (const [name, width, height] of sizes.filter(
      ([name]) => !normalMotion || name === "desktop" || name === "phone",
    ))
      for (const theme of ["light", "dark"]) {
        await h.page.setViewportSize({ width, height });
        await h.page.emulateMedia({
          colorScheme: theme,
          reducedMotion: normalMotion ? "no-preference" : "reduce",
        });
        await h.visit("/plan");
        await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
        await clear(name + " Plan");
        await protectedPlacement(`${name} ${theme} Plan`);
        await navigation("/investments", "Investment decisions");
        await clear(name + " Investments");
        await protectedPlacement(`${name} ${theme} Investments`);
        await navigation("/accounts", "Accounts & activity");
        await clear(name + " Accounts");
        await navigation("/mortgages", "Mortgage");
        await h.page.getByRole("button", { name: "Add statement", exact: true }).click();
        await h.page.getByRole("heading", { name: "Add statement", exact: true }).waitFor();
        const calendar = h.page.getByRole("button", { name: "Choose date from calendar" }).last();
        await calendar.scrollIntoViewIfNeeded();
        await h.page.evaluate(() => {
          const c = [
            ...document.querySelectorAll('button[aria-label="Choose date from calendar"]'),
          ].at(-1);
          const r = c.getBoundingClientRect();
          window.scrollBy(0, r.top - (innerHeight - 135));
        });
        await clear(name + " calendar clearance");
        const hit = await calendar.evaluate((e) => {
          const r = e.getBoundingClientRect();
          return e.contains(document.elementFromPoint(r.right - 3, r.top + r.height / 2));
        });
        assert.equal(hit, true, name + " calendar pointer intercepted");
        const heldBox = await clear(name + " before pointer hold");
        await h.page.mouse.move(heldBox.x + heldBox.width / 2, heldBox.y + heldBox.height / 2);
        await h.page.mouse.down();
        await h.page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
        const duringHold = await geometry();
        assert.equal(duringHold.box.y, heldBox.y, name + " handle moved while held");
        await h.page.mouse.up();
        await h.page.getByRole("button", { name: "Open chat", exact: true }).waitFor();
        await h.page.getByRole("button", { name: "Send Patch home", exact: true }).click();
        await h.page.getByRole("button", { name: "Let Patch out", exact: true }).waitFor();
        await calendar.click();
        await h.page.getByRole("dialog").waitFor();
        await h.page.keyboard.press("Escape");
        await h.page
          .getByRole("textbox", { name: /^Source/ })
          .fill("Unsaved synthetic clearance check");
        await clear(name + " focused input");
        const handle = h.page.getByRole("button", { name: "Let Patch out", exact: true });
        await handle.press("Enter");
        await h.page.getByRole("button", { name: "Open chat", exact: true }).waitFor();
        await h.page.getByRole("button", { name: "Open chat", exact: true }).click();
        await h.page.locator("#patch-conversation").waitFor();
        await h.page.keyboard.press("Escape");
        await h.page.locator("#patch-conversation").waitFor({ state: "detached" });
        await h.page.getByRole("button", { name: "Send Patch home", exact: true }).click();
        await handle.waitFor();
        await clear(name + " tucked home");
        assert.equal(
          await h.page.getByRole("textbox", { name: /^Source/ }).inputValue(),
          "Unsaved synthetic clearance check",
        );
        await calendar.scrollIntoViewIfNeeded();
        await h.page.evaluate(() => {
          const c = [
            ...document.querySelectorAll('button[aria-label="Choose date from calendar"]'),
          ].at(-1);
          const r = c.getBoundingClientRect();
          window.scrollBy(0, r.top - (innerHeight - 135));
        });
        await clear(name + " returning scroll");
        if (
          (name === "phone" && theme === "light") ||
          (name === "portrait" && theme === "light") ||
          (name === "desktop" && theme === "dark")
        )
          await h.page.screenshot({
            path: await h.outputPath(`patch-clearance-${name}-${theme}.png`),
          });
        await h.page.getByRole("button", { name: "Cancel", exact: true }).click();
        await navigation("/plan", "Plan");
        await clear(name + " route return");
        console.log(
          `PASS ${name}/${theme}: navigation, home clearance, calendar click, keyboard summon, chat, tuck, retained unsaved input`,
        );
      }
    h.assertNoErrors();
    assert.equal(
      inferenceRequests,
      0,
      "Placement and keyboard inspection must not submit a Patch question",
    );
    console.log("PASS no page errors or model calls; no financial writes.");
  } catch (e) {
    console.error(
      "Patch interaction state",
      await h.page.locator(".patch-assistant").evaluate((el) => ({
        phase: el.getAttribute("data-patch-state"),
        handleOpen: el.querySelector(".patch-drawer")?.getAttribute("data-open"),
        clearance: el.querySelector(".patch-drawer")?.getAttribute("data-home-clearance"),
      })),
    );
    await h.page.screenshot({ path: await h.outputPath("patch-clearance-failure.png") });
    throw e;
  }
}
