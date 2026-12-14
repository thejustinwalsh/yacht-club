import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRobinhoodActivation,
  parseRobinhoodActivationReview,
  robinhoodActivityKey,
  type RobinhoodActivationReview,
} from "../src/robinhood-activation.ts";
import type { RobinhoodActivityPreview, RobinhoodActivityRow } from "../src/robinhood-activity.ts";
import { parseRobinhoodActivityCsv } from "../src/robinhood-activity.ts";

const row = (overrides: Partial<RobinhoodActivityRow> = {}): RobinhoodActivityRow => ({
  row: 2,
  cells: [],
  activityOn: "2025-01-02",
  processOn: null,
  settleOn: null,
  instrument: "ABC",
  description: "ABC Inc",
  code: "Buy",
  kind: "buy",
  quantity: { atoms: "3", scale: 0 },
  amount: { currency: "USD", minor: "-1001" },
  price: { atoms: "3336667", scale: 6 },
  ...overrides,
});
const preview = (
  rows: RobinhoodActivityRow[],
  issues: RobinhoodActivityPreview["issues"] = [],
): RobinhoodActivityPreview => ({ headers: [], rows, issues, rowCount: rows.length });
const review = (overrides: Partial<RobinhoodActivationReview> = {}): RobinhoodActivationReview => ({
  householdId: "home",
  reportId: "report",
  requestId: "request",
  assetMappings: [{ instrument: "ABC", assetId: "asset.abc" }],
  ignoredRows: [],
  sales: [],
  confirmAcquisitionBasis: true,
  ...overrides,
});

test("builds deterministic exact acquisition lots and explicit partial then full sale allocations", () => {
  const buys = [
    row(),
    row({
      row: 3,
      activityOn: "2025-01-04",
      quantity: { atoms: "125", scale: 2 },
      amount: { currency: "USD", minor: "-2500" },
    }),
  ];
  const sell = row({
    row: 4,
    kind: "sell",
    code: "Sell",
    activityOn: "2025-02-01",
    quantity: { atoms: "325", scale: 2 },
    amount: { currency: "USD", minor: "2000" },
  });
  const out = buildRobinhoodActivation({
    reportId: "report",
    preview: preview([...buys, sell]),
    review: review({
      sales: [
        {
          row: 4,
          allocations: [
            {
              purchaseRow: 2,
              quantity: { atoms: "2", scale: 0 },
              allocatedCostBasis: { currency: "USD", minor: "667" },
            },
            {
              purchaseRow: 3,
              quantity: { atoms: "125", scale: 2 },
              allocatedCostBasis: { currency: "USD", minor: "2500" },
            },
          ],
        },
      ],
    }),
  });
  assert.deepEqual(
    out.lots.map((lot) => lot.id),
    ["report:row:2", "report:row:3"],
  );
  assert.equal(out.lots[0].costBasis.minor, "1001");
  assert.deepEqual(
    out.allocations.map((item) => item.id),
    ["report:sale:4:lot:2", "report:sale:4:lot:3"],
  );
});

test("requires explicit mappings and explicit acknowledgement for unknown events", () => {
  const unknown = row({ row: 5, kind: "needs-review", code: "X", quantity: null, amount: null });
  const p = preview([row(), unknown], [{ row: 5, message: "unrecognized" }]);
  assert.throws(() =>
    buildRobinhoodActivation({ reportId: "report", preview: p, review: review() }),
  );
  assert.equal(
    buildRobinhoodActivation({
      reportId: "report",
      preview: p,
      review: review({ ignoredRows: [5] }),
    }).lots.length,
    1,
  );
  assert.throws(() =>
    buildRobinhoodActivation({
      reportId: "report",
      preview: preview([row()]),
      review: review({ assetMappings: [] }),
    }),
  );
  assert.throws(() =>
    buildRobinhoodActivation({
      reportId: "report",
      preview: preview([row(), unknown], [{ row: 5, message: "unrecognized" }]),
      review: review({ ignoredRows: [2] }),
    }),
  );
});

