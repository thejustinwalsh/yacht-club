import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateOrderQuantityAvailability,
  type OrderQuantityAvailabilityInput,
} from "../src/order-quantity-availability.ts";

const quantity = (atoms: string, scale = 0) => ({ atoms, scale });
const base: OrderQuantityAvailabilityInput = {
  heldQuantity: quantity("10", 0),
  activeReservations: [quantity("125", 2)],
  importedOpenSells: quantity("225", 2),
};

test("subtracts reservations and imported open sells across exact scales", () => {
  const result = calculateOrderQuantityAvailability({
    ...base,
    requestedQuantity: quantity("6", 0),
  });
  assert.deepEqual(result, {
    status: "available",
    heldQuantity: quantity("10"),
    reservedQuantity: quantity("125", 2),
    externallyOpenQuantity: quantity("225", 2),
    availableQuantity: quantity("650", 2),
    requestedQuantity: quantity("6"),
  });
});

test("keeps availability unknown when imported open-order coverage is unknown", () => {
  assert.deepEqual(calculateOrderQuantityAvailability({ ...base, importedOpenSells: null }), {
    status: "unavailable",
    reason: "external-open-orders-unknown",
  });
  assert.throws(
    () =>
      calculateOrderQuantityAvailability({
        ...base,
        importedOpenSells: null,
        requestedQuantity: { atoms: 1, scale: 0 } as never,
      }),
    /requested quantity atoms are invalid/,
  );
});

test("rejects negative and over-reserved quantities", () => {
  assert.throws(
    () => calculateOrderQuantityAvailability({ ...base, heldQuantity: quantity("-1") }),
    /atoms are invalid/,
  );
  assert.throws(
    () =>
      calculateOrderQuantityAvailability({
        ...base,
        activeReservations: [quantity("11")],
      }),
    /reservations exceed/,
  );
  assert.throws(
    () =>
      calculateOrderQuantityAvailability({
        ...base,
        requestedQuantity: quantity("10"),
      }),
    /Requested quantity exceeds/,
  );
});

test("rejects imported oversells and preserves an exact zero balance", () => {
  assert.throws(
    () => calculateOrderQuantityAvailability({ ...base, importedOpenSells: quantity("9", 0) }),
    /Imported open sells exceed/,
  );
  const zero = calculateOrderQuantityAvailability({
    heldQuantity: quantity("1000", 3),
    activeReservations: [quantity("250", 3)],
    importedOpenSells: quantity("750", 3),
  });
  assert.equal(zero.status, "available");
  if (zero.status === "available") assert.deepEqual(zero.availableQuantity, quantity("0", 3));
});

test("keeps very large exact fractional quantities as strings", () => {
  const result = calculateOrderQuantityAvailability({
    heldQuantity: quantity("900719925474099312345678", 6),
    activeReservations: [quantity("1", 6)],
    importedOpenSells: quantity("2", 6),
  });
  assert.equal(
    result.status === "available" ? result.availableQuantity.atoms : "",
    "900719925474099312345675",
  );
});
