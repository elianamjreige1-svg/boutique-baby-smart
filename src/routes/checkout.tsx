import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { trackPixel } from "@/lib/meta-pixel";
import { toast } from "sonner";
import { Banknote } from "lucide-react";
import { money, useCart } from "@/lib/cart";
import { placeOrder } from "@/lib/orders.functions";
import { cartStockProblems, showFormErrors, showStockAlert } from "@/lib/stock-alert";
import { checkoutFieldErrors } from "@/lib/checkout-validation";
import { useDeliveryFee } from "@/lib/delivery";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/checkout")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Checkout — cuddlekids.lb" },
      { name: "description", content: "Enter your delivery details and pay cash on delivery." },
      { property: "og:title", content: "Checkout — cuddlekids.lb" },
      { property: "og:description", content: "Cash on delivery checkout." },
    ],
  }),
  component: Checkout,
});

function Checkout() {
  const { items, total, clear, pricesReady, refreshPrices } = useCart();
  const place = useServerFn(placeOrder);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
   const { data: rawFee = 0 } = useDeliveryFee();
  const fee = total >= 100 ? 0 : rawFee;
  const grand = total + fee;

  const paymentTracked = useRef(false);
  useEffect(() => {
    if (!items.length || paymentTracked.current) return;
    paymentTracked.current = true;
    trackPixel("AddPaymentInfo", { value: total, currency: "USD" });
  }, [items, total]);
  const [f, setF] = useState({ customer_name: "", phone: "", address: "", city: "", notes: "" });

  if (items.length === 0)
    return <p className="p-12 text-center">Your cart is empty. <Link to="/" className="text-primary underline">Shop now</Link></p>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Field length checks (must match the server's rules).
    const fieldErrors = checkoutFieldErrors(f);
    if (fieldErrors.length > 0) {
      showFormErrors(fieldErrors);
      return;
    }
    setBusy(true);
    try {
      const current = await refreshPrices();
      if (current.total !== total) {
        toast.info("Prices have changed. Please review your updated total before placing your order.");
        return;
      }
      const problems = await cartStockProblems(current.items);
      if (problems.length) {
        showStockAlert(problems);
        return;
      }
      const res = await place({
        data: { ...f, items: current.items.map((i) => ({ productId: i.productId, size: i.size, quantity: i.quantity })) },
      });
      sessionStorage.setItem("ck_purchase", JSON.stringify({ id: res.id, value: res.total + (res.total >= 100 ? 0 : rawFee) }));
      clear();
      navigate({ to: "/order-success", search: { id: res.id } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/sold out|items? available/.test(msg)) showStockAlert([msg]);
      else toast.error(msg || "Could not place order. Please check your details.");
    } finally {
      setBusy(false);
    }
  };

  const field = (k: keyof typeof f, label: string, type = "text") => (
    <div className="space-y-1.5">
      <Label htmlFor={k}>{label}</Label>
      <Input id={k} type={type} required value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </div>
  );

  return (
    <div className="mx-auto grid max-w-5xl gap-10 px-4 py-12 md:grid-cols-[1fr_320px]">
      <form onSubmit={submit} className="space-y-4">
        <h1 className="text-4xl font-semibold">Delivery details</h1>
        {field("customer_name", "Full name")}
        {field("phone", "Phone", "tel")}
        {field("address", "Address")}
        {field("city", "City")}
        <div className="space-y-1.5">
          <Label htmlFor="notes">Notes (optional)</Label>
          <Textarea id="notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-primary bg-accent p-4">
          <Banknote className="h-6 w-6 text-primary" />
          <div>
            <p className="font-semibold">Cash on delivery</p>
            <p className="text-sm text-muted-foreground">🚚 Estimated delivery in 1-4 working days.</p>
          </div>
        </div>
        <Button type="submit" size="lg" className="w-full rounded-full" disabled={busy || !pricesReady}>
          {busy ? "Placing order…" : `Place order · ${money(grand)}`}
        </Button>
      </form>
      <aside className="h-fit rounded-2xl border border-border bg-card p-5">
        <h2 className="mb-4 text-xl">Summary</h2>
        <ul className="space-y-2 text-sm">
          {items.map((i) => (
            <li key={i.productId + i.size} className="flex justify-between">
              <span>{i.quantity} × {i.name}{i.size ? ` (${i.size})` : ""}</span>
              <span>{money(i.price * i.quantity)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-1 border-t border-border pt-4 text-sm">
          <div className="flex justify-between"><span>Subtotal</span><span>{money(total)}</span></div>
          <div className="flex justify-between">
    <span>Delivery</span>
    <span>{total >= 100 ? <span className="font-semibold text-green-600">Free</span> : money(fee)}</span>
  </div>

        </div>
        <div className="mt-2 flex justify-between font-semibold">
          <span>Total to pay</span><span>{money(grand)}</span>
        </div>
      </aside>
    </div>
  );
}
