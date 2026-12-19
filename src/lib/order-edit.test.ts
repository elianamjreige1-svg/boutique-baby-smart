import { describe, expect, it } from "vitest";
import { editOrderSchema, orderItemTotal } from "./order-edit";
import { totalBalance, totalIncome } from "./accounting";
const id = "00000000-0000-4000-8000-000000000001";
const input = { id, revision: 0, order: { customer_name: "Test Customer", phone: "12345678", address: "Test street", city: "Beirut", notes: "", status: "confirmed", delivery_type: "normal", total: 17.5 }, items: [{ product_id: id, size: "All ages", quantity: 1 }] };
describe("admin order edits", () => {
  it("allows an overall custom total different from the item total", () => {
    expect(editOrderSchema.parse(input).order.total).toBe(17.5);
    expect(orderItemTotal([{ price: 25, quantity: 2 }])).toBe(50);
  });
  it("recalculates item totals when products are added, removed or quantities change", () => {
    expect(orderItemTotal([{ price: 18, quantity: 2 }, { price: 5.5, quantity: 1 }])).toBe(41.5);
    expect(orderItemTotal([{ price: 18, quantity: 1 }])).toBe(18);
  });
  it("rejects no products, negative totals and invalid quantities", () => {
    expect(editOrderSchema.safeParse({ ...input, items: [] }).success).toBe(false);
    expect(editOrderSchema.safeParse({ ...input, order: { ...input.order, total: -1 } }).success).toBe(false);
    expect(editOrderSchema.safeParse({ ...input, items: [{ ...input.items[0], quantity: 0 }] }).success).toBe(false);
    expect(editOrderSchema.safeParse({ ...input, items: [{ ...input.items[0], quantity: 1.5 }] }).success).toBe(false);
  });
  it("uses the edited confirmed total in income and balance, excluding pending", () => {
    const income = totalIncome([{ status: "confirmed", total: 17.5 }, { status: "pending", total: 50 }]);
    expect(income).toBe(17.5);
    expect(totalBalance(income, 5, 10)).toBe(22.5);
    expect(totalIncome([{ status: "shipped", total: 17.5 }])).toBe(17.5);
    expect(totalIncome([{ status: "picked-up", total: 17.5 }])).toBe(17.5);
  });
});
