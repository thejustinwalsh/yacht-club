/** Authored education, independent of household records or model execution. */
function createSetupHelp(editing: boolean) {
  return {
    description:
      "Ask about take-home pay, balances, or commitments. This is setup guidance; Patch does not change your entries.",
    suggestions: [
      { label: "Where do I start?", prompt: "Where do I start?" },
      { label: "What should I reserve?", prompt: "What should I reserve?" },
    ],
    answer(input: string): string {
      if (/pay|gross|net|salary/.test(input))
        return "Take-home pay is the amount that reaches your account after payroll deductions. Enter that amount in the pay step. An expected payday sets the planning horizon; only a confirmed deposit starts a paycheck review.";
      if (/reserv|commit|bill|debt/.test(input))
        return "Start with unpaid bills and minimum debt payments due before your next payday. Add each amount and its next unpaid due date. Leave anything uncertain visibly unfinished rather than treating it as zero. You can adjust the plan as you learn more.";
      if (/balanc|money|spend|fund/.test(input))
        return "Use the money available today, with the date you checked it. Account for pending purchases so they do not look spendable twice. An opening balance is a starting point, not new income. Your first plan reserves the commitments you entered before showing a remainder.";
      if (/sav|invest/.test(input))
        return "Savings reservations keep money assigned to a goal. A month-end review will help allocate excess savings after obligations and reserves are protected.";
      if (/start|hello|hi\b/.test(input))
        return editing
          ? "Choose the section you want to change. Section buttons and Continue keep edits in this preview. Save draft keeps them for later without changing the plan. Review Changes preview, then Apply changes to plan when ready."
          : "Choose your currency and time zone, then add your next expected pay, money available today, and unpaid commitments. Continue saves each step. Review your entries before completing setup.";
      return "I can explain setup topics: take-home pay, available balances, commitments, or savings. These are authored help answers, not an analysis of your accounts. Which part would you like to explore?";
    },
  };
}

export const setupHelp = createSetupHelp(false);
export const planBasicsHelp = createSetupHelp(true);
