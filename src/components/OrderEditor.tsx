import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { editOrder } from "@/lib/order-edit.functions";
import { editOrderSchema, orderItemTotal } from "@/lib/order-edit";
import { accountingQueryKey } from "@/lib/accounting.functions";
import { sellingPrice } from "@/lib/product-price";
import { money } from "@/lib/cart";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

export type EditableOrder = Tables<"orders"> & { order_items: Tables<"order_items">[] };
type DraftLine = { key: string; id?: string; product_id: string | null; product_name: string; size: string | null; price: number; quantity: string };
const statusName = (s: string) => s === "picked-up" ? "Picked Up" : s.charAt(0).toUpperCase() + s.slice(1);

export function OrderEditor({ order, onClose }: { order: EditableOrder; onClose: () => void }) {
  const qc = useQueryClient();
  const save = useServerFn(editOrder);
  const [details, setDetails] = useState({ customer_name: order.customer_name, phone: order.phone, address: order.address, city: order.city, notes: order.notes, status: order.status, delivery_type: order.delivery_type });
  const [lines, setLines] = useState<DraftLine[]>(order.order_items.map((i) => ({ key: i.id, id: i.id, product_id: i.product_id, product_name: i.product_name, size: i.size, price: Number(i.price), quantity: String(i.quantity) })));
  const [total, setTotal] = useState(String(order.total));
  const [customTotal, setCustomTotal] = useState(Number(order.total) !== orderItemTotal(order.order_items));
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const productFields = "id, name, sizes, size_stock, stock, active, price, sale_price" as const;
  const existingIds = [...new Set(order.order_items.flatMap((i) => i.product_id ? [i.product_id] : []))];
  const existing = useQuery({ queryKey: ["order-edit-existing-products", order.id], queryFn: async () => {
    if (!existingIds.length) return [];
    const result = await supabase.from("products").select(productFields).in("id", existingIds);
    if (result.error) throw result.error;
    return result.data;
  }});
  const products = useQuery({ queryKey: ["order-edit-products", search], queryFn: async () => {
    const result = await supabase.from("products").select(productFields).eq("active", true).ilike("name", `%${search.replace(/[%_]/g, "")}%`).order("name").order("id").limit(50);
    if (result.error) throw result.error;
    return result.data;
  }});
  const catalogue = [...(existing.data ?? []), ...(products.data ?? [])];
  const calculated = orderItemTotal(lines.map((i) => ({ price: i.price, quantity: Number(i.quantity) || 0 })));
  const updateLines = (next: DraftLine[]) => {
    setLines(next);
    if (!customTotal) setTotal(String(orderItemTotal(next.map((i) => ({ price: i.price, quantity: Number(i.quantity) || 0 })))));
  };
  const mutation = useMutation({ mutationFn: save, onSuccess: async () => {
    await Promise.all([...["admin-orders", "admin-products", "products", "product", "cart-prices", "order-edit-products", "order-edit-existing-products"].map((key) => qc.invalidateQueries({ queryKey: [key] })), qc.invalidateQueries({ queryKey: accountingQueryKey })]);
    toast.success("Order changes saved");
    onClose();
  }, onError: (error) => setErrors([error instanceof Error ? error.message : "Could not save the order"]) });
  const add = () => {
    const p = products.data?.find((p) => p.id === selected);
    if (!p) return;
    const size = p.sizes.length === 1 ? p.sizes[0] ?? null : p.sizes.includes("All ages") ? "All ages" : null;
    updateLines([...lines, { key: crypto.randomUUID(), product_id: p.id, product_name: p.name, size, price: sellingPrice(p), quantity: "1" }]);
    setSelected("");
  };
  return <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending) onClose(); }}>
    <DialogContent className="flex max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-lg min-w-0 flex-col overflow-hidden" onInteractOutside={(e) => e.preventDefault()}>
      <DialogHeader className="shrink-0 pr-10 text-left"><DialogTitle>Edit order <span className="font-sans text-base font-semibold leading-normal tracking-normal">#{order.id.slice(0, 8)}</span></DialogTitle><DialogDescription>Save customer details, products and total together. Stock and accounting update automatically.</DialogDescription></DialogHeader>
      <form className="min-h-0 min-w-0 space-y-5 overflow-y-auto" noValidate onSubmit={(e) => {
        e.preventDefault();
        const parsed = editOrderSchema.safeParse({ id: order.id, revision: order.revision, order: { ...details, total: total.trim() ? Number(total) : NaN }, items: lines.map(({ id, product_id, size, quantity }) => ({ ...(id ? { id } : {}), product_id, size, quantity: Number(quantity) })) });
        if (!parsed.success) { setErrors(parsed.error.issues.map((issue) => `${issue.path.join(" → ")}: ${issue.message}`)); return; }
        setErrors([]); mutation.mutate({ data: parsed.data });
      }}>
        <fieldset disabled={mutation.isPending} className="min-w-0 space-y-5">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 [&>div]:min-w-0">
            {([['customer_name','Customer name'], ['phone','Phone'], ['address','Address'], ['city','City']] as const).map(([field, label]) => <div key={field} className="space-y-1"><Label htmlFor={`edit-order-${field}`}>{label}</Label><Input id={`edit-order-${field}`} value={details[field]} onChange={(e) => setDetails({ ...details, [field]: e.target.value })} /></div>)}
          </div>
          <div className="space-y-1"><Label htmlFor="edit-order-notes">Notes</Label><Textarea id="edit-order-notes" value={details.notes} onChange={(e) => setDetails({ ...details, notes: e.target.value })} /></div>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 [&>div]:min-w-0">
            <div className="space-y-1"><Label htmlFor="edit-order-status">Order status</Label><select id="edit-order-status" className="h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-3 text-sm" value={details.status} onChange={(e) => setDetails({ ...details, status: e.target.value })}>{["pending", "confirmed", "shipped", "picked-up"].map((s) => <option key={s} value={s}>{statusName(s)}</option>)}</select></div>
            <div className="space-y-1"><Label htmlFor="edit-order-delivery">Delivery option</Label><select id="edit-order-delivery" className="h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-3 text-sm" value={details.delivery_type} onChange={(e) => setDetails({ ...details, delivery_type: e.target.value })}><option value="normal">Normal delivery</option><option value="fast">Fast delivery</option></select></div>
          </div>
          <section className="min-w-0 space-y-3"><h3 className="font-semibold">Order products</h3>
            {lines.map((line) => {
              const p = catalogue.find((p) => p.id === line.product_id);
              const sizes = [...new Set([...(p?.sizes ?? []), ...(line.size ? [line.size] : [])])];
              return <div key={line.key} data-testid="edit-order-line" className="min-w-0 space-y-2 rounded-xl border border-border p-3">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><p className="min-w-0 break-words font-medium">{line.product_name}</p><Button type="button" variant="ghost" size="sm" aria-label={`Remove ${line.product_name}`} onClick={() => updateLines(lines.filter((i) => i.key !== line.key))}>Remove</Button></div>
                <div className="grid min-w-0 gap-3 sm:grid-cols-3 [&>div]:min-w-0"><div className="space-y-1"><Label htmlFor={`order-age-${line.key}`}>Age range</Label><select id={`order-age-${line.key}`} disabled={!p || !sizes.length} className="h-10 w-full min-w-0 max-w-full rounded-md border border-input bg-background px-2 text-sm" value={line.size ?? ""} onChange={(e) => updateLines(lines.map((i) => i.key === line.key ? { ...i, size: e.target.value || null } : i))}><option value="">{sizes.length ? "Select age range" : "No age range"}</option>{sizes.map((s) => <option key={s} value={s}>{s}</option>)}</select></div><div className="space-y-1"><Label htmlFor={`order-qty-${line.key}`}>Quantity</Label><Input id={`order-qty-${line.key}`} type="number" min="1" max="50" step="1" value={line.quantity} onChange={(e) => updateLines(lines.map((i) => i.key === line.key ? { ...i, quantity: e.target.value } : i))} /></div><p className="self-end pb-2 text-sm">{money(line.price)} each · {money(line.price * (Number(line.quantity) || 0))}</p></div>
                {!p && existing.isSuccess && <p className="text-xs text-muted-foreground">This product is unavailable. You can reduce or remove this item.</p>}
              </div>;
            })}
            <div className="min-w-0 space-y-2 rounded-xl bg-muted p-3"><Label htmlFor="order-product-search">Search products to add</Label><Input id="order-product-search" value={search} onChange={(e) => { setSearch(e.target.value); setSelected(""); }} placeholder="Product name" /><div className="flex gap-2"><select aria-label="Product to add" className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm" value={selected} onChange={(e) => setSelected(e.target.value)}><option value="">Select a product</option>{products.data?.map((p) => <option key={p.id} value={p.id}>{p.name} — {money(sellingPrice(p))}</option>)}</select><Button type="button" variant="outline" disabled={!selected || lines.length >= 50} onClick={add}>Add product</Button></div><p className="text-xs text-muted-foreground">Showing up to 50 matches. Search by name for more products. Existing items keep their recorded prices; added items use current prices.</p>{(products.error || existing.error) && <p role="alert" className="text-sm text-destructive">Could not load products. Close and reopen the editor.</p>}</div>
          </section>
          <div className="space-y-2 border-t border-border pt-4"><p className="text-sm">Calculated product total: <strong>{money(calculated)}</strong></p><Label htmlFor="edit-order-total">Total order value ($)</Label><Input id="edit-order-total" type="number" min="0" step="0.01" value={total} onChange={(e) => { setTotal(e.target.value); setCustomTotal(true); }} /><Button type="button" variant="outline" size="sm" onClick={() => { setCustomTotal(false); setTotal(String(calculated)); }}>Use calculated total</Button><p className="text-xs text-muted-foreground">{customTotal ? "Your custom total is kept when products change." : "The total follows product changes until you enter a custom amount."} Delivery is separate and free at $100 or more. Income and balance use this saved total for confirmed, shipped and picked-up orders.</p></div>
          {errors.length > 0 && <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-destructive">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end"><Button type="button" variant="outline" onClick={onClose}>Discard changes</Button><Button type="submit">{mutation.isPending ? "Saving…" : "Save order changes"}</Button></div>
        </fieldset>
      </form>
    </DialogContent>
  </Dialog>;
}
