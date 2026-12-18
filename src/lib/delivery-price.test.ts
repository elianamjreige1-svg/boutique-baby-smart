import { describe, expect, it } from "vitest";
import { deliveryFee } from "./delivery-price";
import { incomeAmount, totalBalance } from "./accounting";

describe("delivery choices", () => {
  const fees = { normal: 4, fast: 6.6 };
  it("charges the normal fee below $100", () => {
    expect(deliveryFee(99.99, "normal", fees)).toBe(4);
  });
  it("keeps normal delivery free at $100", () => {
    expect(deliveryFee(100, "normal", fees)).toBe(0);
  });
  it("charges the initial fast fee", () => {
    expect(deliveryFee(25, "fast", fees)).toBe(6.6);
  });
  it("makes fast delivery free at $100", () => {
    expect(deliveryFee(100, "fast", fees)).toBe(0);
    expect(deliveryFee(125, "fast", fees)).toBe(0);
  });
  it("still charges fast delivery below $100", () => {
    expect(deliveryFee(99.99, "fast", fees)).toBe(6.6);
  });
  it("uses the edited fast delivery fee", () => {
    expect(deliveryFee(25, "fast", { normal: 4, fast: 7.5 })).toBe(7.5);
  });
  it("keeps delivery outside income and balance", () => {
    const order = { status: "confirmed", total: 25, delivery_fee: 6.6 };
    expect(incomeAmount(order)).toBe(25);
    expect(totalBalance(incomeAmount(order), 5, 0)).toBe(20);
  });
});