/** Authored education; no account facts are sent to a model. */
export const ledgerHelp={
 description:'Ask about recorded activity, pending entries, or matching movements. These are general explanations, not an analysis of your accounts.',
 suggestions:[{label:'Why match transfers?',prompt:'Why match transfers?'},{label:'What does pending mean?',prompt:'What does pending mean?'}],
 answer(input:string){
  if(/match|transfer|card/.test(input))return 'A transfer moves your existing money between accounts. Recording both sides lets you follow it without counting new income or spending. A card payment is also a movement between accounts; the purchase is counted separately. Match only the same amount and currency on two different accounts.';
  if(/pending/.test(input))return 'Pending means the entry has not posted yet. Its amount or date may still change, so it stays separate from posted activity. A later posted record should be linked to the pending observation, not counted twice.';
  if(/opening|balance/.test(input))return 'An opening balance records where an account started on a particular date. It is not new income. A complete balance also needs subsequent entries and reconciliation, so this activity list does not claim to be your current bank balance.';
  return 'I can explain opening balances, pending entries, and matching transfers or card payments. These answers are authored guidance. They do not change your records.';
 }
};
