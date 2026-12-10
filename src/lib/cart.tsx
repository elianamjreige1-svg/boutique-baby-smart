import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { sellingPrice } from "@/lib/product-price";

export type CartItem = {
  productId: string;
  name: string;
  price: number;
  regularPrice?: number;
  image: string | null;
  size: string | null;
  quantity: number;
};

type CartCtx = {
  items: CartItem[];
  add: (item: CartItem) => void;
  update: (productId: string, size: string | null, quantity: number) => void;
  remove: (productId: string, size: string | null) => void;
  clear: () => void;
  total: number;
  count: number;
  pricesReady: boolean;
  refreshPrices: () => Promise<{ items: CartItem[]; total: number }>;
};

const Ctx = createContext<CartCtx | null>(null);
const KEY = "little-nest-cart";

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const ids = [...new Set(items.map((item) => item.productId))].sort();
  const prices = useQuery({
    queryKey: ["cart-prices", ids],
    enabled: loaded && ids.length > 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("id, price, sale_price").in("id", ids);
      if (error) throw error;
      return data;
    },
  });
  const repriced = (products: typeof prices.data) => items.map((item) => {
    const product = products?.find((p) => p.id === item.productId);
    return product ? { ...item, price: sellingPrice(product), regularPrice: Number(product.price) } : item;
  });
  const currentItems = repriced(prices.data);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setItems(JSON.parse(raw));
    } catch {}
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) localStorage.setItem(KEY, JSON.stringify(items));
  }, [items, loaded]);

  const same = (a: CartItem, id: string, size: string | null) => a.productId === id && a.size === size;

  const value: CartCtx = {
    items: currentItems,
    pricesReady: loaded && (ids.length === 0 || (prices.isSuccess && !prices.isFetching)),
    refreshPrices: async () => {
      const result = await prices.refetch();
      if (result.error) throw new Error("Could not check current prices, please try again");
      const current = repriced(result.data);
      return { items: current, total: current.reduce((sum, item) => sum + item.price * item.quantity, 0) };
    },
    add: (item) =>
      setItems((prev) => {
        const found = prev.find((p) => same(p, item.productId, item.size));
        if (found) return prev.map((p) => (p === found ? { ...item, quantity: p.quantity + item.quantity } : p));
        return [...prev, item];
      }),
    update: (id, size, quantity) =>
      setItems((prev) => prev.map((p) => (same(p, id, size) ? { ...p, quantity: Math.max(1, quantity) } : p))),
    remove: (id, size) => setItems((prev) => prev.filter((p) => !same(p, id, size))),
    clear: () => setItems([]),
    total: currentItems.reduce((s, i) => s + i.price * i.quantity, 0),
    count: items.reduce((s, i) => s + i.quantity, 0),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart outside CartProvider");
  return c;
}

export const money = (n: number) => `$${Number(n).toFixed(2)}`;
