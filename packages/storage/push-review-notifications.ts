import { createHash } from "node:crypto";
import type { PendingPaycheckReviewInboxItem } from "./index.ts";
import type { PushDeliveryStore } from "./push-delivery.ts";
import type { PushSubscriptionActor } from "./push-subscriptions.ts";

export type PushReviewRecipient = Readonly<{
  actor: PushSubscriptionActor;
  deviceIds: readonly string[];
}>;
export type PushReviewReconcileInput = Readonly<{
  householdId: string;
  pendingReviews: readonly PendingPaycheckReviewInboxItem[];
  pendingInvestments?: readonly Readonly<{
    ruleId: string;
    ruleRevision: number;
    lotId: string;
    episode: number;
  }>[];
  pendingMonthEnd?: string | null;
  recipients: readonly PushReviewRecipient[];
  nowMs: number;
}>;
export type PushReviewReconcileResult = Readonly<{
  intents: number;
  devices: number;
  skipped: number;
}>;
function id(value: unknown, label: string, max = 256): string {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > max ||
    value.trim() !== value ||
    [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}
export function pushReviewNotificationId(
  householdId: string,
  sourceId: string,
  actor: PushSubscriptionActor,
  deviceId: string,
): string {
  return `paycheck-review:${createHash("sha256").update(householdId).update("\0").update(sourceId).update("\0").update(actor.issuer).update("\0").update(actor.subject).update("\0").update(deviceId).digest("hex")}`;
}
export function pushMonthEndNotificationId(
  householdId: string,
  month: string,
  actor: PushSubscriptionActor,
  deviceId: string,
): string {
  return `month-end-review:${createHash("sha256")
    .update(id(householdId, "Household id"))
    .update("\0")
    .update(validMonth(month))
    .update("\0")
    .update(id(actor.issuer, "Recipient issuer"))
    .update("\0")
    .update(id(actor.subject, "Recipient subject"))
    .update("\0")
    .update(id(deviceId, "Device id", 128))
    .digest("hex")}`;
}
export function pushInvestmentNotificationId(
  householdId: string,
  ruleId: string,
  ruleRevision: number,
  episode: number,
  actor: PushSubscriptionActor,
  deviceId: string,
): string {
  const positiveSafeInteger = (value: unknown, label: string) => {
    if (!Number.isSafeInteger(value) || (value as number) <= 0)
      throw new TypeError(`${label} is invalid.`);
    return String(value);
  };
  return `investment-review:${createHash("sha256")
    .update(id(householdId, "Household id"))
    .update("\0")
    .update(id(ruleId, "Rule id"))
    .update("\0")
    .update(positiveSafeInteger(ruleRevision, "Rule revision"))
    .update("\0")
    .update(positiveSafeInteger(episode, "Episode"))
    .update("\0")
    .update(id(actor.issuer, "Recipient issuer"))
    .update("\0")
    .update(id(actor.subject, "Recipient subject"))
    .update("\0")
    .update(id(deviceId, "Device id", 128))
    .digest("hex")}`;
}
function validMonth(value: unknown): string {
  const month = id(value, "Month", 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month.startsWith("0000"))
    throw new TypeError("Month is invalid.");
  return month;
}
export class PushReviewNotificationReconciler {
  private readonly delivery: Pick<PushDeliveryStore, "enqueue">;
  constructor(delivery: Pick<PushDeliveryStore, "enqueue">) {
    this.delivery = delivery;
  }
  reconcile(input: PushReviewReconcileInput): PushReviewReconcileResult {
    const householdId = id(input.householdId, "Household id");
    const pendingMonthEnd =
      input.pendingMonthEnd == null ? null : validMonth(input.pendingMonthEnd);
    const pendingInvestments = (input.pendingInvestments ?? []).map((investment) => ({
      ruleId: id(investment.ruleId, "Rule id"),
      ruleRevision: positiveSafeInteger(investment.ruleRevision, "Rule revision"),
      lotId: id(investment.lotId, "Lot id"),
      episode: positiveSafeInteger(investment.episode, "Episode"),
    }));
    if (!Number.isSafeInteger(input.nowMs) || input.nowMs < 0)
      throw new TypeError("Timestamp is invalid.");
    let intents = 0,
      devices = 0,
      skipped = 0;
    for (const review of input.pendingReviews) {
      const sourceId = id(review.sourceId, "Review source id", 256);
      enqueueForRecipients(
        this.delivery,
        input,
        householdId,
        "Paycheck review ready",
        "Review the latest paycheck allocation.",
        (actor, deviceId) => pushReviewNotificationId(householdId, sourceId, actor, deviceId),
        `/paycheck-reviews?source=${encodeURIComponent(sourceId)}`,
        (count) => {
          intents += count.intents;
          devices += count.devices;
          skipped += count.skipped;
        },
      );
    }
    for (const investment of pendingInvestments) {
      const { ruleId, ruleRevision, lotId, episode } = investment;
      enqueueForRecipients(
        this.delivery,
        input,
        householdId,
        "Investment review ready",
        "A saved investment condition is ready to review.",
        (actor, deviceId) =>
          pushInvestmentNotificationId(householdId, ruleId, ruleRevision, episode, actor, deviceId),
        `/investments?lot=${encodeURIComponent(lotId)}&rule=${encodeURIComponent(ruleId)}&signal=${episode}`,
        (count) => {
          intents += count.intents;
          devices += count.devices;
          skipped += count.skipped;
        },
      );
    }
    if (pendingMonthEnd) {
      enqueueForRecipients(
        this.delivery,
        input,
        householdId,
        "Month-end review ready",
        "Review your completed month.",
        (actor, deviceId) =>
          pushMonthEndNotificationId(householdId, pendingMonthEnd, actor, deviceId),
        `/month-end-reviews?month=${encodeURIComponent(pendingMonthEnd)}`,
        (count) => {
          intents += count.intents;
          devices += count.devices;
          skipped += count.skipped;
        },
      );
    }
    return { intents, devices, skipped };
  }
}

function positiveSafeInteger(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || (value as number) <= 0)
    throw new TypeError(`${label} is invalid.`);
  return value as number;
}

function enqueueForRecipients(
  delivery: Pick<PushDeliveryStore, "enqueue">,
  input: PushReviewReconcileInput,
  householdId: string,
  title: string,
  body: string,
  notificationId: (actor: PushSubscriptionActor, deviceId: string) => string,
  path: string,
  count: (value: PushReviewReconcileResult) => void,
): void {
  let intents = 0,
    devices = 0,
    skipped = 0;
  for (const recipient of input.recipients) {
    const issuer = id(recipient.actor.issuer, "Recipient issuer");
    const subject = id(recipient.actor.subject, "Recipient subject");
    const actor = { issuer, subject };
    const deviceIds = [
      ...new Set(recipient.deviceIds.map((device) => id(device, "Device id", 128))),
    ].sort();
    if (!deviceIds.length) {
      skipped++;
      continue;
    }
    for (const deviceId of deviceIds) {
      delivery.enqueue({
        version: 1,
        householdId,
        notificationId: notificationId(actor, deviceId),
        recipient: actor,
        deviceIds: [deviceId],
        title,
        body,
        path,
        nowMs: input.nowMs,
      });
      intents++;
      devices++;
    }
  }
  count({ intents, devices, skipped });
}
