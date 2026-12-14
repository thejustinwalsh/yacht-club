import { trait } from "koota";

/** Koota presentation state. Financial strings and truth stay outside this trait. */
export const MarketSeriesPresentation = trait({
  selectedId: null as string | null,
  arrivalStart: 0,
  arrivalUntil: 0,
  confirmedVersion: 0,
  revealing: false,
  phase: "settled" as "settled" | "arriving",
});

