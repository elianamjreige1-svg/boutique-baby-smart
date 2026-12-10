import { describe, expect, it } from "vitest";
import { salePriceError, sellingPrice } from "./product-price";

describe("sale pricing", () => {
  it("charges the sale price instead of the regular selling price", () => {
    expect(sellingPrice({ price: 25, sale_price: 18 })).toBe(18);
  });
  it("charges the regular price when no sale is set or the sale is removed", () => {
    expect(sellingPrice({ price: 25, sale_price: null })).toBe(25);
  });
  it("allows clearing the optional sale price", () => {
    expect(salePriceError("", "25")).toBeNull();
  });
  it("rejects negative, invalid, equal, or higher sale prices", () => {
    for (const value of ["-1", "abc", "Infinity", "25", "26"]) {
      expect(salePriceError(value, "25")).not.toBeNull();
    }
    expect(salePriceError("18", "25")).toBeNull();
    expect(sellingPrice({ price: 25, sale_price: 26 })).toBe(25);
  });
  it("allows a zero sale price", () => {
    expect(sellingPrice({ price: 25, sale_price: 0 })).toBe(0);
    expect(salePriceError("0", "25")).toBeNull();
  });
});