import {
  projectFixedRateMortgage,
  type FixedRateMortgageInput,
  type MortgageExtraPrincipalEvent,
} from "./mortgage-projection.ts";
import { moneyFromDto, moneyToDto, type MoneyDto } from "./money.ts";

/** Both paths use identical statement inputs; only future extra principal differs. */
export function compareFixedRateMortgagePlans(
  baselineInput: Omit<FixedRateMortgageInput, "extraMonthlyPrincipal" | "extraPrincipalEvents">,
  extraMonthlyPrincipal: MoneyDto,
) {
  const baseline = projectFixedRateMortgage({
    ...baselineInput,
    extraMonthlyPrincipal: { currency: baselineInput.principal.currency, minor: "0" },
    extraPrincipalEvents: [],
  });
  const accelerated = projectFixedRateMortgage({
    ...baselineInput,
    extraMonthlyPrincipal,
    extraPrincipalEvents: [],
  });
  const complete = baseline.status === "paid-off" && accelerated.status === "paid-off";
  return {
    baseline,
    accelerated,
    comparison: complete
      ? {
          paymentsSaved: baseline.rows.length - accelerated.rows.length,
          interestSaved: moneyToDto({
            currency: baselineInput.principal.currency,
            minor:
              moneyFromDto(baseline.totalInterest).minor -
              moneyFromDto(accelerated.totalInterest).minor,
          }),
        }
      : null,
    // Escrow deposits stop in the modeled schedule, but property taxes and
    // insurance continue. Do not report their difference as money saved.
    ongoingPropertyCostsExcludedFromSavings: true as const,
  };
}

/** Compares the contractual baseline with saved dated principal contributions. */
export function compareFixedRateMortgagePlansWithEvents(
  baselineInput: Omit<FixedRateMortgageInput, "extraMonthlyPrincipal" | "extraPrincipalEvents">,
  extraPrincipalEvents: readonly MortgageExtraPrincipalEvent[],
) {
  const baseline = projectFixedRateMortgage({
    ...baselineInput,
    extraMonthlyPrincipal: { currency: baselineInput.principal.currency, minor: "0" },
    extraPrincipalEvents: [],
  });
  const accelerated = projectFixedRateMortgage({
    ...baselineInput,
    extraMonthlyPrincipal: { currency: baselineInput.principal.currency, minor: "0" },
    extraPrincipalEvents,
  });
  const complete = baseline.status === "paid-off" && accelerated.status === "paid-off";
  return {
    baseline,
    accelerated,
    comparison: complete
      ? {
          paymentsSaved: baseline.rows.length - accelerated.rows.length,
          interestSaved: moneyToDto({
            currency: baselineInput.principal.currency,
            minor:
              moneyFromDto(baseline.totalInterest).minor -
              moneyFromDto(accelerated.totalInterest).minor,
          }),
        }
      : null,
    ongoingPropertyCostsExcludedFromSavings: true as const,
  };
}
