import assert from "node:assert/strict";
import test from "node:test";
import { compareFixedRateMortgagePlans } from "../src/mortgage-comparison.ts";

const money = (minor: string) => ({currency:"USD",minor});
const input = {
  principal: money("1000000"), annualInterestRatePercent:"6.125",
  monthlyPrincipalAndInterest: money("10000"), monthlyEscrow: money("20000"),
  firstPaymentOn:"2028-01-31", maxPayments:360,
};

test("extra principal compares completed schedules without treating escrow as savings", () => {
  const result = compareFixedRateMortgagePlans(input,money("5000"));
  assert.ok(result.comparison);
  assert.ok(result.comparison.paymentsSaved > 0);
  assert.ok(BigInt(result.comparison.interestSaved.minor) > 0n);
  const noEscrow = compareFixedRateMortgagePlans({...input,monthlyEscrow:money("0")},money("5000"));
  assert.deepEqual(result.comparison,noEscrow.comparison);
  assert.equal(result.ongoingPropertyCostsExcludedFromSavings,true);
  assert.equal(result.accelerated.payoffOn,noEscrow.accelerated.payoffOn);
});

test("incomplete horizons do not yield misleading lifetime savings and zero extra changes nothing", () => {
  assert.equal(compareFixedRateMortgagePlans({...input,maxPayments:2},money("5000")).comparison,null);
  assert.deepEqual(compareFixedRateMortgagePlans(input,money("0")).comparison,{paymentsSaved:0,interestSaved:money("0")});
});
