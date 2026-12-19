import { z } from "zod";
import { sumAmounts } from "./accounting";

const currency = z.number().finite().min(0).max(9999999999.99)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.0001, "Use at most two decimal places");
export const editOrderSchema = z.object({
  id: z.string().uuid(),
  revision: z.number().int().nonnegative(),
  order: z.object({
    customer_name: z.string().trim().min(2).max(100),
    phone: z.string().trim().min(8).max(30),
    address: z.string().trim().min(5).max(300),
    city: z.string().trim().min(2).max(100),
    notes: z.string().trim().max(500),
    status: z.enum(["pending", "confirmed", "shipped", "picked-up"]),
    delivery_type: z.enum(["normal", "fast"]),
    total: currency,
  }),
  items: z.array(z.object({
    id: z.string().uuid().optional(),
    product_id: z.string().uuid().nullable(),
    size: z.string().max(100).nullable(),
    quantity: z.number().int().min(1).max(50),
  }).refine((line) => !!line.id || !!line.product_id, "Select a product")).min(1, "Keep at least one product in the order").max(50),
});

export function orderItemTotal(items: { price: number; quantity: number }[]) {
  return sumAmounts(items.map((item) => item.price * item.quantity));
}
