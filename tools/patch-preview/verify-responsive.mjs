import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { verifyPatchHandleClearance } from "./patch-handle-clearance.mjs";

// Shares the app browser harness; local login is explicitly synthetic and dev-only.
const h = await openHarness();
const sizes = [
  ["phone", 390, 844],
  ["narrow-tablet", 585, 900],
  ["split-view", 507, 1000],
  ["ipad-portrait", 820, 1180],
  ["ipad-landscape", 1180, 820],
  ["desktop", 1440, 1000],
];
try {
  if (process.env.YACHT_PATCH_CLEARANCE_ONLY === "1") {
    await verifyPatchHandleClearance(h);
    process.exitCode = 0;
  } else {
    await h.page.emulateMedia({ reducedMotion: "reduce" });
    if (process.env.YACHT_LOCAL_SIGNIN === "1") {
      await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
    }
    const routes = process.env.YACHT_LOCAL_SIGNIN === "1" ? ["workshop", "plan"] : ["workshop"];
    for (const route of routes) {
      await h.visit(`/${route}`);
      await h.page.locator('canvas[data-renderer="typegpu-slug"]').first().waitFor();
      for (const theme of ["light", "dark"]) {
        await h.page.emulateMedia({ colorScheme: theme });
        for (const [name, width, height] of sizes) {
          await h.page.setViewportSize({ width, height });
          await h.page.evaluate(async () => {
            await document.fonts.ready;
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(resolve)),
            );
          });
          const faults = await h.page.evaluate(() => {
            const errors = [];
            if (document.documentElement.scrollWidth > innerWidth + 1) errors.push("page overflow");
            for (const control of document.querySelectorAll(
              'main input, main button, main [role="combobox"]',
            )) {
              const rect = control.getBoundingClientRect();
              const surface = control.closest("section, article");
              if (
                rect.width <= 1 ||
                rect.height <= 1 ||
                !surface ||
                control.type === "hidden" ||
                control.closest('[aria-hidden="true"]')
              )
                continue;
              const bounds = surface.getBoundingClientRect();
              if (rect.right > bounds.right + 1 || rect.left < bounds.left - 1)
                errors.push(`control outside surface: ${control.outerHTML.slice(0, 250)}`);
            }
            for (const link of document.querySelectorAll("[data-app-navigation] nav a")) {
              const rect = link.getBoundingClientRect();
              if (rect.left < -1 || rect.right > innerWidth + 1 || rect.height < 44)
                errors.push("inaccessible navigation target");
            }
            return errors;
          });
          assert.deepEqual(faults, [], `${route}/${theme}/${name}`);
          await h.page
            .locator('canvas[data-renderer="typegpu-slug"]')
            .first()
            .scrollIntoViewIfNeeded();
          await h.page.waitForFunction(
            () =>
              Number(
                document
                  .querySelector('canvas[data-renderer="typegpu-slug"]')
                  ?.getAttribute("data-draw-count"),
              ) > 0,
          );
          if (process.env.YACHT_CAPTURE === "1") {
            await h.page.screenshot({
              path: await h.outputPath(`responsive-${route}-${theme}-${name}.png`),
              fullPage: true,
            });
          }
          console.log(`PASS ${route} ${theme} ${name}`);
        }
      }
      if (route === "workshop") {
        await h.page.setViewportSize({ width: 390, height: 844 });
        await h.page.getByRole("button", { name: "Choose date from calendar" }).click();
        await h.page.getByRole("dialog").waitFor();
        await h.page.keyboard.press("Escape");
        console.log("PASS mobile calendar interaction");
      }
    }
    h.assertNoErrors();
  }
} finally {
  await h.close();
}
