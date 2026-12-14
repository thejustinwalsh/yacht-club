import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

if (!process.env.YACHT_TEST_MODEL_STATE_URL) {
  throw new Error("Set YACHT_TEST_MODEL_STATE_URL to the local Portless fixture /test-state URL.");
}
if (!process.env.YACHT_TEST_OWNER_COOKIE || !process.env.YACHT_TEST_READ_ONLY_COOKIE) {
  throw new Error("Source the private synthetic browser fixture before running verification.");
}

const h = await openHarness({
  viewport: { width: 1280, height: 900 },
  colorScheme: "light",
});
h.page.setDefaultTimeout(30_000);
const browserRequests = [];
const chatHttpFailures = [];
const chatHistoryRequests = [];
let activeChatStage = "before chat";
h.page.on("request", (request) => {
  const url = request.url();
  const body = request.postData() ?? "";
  browserRequests.push({
    url,
    hasToolProtocol:
      url.endsWith("/api/assistant/chat") &&
      /manage_tracked_plan|sourceRevisions|proposalId/.test(body),
  });
  if (url.endsWith("/api/assistant/chat")) {
    try {
      const value = request.postDataJSON();
      if (value?.action === "history" && typeof value.conversationId === "string")
        chatHistoryRequests.push(value.conversationId);
    } catch {
      // Streaming chat requests may not use JSON; only count explicit history reads.
    }
  }
});
h.page.on("response", (response) => {
  if (response.status() >= 400 && new URL(response.url()).pathname === "/api/assistant/chat") {
    const request = response.request();
    let action = null;
    try {
      action = request.postDataJSON()?.action ?? null;
    } catch {}
    const failure = {
      status: response.status(),
      method: request.method(),
      action,
      stage: activeChatStage,
    };
    chatHttpFailures.push(failure);
    console.log("Synthetic chat route response:", JSON.stringify(failure));
  }
});

function fixtureState() {
  const raw = execFileSync(
    "curl",
    [
      "--silent",
      "--show-error",
      "--fail",
      "--max-time",
      "5",
      process.env.YACHT_TEST_MODEL_STATE_URL,
    ],
    { encoding: "utf8" },
  );
  return JSON.parse(raw);
}

