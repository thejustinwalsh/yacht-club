/** Exact server-projected spending evidence; all minor amounts are integer strings. */
export interface SpendingSnapshot {
  role: "owner" | "editor" | "read-only";
  asOf: string;
  timeZone: string;
  period: {
    id: string;
    label: string;
    start: string;
    end: string;
    currency: string;
    kind: "pay-period" | "month";
  };
  summary: { purchaseMinor: string; refundMinor: string; netMinor: string };
  accounts: readonly {
    id: string;
    name: string;
    kind: string;
    currency: string;
    periodPurchaseMinor: string;
    periodRefundMinor: string;
  }[];
  categories: readonly {
    id: string;
    name: string;
    budgetMinor: string | null;
    attributedPurchaseMinor: string;
    attributedRefundMinor: string;
    remainingMinor: string | null;
  }[];
  categoryOptions: readonly { id: string; name: string }[];
  unassignedCount: number;
  dailyActivity: readonly {
    date: string;
    spending: { currency: string; minor: string };
    refunds: { currency: string; minor: string };
    netSpending: { currency: string; minor: string };
  }[];
  recentCharges: readonly {
    id: string;
    sourceRevision: number;
    assignmentRevision: number | null;
    postedAt: string;
    description: string;
    merchantAvailable: boolean;
    accountId: string;
    accountName: string;
    currency: string;
    amountMinor: string;
    kind: "purchase" | "refund";
    categoryId: string | null;
    categoryName: string | null;
    sourceStatus: "posted";
  }[];
  classification: { enabled: boolean; pending: number; review: number; failed: number };
}
export interface SpendingAssignmentRequest {
  action: "assign";
  sourceId: string;
  sourceRevision: number;
  expectedRevision: number | null;
  categoryId: string | null;
  learnMerchantRule: boolean;
  requestId: string;
}
export type SpendingSettingsRequest = { action: "automation"; enabled: boolean; requestId: string };
