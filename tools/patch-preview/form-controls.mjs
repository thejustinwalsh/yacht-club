/** Shared user-like interactions with the real accessible primitives. */
export async function fillCalendarDate(page, label, value) {
  const [year, month, day] = value.split("-");
  const group = page.getByRole("group", { name: label, exact: true });
  for (const [part, text] of [
    ["month", month],
    ["day", day],
    ["year", year],
  ]) {
    const segment = group.getByRole("spinbutton", {
      name: new RegExp(`^${part}`, "i"),
    });
    await segment.fill(text);
  }
  await group.getByRole("spinbutton", { name: /^year/i }).press("Tab");
}
export async function fillEntryTimestamp(page, value) {
  await fillCalendarDate(page, "Entry date", value.slice(0, 10));
  await page.getByLabel("Time (UTC)", { exact: false }).fill(value.slice(11, 19));
}
export async function chooseSelect(page, label, option) {
  const matches = (text) => (typeof option === "string" ? text === option : option.test(text));
  for (const control of await page.getByLabel(label, { exact: true }).all()) {
    if (!(await control.isVisible())) continue;
    const tagName = await control.evaluate((element) => element.tagName);
    if (tagName !== "SELECT") continue;
    for (const nativeOption of await control.locator("option").all()) {
      if (!matches(await nativeOption.innerText())) continue;
      const value = await nativeOption.getAttribute("value");
      if (value === null) throw new Error(`Option ${String(option)} has no value.`);
      await control.selectOption(value);
      return;
    }
    throw new Error(`Option ${String(option)} not found for ${label}.`);
  }
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await page.getByRole("button", { name: new RegExp(`(?:^| )${escapedLabel}$`) }).click();
  const optionRoot = typeof page.page === "function" ? page.page() : page;
  await optionRoot.getByRole("option", { name: option, exact: true }).click();
}

/** Expands a native disclosure through its visible control without toggling it shut. */
export async function openDisclosure(scope, label) {
  const summary = scope.getByText(label, { exact: true });
  if (!(await summary.evaluate((element) => element.closest("details")?.open)))
    await summary.click();
}

/** Selects the same budget draft through its wide rail or narrow picker. */
export async function chooseBudgetAllocation(page, label) {
  const rail = page.getByRole("button", { name: `Edit ${label}`, exact: true });
  if (await rail.isVisible()) await rail.click();
  else {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await chooseSelect(page, "Allocation", new RegExp(`^${escaped} · `));
  }
}