test("rejects unallocated, mismatched, ineligible, oversold, and malformed-source sales", () => {
  const sell = row({
    row: 4,
    kind: "sell",
    code: "Sell",
    activityOn: "2025-02-01",
    quantity: { atoms: "4", scale: 0 },
    amount: { currency: "USD", minor: "2000" },
  });
  const p = preview([row(), sell]);
  const run = (allocations: RobinhoodActivationReview["sales"][number]["allocations"]) =>
    buildRobinhoodActivation({
      reportId: "report",
      preview: p,
      review: review({ sales: [{ row: 4, allocations }] }),
    });
  assert.throws(() => run([]));
  assert.throws(() =>
    run([
      {
        purchaseRow: 2,
        quantity: { atoms: "3", scale: 0 },
        allocatedCostBasis: { currency: "USD", minor: "1001" },
      },
    ]),
  );
  assert.throws(() =>
    run([
      {
        purchaseRow: 99,
        quantity: { atoms: "4", scale: 0 },
        allocatedCostBasis: { currency: "USD", minor: "1001" },
      },
    ]),
  );
  assert.throws(() =>
    run([
      {
        purchaseRow: 2,
        quantity: { atoms: "4", scale: 0 },
        allocatedCostBasis: { currency: "USD", minor: "1001" },
      },
    ]),
  );
  assert.throws(() =>
    buildRobinhoodActivation({
      reportId: "report",
      preview: preview([row(), sell], [{ row: 3, message: "bad width" }]),
      review: review(),
    }),
  );
});

test("strict parser rejects unknown fields, invalid confirmation, and bounded-array overflow", () => {
  assert.throws(() => parseRobinhoodActivationReview({ ...review(), extra: true }));
  assert.throws(() =>
    parseRobinhoodActivationReview({ ...review(), confirmAcquisitionBasis: false }),
  );
  assert.throws(() =>
    parseRobinhoodActivationReview({ ...review(), ignoredRows: Array(10_001).fill(2) }),
  );
  assert.throws(() =>
    parseRobinhoodActivationReview({
      ...review(),
      sales: [
        {
          row: 4,
          allocations: [
            {
              purchaseRow: 2,
              quantity: { atoms: "1", scale: "0" },
              allocatedCostBasis: { currency: "USD", minor: "1" },
            },
          ],
        },
      ],
    }),
  );
  assert.throws(() => parseRobinhoodActivationReview({ ...review(), ignoredRows: [2_000_002] }));
});

test("accepts a late physical CSV row after quoted multiline descriptions", () => {
  const headers = [
    "Activity Date",
    "Process Date",
    "Settle Date",
    "Instrument",
    "Description",
    "Trans Code",
    "Quantity",
    "Price",
    "Amount",
  ];
  const buy = (description: string) => [
    "1/2/2025",
    "",
    "",
    "ABC",
    description,
    "Buy",
    "1",
    "$10",
    "($10.00)",
  ];
  const lines = [headers.join(",")];
  for (let index = 0; index < 4; index++) {
    const cells = buy(`synthetic${"\n".repeat(3000)}`);
    cells[4] = `"${cells[4]}"`;
    lines.push(cells.join(","));
  }
  lines.push(["1/3/2025", "", "", "ABC", "New event", "XFER", "", "", ""].join(","));
  const parsed = parseRobinhoodActivityCsv(lines.join("\n"));
  const unknown = parsed.rows.find((item) => item.kind === "needs-review");
  assert.ok(unknown);
  assert.ok(unknown.row > 10_001);
  const activated = buildRobinhoodActivation({
    reportId: "report",
    preview: parsed,
    review: review({ ignoredRows: [unknown.row] }),
  });
  assert.equal(activated.lots.length, 4);
});

test("activity keys ignore header and decimal formatting while preserving semantic fields", () => {
  const first = row({
    quantity: { atoms: "1200", scale: 3 },
    price: { atoms: "10000", scale: 3 },
    cells: ["old columns"],
  });
  const normalized = row({
    quantity: { atoms: "12", scale: 1 },
    price: { atoms: "10", scale: 0 },
    cells: ["reordered columns"],
  });
  assert.equal(robinhoodActivityKey(first), robinhoodActivityKey(normalized));
  assert.notEqual(
    robinhoodActivityKey(first),
    robinhoodActivityKey({ ...normalized, description: "Different security" }),
  );
  const standard = parseRobinhoodActivityCsv(
    "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount\n1/2/2025,,,ABC,ABC Inc,Buy,3,$10,($10.00)",
  );
  const reordered = parseRobinhoodActivityCsv(
    "Description,Amount,Trans Code,Instrument,Price,Quantity,Settle Date,Activity Date,Process Date\nABC Inc,($10.00),Buy,ABC,$10.000,3.000,,1/2/2025,",
  );
  assert.equal(robinhoodActivityKey(standard.rows[0]!), robinhoodActivityKey(reordered.rows[0]!));
});

