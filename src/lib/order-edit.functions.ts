import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { editOrderSchema } from "./order-edit";

export const editOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => editOrderSchema.parse(input))
  .handler(async ({ context, data }) => {
    const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (role.error || !role.data) throw new Error("Admin access required");
    const result = await context.supabase.rpc("edit_admin_order", {
      _order_id: data.id, _revision: data.revision, _order: data.order, _items: data.items,
    });
    if (result.error) throw new Error(result.error.message);
    return { success: true };
  });

export const removeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), revision: z.number().int().nonnegative(), restoreStock: z.boolean() }).parse(input))
  .handler(async ({ context, data }) => {
    const role = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (role.error || !role.data) throw new Error("Admin access required");
    const result = await context.supabase.rpc("remove_admin_order", { _order_id: data.id, _revision: data.revision, _restore_stock: data.restoreStock });
    if (result.error) throw new Error(result.error.message);
    return { success: true };
  });
