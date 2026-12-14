import assert from "node:assert/strict";
import { chooseSelect, fillCalendarDate, openDisclosure } from "./form-controls.mjs";

/** Reviews explicit synthetic assumptions through the product, never private sources. */
export async function createReviewedTaxAssumptions(page, accountName, profile = "Other") {
  await page.getByRole("button", { name: "Tax assumptions", exact: true }).click();
  const panel = page.getByRole("region", { name: "Tax assumptions", exact: true });
  await panel.getByRole("button", { name: "Add assumptions", exact: true }).click();
  await fillCalendarDate(page, "Effective from", "2026-01-01");
  await panel.getByRole("checkbox", { name: accountName, exact: true }).check();
  await chooseSelect(page, "Asset tax profile", profile);
  await panel.getByLabel("Jurisdiction", { exact: false }).fill("Synthetic test jurisdiction");
  await panel.getByRole("button", { name: "Save tax assumptions", exact: true }).click();
  await panel
    .getByRole("button", { name: "Save tax assumptions", exact: true })
    .waitFor({ state: "detached" });
  await page.reload();
  await page.getByRole("button", { name: "Tax assumptions", exact: true }).click();
  await chooseSelect(page, "Saved assumptions", new RegExp(accountName));
  await panel.getByText("Draft", { exact: true }).waitFor();
  await panel.getByRole("button", { name: "View/edit", exact: true }).click();
  assert.equal(
    await panel.getByLabel("Jurisdiction", { exact: false }).inputValue(),
    "Synthetic test jurisdiction",
  );
  await openDisclosure(panel, "Evidence sources · 0");
  await panel.getByRole("button", { name: "Add evidence source", exact: true }).click();
  await panel.getByLabel("Title", { exact: false }).fill("Synthetic rate evidence");
  await panel
    .getByLabel("URL", { exact: true })
    .fill("https://example.invalid/synthetic-rate-evidence");
  await fillCalendarDate(page, "Retrieved on", "2026-09-29");
  await chooseSelect(page, "Treatment", "Supported rate");
  await chooseSelect(page, "Evidence source", "Synthetic rate evidence");
  await panel.getByLabel("Short-term rate", { exact: true }).fill("22.35");
  await panel.getByLabel("Long-term rate", { exact: true }).fill("15.50");
  await chooseSelect(page, "Status", "Approved");
  await panel.getByRole("button", { name: "Save tax assumptions", exact: true }).click();
  await panel.getByText("Reviewed", { exact: true }).waitFor();
  await panel.getByText("Revision 2", { exact: true }).waitFor();
  return panel;
}