test("supports duplicate-only reconciliation and explicit distinct occurrences", () => {
  const priorBuy = row();
  const context = {
    events: [{ reportId: "prior", row: 2, activity: priorBuy, assetId: "asset.abc" }],
    lots: [
      {
        id: "prior:row:2",
        assetId: "asset.abc",
        acquiredOn: priorBuy.activityOn,
        quantity: priorBuy.quantity!,
        costBasis: { currency: "USD", minor: "1001" },
      },
    ],
    allocations: [],
  };
  const incoming = row({
    quantity: { atoms: "3000", scale: 3 },
    price: { atoms: "33366670", scale: 7 },
    cells: ["different CSV layout"],
  });
  const duplicate = buildRobinhoodActivation({
    reportId: "new-report",
    preview: preview([incoming]),
    context,
    review: review({
      reportId: "new-report",
      matchedRows: [{ row: 2, reportId: "prior", sourceRow: 2 }],
    }),
  });
  assert.deepEqual(duplicate, { lots: [], allocations: [] });
  const distinct = buildRobinhoodActivation({
    reportId: "new-report",
    preview: preview([incoming]),
    context,
    review: review({ reportId: "new-report", distinctRows: [2] }),
  });
  assert.deepEqual(
    distinct.lots.map((lot) => lot.id),
    ["new-report:row:2"],
  );
  assert.throws(() =>
    buildRobinhoodActivation({
      reportId: "new-report",
      preview: preview([incoming]),
      context,
      review: review({ reportId: "new-report" }),
    }),
  );
  assert.throws(() =>
    parseRobinhoodActivationReview({
      ...review({ reportId: "new-report" }),
      matchedRows: [
        { row: 2, reportId: "prior", sourceRow: 2 },
        { row: 3, reportId: "prior", sourceRow: 2 },
      ],
    }),
  );
});

test("allows new sales against matched prior buys and validates aggregate remaining lots", () => {
  const priorBuy = row();
  const context = {
    events: [{ reportId: "prior", row: 2, activity: priorBuy, assetId: "asset.abc" }],
    lots: [
      {
        id: "prior:row:2",
        assetId: "asset.abc",
        acquiredOn: priorBuy.activityOn,
        quantity: priorBuy.quantity!,
        costBasis: { currency: "USD", minor: "1001" },
      },
    ],
    allocations: [
      {
        id: "prior:sale:8:lot:prior:row:2",
        lotId: "prior:row:2",
        soldOn: "2025-01-10",
        quantity: { atoms: "2", scale: 0 },
        allocatedCostBasis: { currency: "USD", minor: "667" },
      },
    ],
  };
  const matchedBuy = row({
    quantity: { atoms: "3000", scale: 3 },
    price: { atoms: "33366670", scale: 7 },
  });
  const sell = row({
    row: 4,
    kind: "sell",
    code: "Sell",
    activityOn: "2025-02-01",
    quantity: { atoms: "1", scale: 0 },
    amount: { currency: "USD", minor: "500" },
  });
  const input = {
    reportId: "new-report",
    preview: preview([matchedBuy, sell]),
    context,
    review: review({
      reportId: "new-report",
      matchedRows: [{ row: 2, reportId: "prior", sourceRow: 2 }],
      sales: [
        {
          row: 4,
          allocations: [
            {
              existingLotId: "prior:row:2",
              quantity: { atoms: "1", scale: 0 },
              allocatedCostBasis: { currency: "USD", minor: "334" },
            },
          ],
        },
      ],
    }),
  };
  assert.equal(buildRobinhoodActivation(input).allocations[0]?.lotId, "prior:row:2");
  assert.throws(() =>
    buildRobinhoodActivation({
      ...input,
      review: review({
        reportId: "new-report",
        matchedRows: [{ row: 2, reportId: "prior", sourceRow: 2 }],
        sales: [
          {
            row: 4,
            allocations: [
              {
                existingLotId: "prior:row:2",
                quantity: { atoms: "2", scale: 0 },
                allocatedCostBasis: { currency: "USD", minor: "334" },
              },
            ],
          },
        ],
      }),
    }),
  );
});