async function waitForFixture(predicate, message, timeoutMs = 12_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const state = fixtureState();
    if (predicate(state)) return state;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

async function startChat(cookie, path = "/plan") {
  await setAccessCookie(h.page, h.url, cookie);
  const heading = path === "/budget" ? "Budget" : "Plan";
  await h.page.goto(new URL(path, h.url).toString());
  await h.page.getByRole("heading", { name: heading, exact: true }).waitFor();
  await h.page.evaluate(() => {
    localStorage.removeItem("yacht.patch.conversation.v1");
    localStorage.setItem("yacht-club.patch.muted", "true");
  });
  await h.page.reload();
  await h.page.getByRole("heading", { name: heading, exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  return h.page.getByRole("textbox", { name: "Ask Patch", exact: true });
}

async function currentConversationId() {
  return h.page.evaluate(() => {
    const raw = localStorage.getItem("yacht.patch.conversation.v1");
    if (!raw) return null;
    try {
      const record = JSON.parse(raw);
      return typeof record?.conversationId === "string" ? record.conversationId : null;
    } catch {
      return null;
    }
  });
}

async function historyRequestCountAfterQuiet(conversationId) {
  let previous = -1;
  let stablePolls = 0;
  for (let poll = 0; poll < 20; poll += 1) {
    const count = chatHistoryRequests.filter((id) => id === conversationId).length;
    if (count === previous) stablePolls += 1;
    else stablePolls = 0;
    if (stablePolls >= 3) return count;
    previous = count;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return chatHistoryRequests.filter((id) => id === conversationId).length;
}

async function send(textbox, input) {
  activeChatStage = /vacation/i.test(input)
    ? "reader goal proposal"
    : /weekend classes/i.test(input) && /apply/i.test(input)
      ? "owner category apply"
      : /weekend classes/i.test(input)
        ? "owner category proposal"
        : /internet service/i.test(input) && /apply/i.test(input)
          ? "revoked obligation apply attempt"
          : /internet service/i.test(input)
            ? "owner obligation proposal"
            : "other chat";
  const before = fixtureState();
  await textbox.fill(input);
  const submitted = h.page.waitForRequest(
    (request) => request.url().endsWith("/api/assistant/chat") && request.method() === "POST",
  );
  await h.page.getByRole("button", { name: "Send", exact: true }).click();
  const request = (await submitted).postDataJSON();
  assert.equal(request.input, input);
  await waitForFixture(
    (state) =>
      state.requests > before.requests && state.toolResults.length > before.toolResults.length,
    "The local planning model did not complete the requested tool flow.",
  );
}

async function planningContext(conversationId) {
  return h.page.evaluate(async (conversationId) => {
    const response = await fetch("/api/assistant/planning", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ action: "context", ...(conversationId ? { conversationId } : {}) }),
    });
    return { status: response.status, value: await response.json() };
  }, conversationId);
}

async function saveScreenshot(filename) {
  await h.settleVisuals();
  await h.page.screenshot({ path: await h.outputPath(filename), fullPage: false });
}

function lastProposalResult(state) {
  return (
    [...state.toolResults].reverse().find((entry) => entry.summary?.action === "proposal")
      ?.summary ?? null
  );
}

function assertCleanHouseholdText() {
  return h.page
    .locator("body")
    .innerText()
    .then((visible) => {
      assert.doesNotMatch(visible, /manage_tracked_plan|sourceRevisions|proposalId|tool call/i);
      assert.doesNotMatch(visible, /synthetic-planning-[a-f0-9]{32,}/i);
    });
}

try {
  await h.page.addInitScript(() => localStorage.setItem("yacht-club.patch.muted", "true"));

  // A read-only member can ask Patch to propose a dated goal, but the chat only
  // displays the server-fetched request and never offers a save action.
  const baseline = fixtureState();
  const readerTextbox = await startChat(process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await send(
    readerTextbox,
    "Add a vacation savings goal for $3,900 due in three months. Let the household review it.",
  );
  const readerCard = h.page.getByRole("region", { name: "Patch plan proposal" });
  await readerCard.waitFor();
  await h.page.getByText("I sent Vacation for household review.", { exact: true }).waitFor();
  await assertCleanHouseholdText();
  await readerCard.getByText("Awaiting review", { exact: true }).waitFor();
  await readerCard.getByText("Sent for household review.", { exact: true }).waitFor();
  assert.equal(
    await readerCard.getByRole("button", { name: "Send for review", exact: true }).count(),
    0,
  );
  assert.equal(await readerCard.getByRole("button", { name: "Save goal", exact: true }).count(), 0);
  await readerCard.getByText("USD 3,900.00", { exact: true }).waitFor();
  const readerState = await waitForFixture(
    (state) => state.toolCalls.length >= baseline.toolCalls.length + 2,
    "Read-only goal request did not call context and propose tools.",
  );
  assert.deepEqual(
    readerState.toolCalls.slice(baseline.toolCalls.length).map(({ action }) => action),
    ["context", "propose"],
  );
  const goalProposal = lastProposalResult(readerState);
  assert.equal(goalProposal?.kind, "goal");
  assert.equal(goalProposal?.resourceId, "vacation-2027");
  assert.deepEqual(goalProposal?.target, { currency: "USD", minor: "390000" });
  assert.match(goalProposal?.targetOn ?? "", /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(readerState.toolResults.at(-1)?.summary?.status, "pending");
  await saveScreenshot("patch-planning-read-only-proposal.png");

  const proposalId = goalProposal.id;
  // Clear the reader-owned session while the reader identity is still active;
  // switching identities first makes the app correctly return 404 for history.
  await h.page.evaluate(() => localStorage.removeItem("yacht.patch.conversation.v1"));
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.page.goto(new URL("/plan", h.url).toString());
  const pendingNavigation = h.page.getByRole("link", { name: /1 pending plan request/i });
  await pendingNavigation.waitFor();
  assert.equal(
    new URL(await pendingNavigation.getAttribute("href"), h.url).pathname,
    "/plan-requests",
  );
  await pendingNavigation.click();
  await h.page.getByRole("heading", { name: "Plan requests", exact: true }).waitFor();
  await h.page
    .getByRole("navigation", { name: "Review types" })
    .getByRole("link", { name: "Plan requests", exact: true })
    .waitFor();
  await saveScreenshot("patch-planning-review-queue.png");
  const goalRow = h.page.getByRole("listitem").filter({ hasText: "Vacation" });
  await goalRow.getByText("USD 3,900.00", { exact: false }).waitFor();
  await goalRow.getByRole("button", { name: "Apply", exact: true }).click();
  await h.page.getByRole("status").filter({ hasText: "Change applied." }).waitFor();
  await h.page.getByText("No pending proposals.", { exact: true }).waitFor();
  await h.page.reload();
  await h.page.getByText("No pending proposals.", { exact: true }).waitFor();
  let contextResult = await planningContext();
  assert.equal(contextResult.status, 200);
  assert.ok(contextResult.value.records.goals.some((goal) => goal.id === "vacation-2027"));
  await saveScreenshot("patch-planning-owner-review-applied.png");

  // The owner grants one exact session/resource pair, then the model uses the
  // real apply tool. Reloaded planning context must contain exactly one copy.
  const ownerTextbox = await startChat(process.env.YACHT_TEST_OWNER_COOKIE, "/budget");
  await send(
    ownerTextbox,
    "Create a $60 monthly Weekend classes budget category; let me review before saving.",
  );
  const categoryCard = h.page.getByRole("region", { name: "Patch plan proposal" });
  await categoryCard.waitFor();
  await categoryCard.getByRole("heading", { name: "Weekend classes", exact: true }).waitFor();
  await categoryCard.getByRole("button", { name: "Allow Patch edits", exact: true }).click();
  await h.page
    .getByRole("status")
    .filter({ hasText: "Patch can save this proposed change for this session." })
    .waitFor();
  await categoryCard.getByRole("button", { name: "Revoke session edits", exact: true }).waitFor();
  const grantState = fixtureState();
  const categoryProposalSummary = lastProposalResult(grantState);
  assert.equal(categoryProposalSummary?.kind, "budget-category");
  const householdContext = await planningContext();
  const categoryProposal = householdContext.value.pendingProposals.find(
    (proposal) => proposal.id === categoryProposalSummary?.id,
  );
  assert.ok(categoryProposal);
  const proposalContext = await planningContext(categoryProposal.sessionId);
  assert.equal(proposalContext.value.role, "owner");
  assert.ok(
    grantState.toolCalls.some((call) => call.action === "context"),
    "the real provider requested current planning context before applying changes",
  );
  const sessionId = categoryProposal.sessionId;
  const exactGrant = proposalContext.value.grants.find(
    (grant) =>
      grant.sessionId === sessionId &&
      grant.resources.some(
        (resource) =>
          resource.kind === "budget-category" &&
          resource.id === "weekend-classes" &&
          resource.operations?.includes("create"),
      ),
  );
  assert.ok(
    exactGrant,
    "grant is bound to the active conversation and exact category create operation",
  );

  const categoryConversationId = await currentConversationId();
  assert.ok(categoryConversationId);
  const historyCountBeforeApply = await historyRequestCountAfterQuiet(categoryConversationId);
  await send(ownerTextbox, "Apply the Weekend classes budget category now.");
  await h.page
    .getByText("I saved Weekend classes to the household plan.", { exact: true })
    .waitFor();
  await h.page.getByRole("button", { name: "Edit Weekend classes", exact: true }).waitFor();
  const historyCountAfterApply = await historyRequestCountAfterQuiet(categoryConversationId);
  assert.equal(
    historyCountAfterApply,
    historyCountBeforeApply,
    "planning refreshes and the written apply answer must not re-fetch history for the open session",
  );
  const appliedState = await waitForFixture(
    (state) =>
      state.toolCalls.filter(
        (call) => call.action === "apply" && call.resourceId === "weekend-classes",
      ).length > 0,
    "The owner conversation did not call manage_tracked_plan apply for the category.",
  );
  assert.ok(
    appliedState.toolResults.some(
      (entry) =>
        entry.summary?.action === "proposal" &&
        entry.summary.kind === "budget-category" &&
        entry.summary.resourceId === "weekend-classes" &&
        entry.summary.status === "applied",
    ),
  );
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Budget", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Edit Weekend classes", exact: true }).waitFor();
  contextResult = await planningContext();
  assert.equal(contextResult.status, 200);
  const categories = contextResult.value.records.budgetCategories.filter(
    (entry) => entry.category.id === "weekend-classes",
  );
  assert.equal(categories.length, 1);
  assert.equal(categories[0].allocation?.amount?.amount?.minor, "6000");
  await saveScreenshot("patch-planning-owner-category-saved.png");

  // A different session's grant is explicitly revoked before Patch tries to
  // apply an obligation. The proposal remains pending and no obligation lands.
  await h.page.evaluate(() => localStorage.removeItem("yacht.patch.conversation.v1"));
  await h.page.goto(new URL("/plan", h.url).toString());
  await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  const obligationTextbox = h.page.getByRole("textbox", { name: "Ask Patch", exact: true });
  await send(
    obligationTextbox,
    "Add an internet service obligation of $75 due monthly; I will review it first.",
  );
  const obligationCard = h.page.getByRole("region", { name: "Patch plan proposal" });
  await obligationCard.waitFor();
  await obligationCard.getByRole("heading", { name: "Internet service", exact: true }).waitFor();
  const obligationProposalSummary = lastProposalResult(fixtureState());
  assert.equal(obligationProposalSummary?.kind, "obligation");
  await obligationCard.getByRole("button", { name: "Allow Patch edits", exact: true }).click();
  await h.page
    .getByRole("status")
    .filter({ hasText: "Patch can save this proposed change for this session." })
    .waitFor();
  const obligationHouseholdContext = await planningContext();
  const grantedObligation = obligationHouseholdContext.value.pendingProposals.find(
    (proposal) => proposal.id === obligationProposalSummary?.id,
  );
  assert.ok(grantedObligation);
  const grantedObligationContext = await planningContext(grantedObligation.sessionId);
  const grantForObligation = grantedObligationContext.value.grants.find(
    (grant) =>
      grant.sessionId === grantedObligation.sessionId &&
      grant.resources.some(
        (resource) =>
          resource.kind === "obligation" &&
          resource.id === "internet-service" &&
          resource.operations?.includes("create"),
      ),
  );
  assert.ok(
    grantForObligation,
    "obligation grant is bound to its own Patch session and exact resource",
  );
  const revokeResponsePromise = h.page.waitForResponse((response) => {
    const request = response.request();
    if (!response.url().endsWith("/api/assistant/planning") || request.method() !== "POST")
      return false;
    try {
      return request.postDataJSON()?.action === "revoke";
    } catch {
      return false;
    }
  });
  await obligationCard.getByRole("button", { name: "Revoke session edits", exact: true }).click();
  const revokeResponse = await revokeResponsePromise;
  assert.equal(revokeResponse.status(), 200);
  const revokedGrant = await revokeResponse.json();
  assert.equal(revokedGrant.id, grantForObligation.id);
  assert.ok(typeof revokedGrant.revokedAt === "string");
  await h.page
    .getByRole("status")
    .filter({ hasText: "Patch’s session edit access was removed." })
    .waitFor();
  const afterRevoke = await planningContext(grantedObligation.sessionId);
  const obligationProposal = afterRevoke.value.pendingProposals.find(
    (proposal) => proposal.id === obligationProposalSummary?.id,
  );
  assert.ok(obligationProposal);
  assert.ok(
    !afterRevoke.value.grants.some((grant) => grant.id === grantForObligation.id),
    "the revoked obligation grant no longer appears among active grants",
  );

  const beforeDeniedApply = fixtureState();
  await send(obligationTextbox, "Apply the Internet service obligation now.");
  await waitForFixture(
    (state) =>
      state.toolCalls.filter(
        (call) => call.action === "apply" && call.resourceId === "internet-service",
      ).length > 0,
    "The revoked obligation session did not attempt the model apply tool.",
  );
  const afterDeniedApply = fixtureState();
  assert.ok(afterDeniedApply.toolCalls.length > beforeDeniedApply.toolCalls.length);
  assert.equal(
    afterDeniedApply.toolResults.filter(
      (entry) =>
        entry.summary?.action === "proposal" &&
        entry.summary.resourceId === "internet-service" &&
        entry.summary.status === "applied",
    ).length,
    0,
  );
  await h.page.reload();
  await h.page.getByText("Complete your pay-period setup", { exact: true }).waitFor();
  contextResult = await planningContext();
  assert.ok(
    contextResult.value.pendingProposals.some((proposal) => proposal.id === obligationProposal.id),
  );
  assert.ok(
    !contextResult.value.records.obligations.some(
      (obligation) => obligation.id === "internet-service",
    ),
  );

  // Check the same connected proposal surface at tablet and phone widths.
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page.getByRole("textbox", { name: "Ask Patch", exact: true }).waitFor();
  await h.page.setViewportSize({ width: 820, height: 900 });
  await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
  await saveScreenshot("patch-planning-tablet-820.png");
  await h.page.setViewportSize({ width: 390, height: 844 });
  const viewportCheck = await h.page.evaluate(() => ({
    width: innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    composerHeight:
      document.querySelector(".assistant-composer")?.getBoundingClientRect().height ?? 0,
    navigation: (() => {
      const expectedLabels = new Set([
        "Plan",
        "Budget",
        "Investing",
        "Mortgage",
        "Reviews",
        "Accounts",
        "Setup",
      ]);
      return Array.from(document.querySelectorAll("[data-app-navigation] nav a")).map((link) => {
        const spans = Array.from(link.querySelectorAll("span"));
        const label = spans.find(
          (span) =>
            expectedLabels.has(span.textContent?.trim() ?? "") && span.getClientRects().length > 0,
        );
        const labelRect = label?.getBoundingClientRect();
        const badge = spans.find(
          (span) =>
            span.getAttribute("aria-hidden") === "true" &&
            /^\d+(\+)?$/.test(span.textContent?.trim() ?? ""),
        );
        const badgeRect = badge?.getBoundingClientRect();
        return {
          label: label?.textContent?.trim() ?? null,
          labelRect: labelRect
            ? {
                left: labelRect.left,
                right: labelRect.right,
                top: labelRect.top,
                bottom: labelRect.bottom,
              }
            : null,
          badgeRect: badgeRect
            ? {
                left: badgeRect.left,
                right: badgeRect.right,
                top: badgeRect.top,
                bottom: badgeRect.bottom,
              }
            : null,
        };
      });
    })(),
  }));
  await saveScreenshot("patch-planning-phone-390.png");
  assert.equal(viewportCheck.width, 390);
  assert.ok(
    viewportCheck.documentWidth <= 391,
    `horizontal overflow at 390px: ${viewportCheck.documentWidth}px`,
  );
  assert.ok(viewportCheck.composerHeight > 0 && viewportCheck.composerHeight <= 110);
  const navigationLabels = viewportCheck.navigation.filter((entry) => entry.labelRect !== null);
  assert.deepEqual(
    navigationLabels.map((entry) => entry.label).sort(),
    ["Accounts", "Budget", "Investing", "Mortgage", "Plan", "Reviews", "Setup"].sort(),
    `all seven navigation labels should remain visible at 390px: ${JSON.stringify(viewportCheck.navigation)}`,
  );
  for (let index = 0; index < navigationLabels.length; index += 1) {
    const current = navigationLabels[index];
    for (const other of navigationLabels.slice(index + 1)) {
      const a = current.labelRect;
      const b = other.labelRect;
      const overlaps =
        a.left < b.right - 1 &&
        b.left < a.right - 1 &&
        a.top < b.bottom - 1 &&
        b.top < a.bottom - 1;
      assert.equal(
        overlaps,
        false,
        `navigation labels overlap at 390px: ${current.label} and ${other.label}; ${JSON.stringify(viewportCheck.navigation)}`,
      );
    }
  }
  const reviewGeometry = viewportCheck.navigation.find((entry) => entry.label === "Reviews");
  assert.ok(reviewGeometry?.badgeRect, "pending review badge remains visible at 390px");
  const reviewLabelRect = reviewGeometry.labelRect;
  const badgeRect = reviewGeometry.badgeRect;
  assert.equal(
    reviewLabelRect.left < badgeRect.right - 1 &&
      badgeRect.left < reviewLabelRect.right - 1 &&
      reviewLabelRect.top < badgeRect.bottom - 1 &&
      badgeRect.top < reviewLabelRect.bottom - 1,
    false,
    `pending review badge must not overlap its label at 390px: ${JSON.stringify(reviewGeometry)}`,
  );

  assert.ok(browserRequests.some(({ url }) => url.endsWith("/api/assistant/chat")));
  assert.ok(browserRequests.some(({ url }) => url.endsWith("/api/assistant/planning")));
  assert.ok(
    browserRequests.every(({ url }) => !/\/v1\//.test(url)),
    "provider API remains server-side",
  );
  assert.ok(
    browserRequests.every(
      ({ url, hasToolProtocol }) => !url.endsWith("/api/assistant/chat") || !hasToolProtocol,
    ),
    "model tool protocol stays server-side and is not sent as chat input",
  );
  await assertCleanHouseholdText();
  h.assertNoErrors();
  console.log(
    "PASS: read-only Patch proposal, owner review persistence, session-scoped model apply, revoked-grant denial, and 1280/820/390 responsive checks completed using only the local synthetic model fixture.",
  );
} finally {
  await h.close();
}
