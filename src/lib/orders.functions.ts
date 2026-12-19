import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const schema = z.object({
  customer_name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(8).max(30),
  address: z.string().trim().min(5).max(300),
  city: z.string().trim().min(2).max(100),
  notes: z.string().trim().max(500).default(""),
  delivery_type: z.enum(["normal", "fast"]).default("normal"),
  expected_delivery_fee: z.number().finite().nonnegative().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        size: z.string().max(30).nullable(),
        quantity: z.number().int().min(1).max(50),
      }),
    )
    .min(1)
    .max(50),
});

// Public: guests place cash-on-delivery orders. Prices are re-read from the database.
export const placeOrder = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => schema.parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { items, ...order } = data;
    const result = await supabaseAdmin.rpc("place_stock_order", { _order: order, _items: items });
    if (result.error) throw new Error(result.error.message);
    return z.object({ id: z.string().uuid(), total: z.number(), deliveryFee: z.number(), totalToPay: z.number() }).parse(result.data);
  });
