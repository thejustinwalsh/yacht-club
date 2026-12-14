/**
 * Exact monetary values used by Yacht Club's domain layer. `minor` is always
 * an integer number of the currency's minor units (for example, cents for USD).
 * It deliberately uses bigint so financial arithmetic never passes through a
 * floating-point value.
 */
export interface Money {
  readonly currency: string;
  readonly minor: bigint;
}

/** A JSON-safe money representation. `minor` is a base-10 integer string. */
export interface MoneyDto {
  readonly currency: string;
  readonly minor: string;
}

export class CurrencyMismatchError extends Error {
  constructor(expected: string, actual: string) {
    super(`Expected currency ${expected}, received ${actual}.`);
    this.name = "CurrencyMismatchError";
  }
}

export class InvalidMoneyDtoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidMoneyDtoError";
  }
}

/** Creates an exact amount after checking that a currency has been supplied. */
export function createMoney(currency: string, minor: bigint): Money {
  if (currency.trim().length === 0) {
    throw new InvalidMoneyDtoError("A currency code is required.");
  }

  return { currency, minor };
}

/** Adds two amounts only when they represent the same currency. */
export function addMoney(left: Money, right: Money): Money {
  assertSameCurrency(left, right);
  return createMoney(left.currency, left.minor + right.minor);
}

/** Subtracts two amounts only when they represent the same currency. */
export function subtractMoney(left: Money, right: Money): Money {
  assertSameCurrency(left, right);
  return createMoney(left.currency, left.minor - right.minor);
}

/** Adds a collection of amounts using the supplied currency as its zero value. */
export function sumMoney(currency: string, amounts: readonly Money[]): Money {
  return amounts.reduce(
    (total, amount) => addMoney(total, amount),
    createMoney(currency, 0n),
  );
}

/** Converts a bigint amount to the JSON-safe contract used outside the domain. */
export function moneyToDto(money: Money): MoneyDto {
  return { currency: money.currency, minor: money.minor.toString() };
}

/** Restores a money value from its JSON-safe contract without accepting decimals. */
export function moneyFromDto(dto: MoneyDto): Money {
  if (!isCanonicalInteger(dto.minor)) {
    throw new InvalidMoneyDtoError(
      "Money minor units must be a canonical base-10 integer string.",
    );
  }

  return createMoney(dto.currency, BigInt(dto.minor));
}

/** Throws when two amounts cannot safely participate in the same calculation. */
export function assertSameCurrency(expected: Money, actual: Money): void {
  if (expected.currency !== actual.currency) {
    throw new CurrencyMismatchError(expected.currency, actual.currency);
  }
}

function isCanonicalInteger(value: string): boolean {
  return /^(?:0|[1-9]\d*|-[1-9]\d*)$/.test(value);
}
