import { Checkbox } from "@/components/ui/checkbox";
import { PHOTO_URL_PREFIX, photoPath } from "@/lib/product-photo";
import { deleteProductPhotos } from "@/lib/product-photo.functions";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { optimizeImage, formatBytes, blobToDataUrl, type Optimized } from "@/lib/image-optimize";
import { toast } from "sonner";
import { Pencil, Trash2, Plus, Search, X, ArrowLeftRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useSession } from "@/lib/use-session";
import { money } from "@/lib/cart";
import { useDeliveryFees } from "@/lib/delivery";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { originalPriceError } from "@/lib/original-price";
import { salePriceError } from "@/lib/product-price";
import { ProductPrice } from "@/components/ProductPrice";
import { ORDER_STATUSES } from "@/lib/accounting";
import { accountingQueryKey } from "@/lib/accounting.functions";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Admin — cuddlekidslb" },
      { name: "description", content: "Manage products, categories and orders." },
      { property: "og:title", content: "Admin — cuddlekidslb" },
      { property: "og:description", content: "cuddlekidslb admin dashboard." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Admin,
});

const STATUSES = ORDER_STATUSES;
const ORDER_TINT: Record<string, string> = {
  pending: "bg-order-pending border-order-pending-border",
  confirmed: "bg-order-confirmed border-order-confirmed-border",
  shipped: "bg-order-shipped border-order-shipped-border",
    "picked-up": "bg-order-picked-up border-order-picked-up-border",

};

// Multi-word "contains" search across a row's fields (case-insensitive).
function matches(query: string, fields: Array<string | number | null | undefined>) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = fields.map((v) => (v == null ? "" : String(v))).join(" ").toLowerCase();
  return q.split(/\s+/).every((word) => haystack.includes(word));
}

function SearchBar({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 pl-9 pr-9"
        aria-label={placeholder}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

function Admin() {
  const { isAdmin, ready } = useSession();
  if (!ready) return <p className="p-12 text-center text-muted-foreground">Loading…</p>;
  if (!isAdmin) return <p className="p-12 text-center">You don't have admin access.</p>;
  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="text-4xl font-semibold">Admin Panel</h1>
        <Button variant="outline" asChild><Link to="/in-out"><ArrowLeftRight className="h-4 w-4" />In/Out</Link></Button>
      </div>
      <Tabs defaultValue="orders">
        <TabsList>
          <TabsTrigger value="orders">Orders</TabsTrigger>
          <TabsTrigger value="products">Products</TabsTrigger>
          <TabsTrigger value="categories">Categories</TabsTrigger>
          <TabsTrigger value="delivery">Delivery</TabsTrigger>
        </TabsList>
        <TabsContent value="orders"><Orders /></TabsContent>
        <TabsContent value="products"><Products /></TabsContent>
        <TabsContent value="categories"><Categories /></TabsContent>
        <TabsContent value="delivery"><Delivery /></TabsContent>
      </Tabs>
    </div>
  );
}

function useCategories() {
  return useQuery({
    queryKey: ["categories"],
    queryFn: async () => (await supabase.from("categories").select("*").order("name")).data ?? [],
  });
}

/* ---------------- Products ---------------- */
type Product = Tables<"products">;

const emptyProduct = {
  name: "",
  description: "",
  price: "",
  sale_price: "",
  original_price: "",
  image_url: "",
  images: [] as string[],
  category_id: "",
  active: true,
  gender: "unisex",
  ages: [] as string[],
  qty: {} as Record<string, string>,
};

const allPhotos = (p: { image_url: string | null; images?: string[] | null }) =>
  p.images?.length ? p.images : p.image_url ? [p.image_url] : [];

const GENDER_OPTIONS = ["unisex", "boy", "girl"];

/** Editable age-range name: keeps its own draft and commits on blur / Enter. */
function AgeNameInput({
  value,
  disabled,
  onCommit,
}: {
  value: string;
  disabled?: boolean;
  onCommit: (next: string) => boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (!onCommit(next)) setDraft(value);
    else setDraft(next);
  };
  return (
    <Input
      aria-label="Age range"
      value={draft}
      disabled={disabled}
      className="h-8 w-28 font-medium"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
    />
  );
}

type Pending = { opt: Optimized; preview: string; name: string };

function PhotoField({ value, onChange, onBusy }: { value: string; onChange: (url: string) => void; onBusy: (b: boolean) => void }) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [state, setState] = useState<"idle" | "working" | "uploading" | "error">("idle");
  const [err, setErr] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    pending.forEach((p) => URL.revokeObjectURL(p.preview));
    setPending([]);
    setState("idle");
    setErr("");
    onBusy(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const drop = (target: Pending) => {
    URL.revokeObjectURL(target.preview);
    const left = pending.filter((p) => p !== target);
    setPending(left);
    if (!left.length) {
      setState("idle");
      onBusy(false);
    }
  };

  const pick = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    setState("working");
    setErr("");
    onBusy(true);
    const next: Pending[] = [];
    let failed = 0;
    for (const file of imgs) {
      try {
        const opt = await optimizeImage(file);
        next.push({ opt, preview: URL.createObjectURL(opt.blob), name: file.name });
      } catch {
        failed += 1;
      }
    }
    if (failed) toast.error(`Could not read ${failed} photo${failed > 1 ? "s" : ""}`);
    if (next.length) setPending((cur) => [...cur, ...next]);
    setState("idle");
    if (!next.length) onBusy(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const upload = async () => {
    if (!pending.length) return;
    setState("uploading");
    setErr("");
    const done: Pending[] = [];
    const left: Pending[] = [];
    let lastErr = "";
    for (const p of pending) {
      const ext = p.opt.type === "image/webp" ? "webp" : p.opt.type === "image/png" ? "png" : "jpg";
      const path = `${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from("product-images").upload(path, p.opt.blob, { contentType: p.opt.type, cacheControl: "31536000" });
      if (!error) {
        onChange(PHOTO_URL_PREFIX + path);
        done.push(p);
      } else if (/bucket not found/i.test(error.message)) {
        onChange(await blobToDataUrl(p.opt.blob));
        done.push(p);
      } else {
        lastErr = error.message;
        left.push(p);
      }
    }
    done.forEach((p) => URL.revokeObjectURL(p.preview));
    if (left.length) {
      setPending(left);
      setState("error");
      setErr(lastErr);
      return;
    }
    setPending([]);
    setState("idle");
    onBusy(false);
    if (inputRef.current) inputRef.current.value = "";
    toast.success(done.length > 1 ? `${done.length} photos ready` : "Photo ready");
  };

  return (
    <div className="space-y-2">
      <Label>Add photos</Label>
      {pending.length ? (
        <div className="space-y-2 rounded-xl border border-border p-3">
          <div className="flex flex-wrap gap-3">
            {pending.map((p) => (
              <div key={p.preview} className="space-y-1">
                <div className="relative">
                  <img src={p.preview} alt="Optimized preview" className="h-24 w-20 rounded object-cover" />
                  {state !== "uploading" && (
                    <button
                      type="button"
                      aria-label={`Remove ${p.name}`}
                      onClick={() => drop(p)}
                      className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-background text-xs text-destructive shadow"
                    >
                      ×
                    </button>
                  )}
                </div>
                <p className="w-20 truncate text-[10px] text-muted-foreground">{formatBytes(p.opt.blob.size)}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {pending.length} photo{pending.length > 1 ? "s" : ""} ready · {formatBytes(pending.reduce((s, p) => s + p.opt.blob.size, 0))} total
          </p>
          {state === "error" && <p className="text-xs text-destructive">Upload failed: {err}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" className="rounded-full" disabled={state === "uploading"} onClick={upload}>
              {state === "uploading" ? "Uploading…" : state === "error" ? "Retry" : `Upload ${pending.length > 1 ? `${pending.length} photos` : "photo"}`}
            </Button>
            <Button type="button" size="sm" variant="outline" className="rounded-full" disabled={state === "uploading"} onClick={() => inputRef.current?.click()}>
              Add more
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={state === "uploading"} onClick={reset}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        value && <img src={value} alt="" className="h-32 w-28 rounded object-cover" />
      )}
      <Input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className={pending.length ? "hidden" : ""}
        onChange={(e) => {
          pick(Array.from(e.target.files ?? []));
        }}
      />
      <p className="text-xs text-muted-foreground">
        {state === "working" ? "Optimizing photos…" : "Tap to choose one or more photos from your gallery."}
      </p>
    </div>
  );
}

function Products() {
  const qc = useQueryClient();
  const { data: cats = [] } = useCategories();
  const { data: products = [] } = useQuery({
    queryKey: ["admin-products"],
    queryFn: async () => (await supabase.from("products").select("*").order("created_at", { ascending: false })).data ?? [],
  });
  const { data: originalPrices = [], isPending: pricesPending, isError: pricesFailed } = useQuery({
    queryKey: ["admin-original-prices"],
    queryFn: async () => {
      const { data, error } = await supabase.from("product_original_prices").select("product_id, original_price");
      if (error) throw error;
      return data;
    },
  });
  const originalPriceFor = (id: string) => originalPrices.find((p) => p.product_id === id)?.original_price;
  const [editing, setEditing] = useState<Product | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(emptyProduct);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);

  // New age range input state
  const [newAge, setNewAge] = useState("");
  const [newQty, setNewQty] = useState("1");

  const catName = (id: string | null) => cats.find((c) => c.id === id)?.name ?? "";
  const isAccessory = (id: string | null) => catName(id).toLowerCase().startsWith("accessor");
  const visible = products
    .filter((p) =>
      matches(q, [p.name, p.description, p.gender, p.age_group, p.sizes.join(" "), catName(p.category_id)]),
    )
    .sort((a, b) => Number(isAccessory(a.category_id)) - Number(isAccessory(b.category_id)));

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["admin-products"] });
    qc.invalidateQueries({ queryKey: ["admin-original-prices"] });
    qc.invalidateQueries({ queryKey: ["products"] });
  };

  const openNew = () => {
    setEditing(null);
    setF(emptyProduct);
    setNewAge("");
    setNewQty("1");
    setOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    const ss = (p.size_stock ?? {}) as Record<string, number>;
    const selected = p.sizes.length ? p.sizes : (p.age_group ? [p.age_group] : []);
    const qty: Record<string, string> = {};
    for (const a of selected) qty[a] = String(ss[a] ?? 0);
    setF({
      name: p.name,
      description: p.description,
      price: String(p.price),
      sale_price: p.sale_price == null ? "" : String(p.sale_price),
      original_price: originalPriceFor(p.id) === undefined ? "" : String(originalPriceFor(p.id)),
      image_url: p.image_url ?? "",
      images: allPhotos(p),
      category_id: p.category_id ?? "",
      active: p.active,
      gender: p.gender,
      ages: selected,
      qty,
    });
    setNewAge("");
    setNewQty("1");
    setOpen(true);
  };

  const handleAddAge = (e?: React.MouseEvent | React.KeyboardEvent) => {
    if (e) e.preventDefault();
    const trimmed = newAge.trim();
    if (!trimmed) {
      toast.error("Please enter an age range");
      return;
    }
    if (f.ages.includes(trimmed)) {
      toast.error("This age range is already added");
      return;
    }
    const qtyVal = String(Math.max(0, parseInt(newQty) || 1));
    setF((cur) => ({
      ...cur,
      ages: [...cur.ages, trimmed],
      qty: { ...cur.qty, [trimmed]: qtyVal },
    }));
    setNewAge("");
    setNewQty("1");
  };

  const handleRemoveAge = (age: string) => {
    setF((cur) => {
      const nextQty = { ...cur.qty };
      delete nextQty[age];
      return {
        ...cur,
        ages: cur.ages.filter((a) => a !== age),
        qty: nextQty,
      };
    });
  };

  /** Renames an age range in place, carrying its quantity over. Returns false if rejected. */
  const renameAge = (oldAge: string, raw: string) => {
    const next = raw.trim();
    if (!next) {
      toast.error("Age range can't be empty");
      return false;
    }
    if (next === oldAge) return true;
    if (next.toLowerCase() === "all ages") {
      toast.error("Use the 'All ages' checkbox above");
      return false;
    }
    if (f.ages.some((a) => a !== oldAge && a.toLowerCase() === next.toLowerCase())) {
      toast.error("This age range is already added");
      return false;
    }
    setF((cur) => {
      const qty = { ...cur.qty };
      const q = qty[oldAge];
      delete qty[oldAge];
      if (q !== undefined) qty[next] = q;
      return { ...cur, ages: cur.ages.map((a) => (a === oldAge ? next : a)), qty };
    });
    return true;
  };

  const toggleAllAges = (checked: boolean) => {
    setF((cur) => {
      if (checked) {
        return {
          ...cur,
          ages: cur.ages.includes("All ages") ? cur.ages : [...cur.ages, "All ages"],
          qty: { ...cur.qty, "All ages": cur.qty["All ages"] || "1" },
        };
      } else {
        const nextQty = { ...cur.qty };
        delete nextQty["All ages"];
        return {
          ...cur,
          ages: cur.ages.filter((a) => a !== "All ages"),
          qty: nextQty,
        };
      }
    });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const priceError = originalPriceError(f.original_price);
    if (priceError) {
      toast.error(priceError);
      return;
    }
    const saleError = salePriceError(f.sale_price, f.price);
    if (saleError) {
      toast.error(saleError);
      return;
    }
    if (!f.category_id) {
      toast.error("Please select a category");
      return;
    }
    if (f.images.length === 0 && !f.image_url) {
      toast.error("Please upload at least one photo");
      return;
    }
    if (f.ages.length === 0) {
      toast.error("Please add at least one age range or check 'All ages'");
      return;
    }

    const ages = f.ages;
    const size_stock: Record<string, number> = {};
    for (const a of ages) size_stock[a] = Math.max(0, parseInt(f.qty[a] ?? "0") || 0);

    const main = f.images.includes(f.image_url) ? f.image_url : f.images[0] ?? null;
    const row = {
      name: f.name.trim(),
      description: f.description,
      price: Number(f.price) || 0,
      sale_price: f.sale_price.trim() ? Number(f.sale_price) : null,
      image_url: main,
      images: main ? [main, ...f.images.filter((u) => u !== main)] : [],
      category_id: f.category_id || null,
      sizes: ages,
      size_stock,
      stock: Object.values(size_stock).reduce((s, n) => s + n, 0),
      active: true,
      gender: f.gender,
      age_group: ages[0] ?? "All ages",
    };

    const { error } = await supabase.rpc("save_admin_product", {
      _product: row,
      ...(f.original_price.trim() ? { _original_price: Number(f.original_price) } : {}),
      ...(editing ? { _product_id: editing.id } : {}),
    });

    if (error) {
      toast.error(error.message);
      return;
    }

    if (editing) {
      const before = allPhotos(editing);
      const old = before.filter((u) => !row.images.includes(u)).map(photoPath).filter((x): x is string => !!x);
      if (old.length) await deleteProductPhotos({ data: old });
    }

    toast.success("Product saved");
    setOpen(false);
    refresh();
  };

  const del = async (p: Product) => {
    if (!confirm(`Delete "${p.name}"?`)) return;
    const { error } = await supabase.from("products").delete().eq("id", p.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    const photos = allPhotos(p).map(photoPath).filter((x): x is string => !!x);
    if (photos.length) await deleteProductPhotos({ data: photos });
    toast.success("Deleted");
    refresh();
  };
const isAllAges = f.ages.includes("All ages");
  return (
    <div className="mt-4">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button onClick={openNew} className="rounded-full sm:w-auto">
          <Plus className="h-4 w-4" /> New product
        </Button>
        <div className="flex-1">
          <SearchBar value={q} onChange={setQ} placeholder="Search products by name, size, age, category…" />
        </div>
        <p className="text-sm text-muted-foreground">{visible.length} of {products.length}</p>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-6 text-center text-muted-foreground">
          {q ? `No products match “${q}”.` : "No products yet."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left">
              <tr>
                <th className="p-3 text-center whitespace-nowrap">Product</th>
                <th className="p-3 pr-6">Price</th>
                <th className="p-3 pl-6">Stock</th>
                <th className="p-3 text-center whitespace-nowrap">Original price</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <tr key={p.id} className="border-t border-border">
               <td className="p-3 align-middle">
  <div className="flex items-center gap-3">
    <div className="h-12 w-10 overflow-hidden rounded bg-muted">
      {p.image_url && <img src={p.image_url} alt="" className="h-full w-full object-cover" />}
    </div>
    {p.name}
  </div>
</td>

                  <td className="p-3 pr-6"><ProductPrice product={p} /></td>
                  <td className="min-w-[140px] p-3 pl-6 align-top">
                    <div className="font-semibold whitespace-nowrap">Total: {p.stock}</div>
                    {p.sizes.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                        {p.sizes.map((s) => (
                          <li key={s} className="whitespace-nowrap">
                            <span>{s}: </span>
                            <span className="font-medium text-foreground">
                              {(p.size_stock as Record<string, number>)?.[s] ?? 0}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="p-3 text-center whitespace-nowrap">
                    {pricesPending ? "…" : pricesFailed ? "Unavailable" : originalPriceFor(p.id) === undefined ? "—" : money(Number(originalPriceFor(p.id)))}
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    <Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`} disabled={pricesPending || pricesFailed} onClick={() => openEdit(p)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${p.name}`} onClick={() => del(p)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit product" : "New product"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="space-y-3">
            <div className="space-y-1">
              <Label>Name</Label>
              <Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Description (optional)</Label>
              <Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Regular price ($)</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={f.price}
                onChange={(e) => setF({ ...f, price: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sale-price">Sale price ($) (optional)</Label>
              <Input id="sale-price" type="number" step="0.01" min="0" value={f.sale_price} onChange={(e) => setF({ ...f, sale_price: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="original-price">Original price ($) (optional)</Label>
              <Input
                id="original-price"
                type="number"
                step="0.01"
                min="0"
                value={f.original_price}
                onChange={(e) => setF({ ...f, original_price: e.target.value })}
              />
            </div>
            {f.images.length > 0 && (
              <div className="space-y-1">
                <Label>Photos (tap "Main" to choose the shop photo)</Label>
                <div className="flex flex-wrap gap-2">
                  {f.images.map((url) => (
                    <div
                      key={url}
                      className={`w-24 rounded-lg border-2 p-1 ${f.image_url === url ? "border-primary" : "border-border"}`}
                    >
                      <img src={url} alt="" className="h-24 w-full rounded object-cover" />
                      <div className="mt-1 flex justify-between text-xs">
                        <button
                          type="button"
                          className={f.image_url === url ? "font-semibold text-primary" : "text-muted-foreground"}
                          onClick={() => setF((cur) => ({ ...cur, image_url: url }))}
                        >
                          {f.image_url === url ? "★ Main" : "Main"}
                        </button>
                        <button
                          type="button"
                          className="text-destructive"
                          onClick={() =>
                            setF((cur) => {
                              const images = cur.images.filter((x) => x !== url);
                              return {
                                ...cur,
                                images,
                                image_url: cur.image_url === url ? images[0] ?? "" : cur.image_url,
                              };
                            })
                          }
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <PhotoField
              value=""
              onChange={(url) => setF((cur) => ({ ...cur, images: [...cur.images, url], image_url: cur.image_url || url }))}
              onBusy={setBusy}
            />
            <div className="space-y-1">
              <Label>Category</Label>
              <select
                required
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={f.category_id}
                onChange={(e) => setF({ ...f, category_id: e.target.value })}
              >
                <option value="">Select a category</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label>For</Label>
              <select
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={f.gender}
                onChange={(e) => setF({ ...f, gender: e.target.value })}
              >
                {GENDER_OPTIONS.map((g) => (
                  <option key={g} value={g}>{g.charAt(0).toUpperCase() + g.slice(1)}</option>
                ))}
              </select>
            </div>

            {/* Ages & Quantities */}
            <div className="space-y-3">
              <Label>Ages and quantity</Label>

              {/* "All ages" checkbox */}
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <label className="flex items-center gap-2 cursor-pointer font-medium text-sm">
                  <Checkbox
                    checked={f.ages.includes("All ages")}
                    onCheckedChange={(v) => toggleAllAges(Boolean(v))}
                  />
                  All ages
                </label>
                {f.ages.includes("All ages") && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">Qty:</span>
                    <Input
                      type="number"
                      min="0"
                      className="h-8 w-20 text-center"
                      value={f.qty["All ages"] ?? "1"}
                      onChange={(e) =>
                        setF((cur) => ({
                          ...cur,
                          qty: { ...cur.qty, "All ages": e.target.value },
                        }))
                      }
                    />
                  </div>
                )}
              </div>


              {/* Add custom age range and quantity */}
              <div className="flex items-end gap-2 pt-1">
                <div className="flex-1 space-y-1">
                  <span className="text-xs text-muted-foreground">Age range (e.g. 0-3M)</span>
                  <Input
                    placeholder=""
                    value={newAge}
                    disabled={isAllAges}
                    onChange={(e) => setNewAge(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddAge(e);
                    }}
                  />
                </div>
                <div className="w-24 space-y-1">
                  <span className="text-xs text-muted-foreground">Quantity</span>
                  <Input
                    type="number"
                    min="0"
                    value={newQty}
                    disabled={isAllAges}
                    onChange={(e) => setNewQty(e.target.value)}
                  />
                </div>
                <Button type="button" variant="secondary" disabled={isAllAges} onClick={handleAddAge}>
                  <Plus className="h-4 w-4 mr-1" /> Add
                </Button>
              </div>

              {/* List of specific added ages */}
              {f.ages.filter((a) => a !== "All ages").length > 0 && (
                <div className="space-y-2 rounded-lg border border-border p-3">
                  {f.ages
                    .filter((a) => a !== "All ages")
                    .map((a) => (
                      <div key={a} className="flex items-center justify-between gap-3 text-sm">
                        <AgeNameInput value={a} disabled={isAllAges} onCommit={(next) => renameAge(a, next)} />
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">Qty:</span>
                          <Input
                            type="number"
                            min="0"
                            className="h-8 w-20 text-center"
                            value={f.qty[a] ?? ""}
                            onChange={(e) =>
                              setF((cur) => ({
                                ...cur,
                                qty: { ...cur.qty, [a]: e.target.value },
                              }))
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:bg-destructive/10"
                            onClick={() => handleRemoveAge(a)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <Button type="submit" disabled={busy} className="w-full rounded-full">
              {busy ? "Finish the photo first…" : "Save"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ---------------- Categories ---------------- */
function Categories() {
  const qc = useQueryClient();
  const { data: cats = [] } = useCategories();
  const [name, setName] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["categories"] });

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const { error } = await supabase.from("categories").insert({ name: name.trim() });
    if (error) {
      toast.error(error.message);
      return;
    }
    setName("");
    refresh();
  };

  const rename = async (id: string, current: string) => {
    const n = prompt("New name", current);
    if (!n?.trim()) return;
    const { error } = await supabase.from("categories").update({ name: n.trim() }).eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    refresh();
  };

  const del = async (id: string) => {
    if (!confirm("Delete this category? Products will stay but lose the category.")) return;
    const { error } = await supabase.from("categories").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    refresh();
  };

  return (
    <div className="mt-4 max-w-md">
      <form onSubmit={add} className="mb-4 flex gap-2">
        <Input placeholder="New category" value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit">Add</Button>
      </form>
      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {cats.map((c) => (
          <li key={c.id} className="flex items-center justify-between p-3">
            {c.name}
            <span>
              <Button variant="ghost" size="icon" onClick={() => rename(c.id, c.name)}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => del(c.id)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------------- Orders ---------------- */
function Orders() {
  const qc = useQueryClient();
  const { data: orders = [] } = useQuery({
    queryKey: ["admin-orders"],
    queryFn: async () =>
      (
        await supabase
          .from("orders")
          .select("*, order_items(*)")
          .order("created_at", { ascending: false })
      ).data ?? [],
    refetchOnWindowFocus: "always",
    refetchInterval: 15000,
  });

  const [q, setQ] = useState("");
  const refresh = () => {
    qc.invalidateQueries({ queryKey: accountingQueryKey });
    return qc.invalidateQueries({ queryKey: ["admin-orders"] });
  };

  const visible = orders.filter((o) =>
    matches(q, [
      o.id,
      o.customer_name,
      o.phone,
      o.address,
      o.city,
      o.notes,
      o.status,
      o.order_items.map((i) => `${i.product_name} ${i.size ?? ""}`).join(" "),
    ]),
  );

  const setStatus = async (id: string, status: string) => {
    const o = orders.find((x) => x.id === id);
    const now = new Date().toISOString();
    const patch: { status: string; confirmed_at?: string; shipped_at?: string; picked_up_at?: string } = { status };
    if (status === "confirmed" && !o?.confirmed_at) patch.confirmed_at = now;
    if (status === "shipped") {
      if (!o?.shipped_at) patch.shipped_at = now;
      if (!o?.confirmed_at) patch.confirmed_at = now;
    }
    if (status === "picked-up" && !o?.picked_up_at) patch.picked_up_at = now;
    const { error } = await supabase.from("orders").update(patch).eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Status updated");
    refresh();
  };

  const del = async (id: string) => {
    if (!confirm("Delete this order?")) return;
    const { error } = await supabase.from("orders").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    refresh();
  };

//cancel orders
    const cancelOrder = async (o: (typeof orders)[number]) => {
    // 1. Guard against shipped orders
    if (o.status === "shipped" || o.status === "picked-up") {
      toast.error("Shipped or picked-up orders cannot be cancelled.");
      return;
    }

    // 2. Confirmation prompt
    if (!confirm("Are you sure you want to cancel this order? This will restore product stock and delete the order.")) {
      return;
    }

    try {
      // 3. Fetch products to restore stock
      const productIds = [...new Set(o.order_items.map((i) => i.product_id).filter((x): x is string => !!x))];
      if (productIds.length > 0) {
        const { data: products, error: pErr } = await supabase
          .from("products")
          .select("id, stock, size_stock")
          .in("id", productIds);

        if (pErr) throw new Error("Failed to load products for stock restoration");

        // 4. Restore base stock and size_stock
        for (const item of o.order_items) {
          const product = products?.find((p) => p.id === item.product_id);
          if (!product) continue;

          const updatedStock = product.stock + item.quantity;
          const ss = { ...((product.size_stock ?? {}) as Record<string, number>) };

          if (item.size && item.size in ss) {
            ss[item.size] = (Number(ss[item.size]) || 0) + item.quantity;
          }

          product.stock = updatedStock;
          product.size_stock = ss;

          const { error: upErr } = await supabase
            .from("products")
            .update({ stock: updatedStock, size_stock: ss })
            .eq("id", product.id);

          if (upErr) throw new Error("Failed to restore stock");
        }
      }

      // 5. Delete order (order_items delete automatically via cascade)
      const { error: dErr } = await supabase.from("orders").delete().eq("id", o.id);
      if (dErr) throw dErr;

      toast.success("Order cancelled and stock restored");
      refresh();
      qc.invalidateQueries({ queryKey: ["admin-products"] });
      qc.invalidateQueries({ queryKey: ["products"] });
    } catch (err: any) {
      toast.error(err?.message || "Failed to cancel order");
    }
  };

  
  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex-1">
          <SearchBar value={q} onChange={setQ} placeholder="Search orders by name, phone, city, item, status…" />
        </div>
        <p className="text-sm text-muted-foreground">{visible.length} of {orders.length}</p>
      </div>
      {orders.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-6 text-center text-muted-foreground">No orders yet.</p>
      ) : visible.length === 0 ? (
        <p className="rounded-2xl border border-border bg-card p-6 text-center text-muted-foreground">
          No orders match “{q}”.
        </p>
      ) : null}
      {visible.map((o) => (
        <div key={o.id} className={cn("rounded-2xl border p-5", ORDER_TINT[o.status] ?? "bg-card border-border")}>
          
<div className="flex items-center justify-between -mt-2">

  {/* Left: Order ID */}
  <p className="font-semibold truncate">
    #{o.id.slice(0, 8)}
  </p>

  {/* Right: Cancel Button */}
  {o.status !== "shipped" && o.status !== "picked-up" && (
    <Button
      variant="ghost"
      size="sm"
      className="text-muted-foreground hover:text-destructive"
      onClick={() => cancelOrder(o)}
    >
      Cancel
      <X className="h-4 w-4 ml-1" />
    </Button>
  )}

  {/* Right: Delete Button (shipped orders only) */}
  {(o.status === "shipped" || o.status === "picked-up") && (
    <Button
      variant="ghost"
      size="icon"
      className="text-muted-foreground hover:text-destructive"
      aria-label="Delete order"
      onClick={() => del(o.id)}
    >
      <Trash2 className="h-4 w-4" />
    </Button>
  )}

</div>



          
          <p className="mt-2 font-semibold break-words">{o.customer_name}</p>
          <p className="text-sm text-muted-foreground break-words">{o.phone} · {o.address}, {o.city}</p>
          <p className="text-xs text-muted-foreground">Cash on delivery</p>
          <p className={cn("mt-1 inline-block rounded-full border px-3 py-1 text-xs", o.delivery_type === "fast" ? "border-primary bg-accent font-semibold text-primary" : "border-border text-muted-foreground")}>
            {o.delivery_type === "fast" ? "⚡ Fast delivery" : "Normal delivery"}
            {o.delivery_fee != null && ` · ${money(Number(o.delivery_fee))}`}
          </p>
          {o.notes && <p className="text-sm italic break-words">“{o.notes}”</p>}
          <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
            <li>Pending: {new Date(o.created_at).toLocaleString()}</li>
            {o.confirmed_at && <li>Confirmed: {new Date(o.confirmed_at).toLocaleString()}</li>}
            {o.shipped_at && <li>Shipped: {new Date(o.shipped_at).toLocaleString()}</li>}
            {o.picked_up_at && <li>Picked Up: {new Date(o.picked_up_at).toLocaleString()}</li>}
          </ul>
          <div className="mt-3">
            <select
              className="h-9 w-full max-w-xs rounded-md border border-input bg-background px-2 text-sm"
              value={o.status}
              onChange={(e) => setStatus(o.id, e.target.value)}
            >
              {STATUSES.map((s) => (
  <option key={s} value={s}>
    {s === "picked-up" ? "Picked Up" : s.charAt(0).toUpperCase() + s.slice(1)}
  </option>
))}

            </select>
          </div>
          <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
            {o.order_items.map((i) => (
              <li key={i.id} className="flex justify-between">
                <span>
                  {i.quantity} × {i.product_name}
                  {i.size ? ` (${i.size})` : ""}
                </span>
                <span>{money(Number(i.price) * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-right font-semibold">Total {money(Number(o.total))}</p>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Delivery ---------------- */
function Delivery() {
  const qc = useQueryClient();
  const { data: fees, error: feesError, isFetching } = useDeliveryFees();
  const [val, setVal] = useState<string | null>(null);
  const [fastVal, setFastVal] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = val ?? (fees == null ? "" : String(fees.normal));
  const fastShown = fastVal ?? (fees == null ? "" : String(fees.fast));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(shown);
    const fast = Number(fastShown);
    if (!shown.trim() || !fastShown.trim() || !Number.isFinite(n) || n < 0 || !Number.isFinite(fast) || fast < 0) {
      toast.error("Enter a valid amount");
      return;
    }
    setSaving(true);
    const { error } = await supabase
      .from("store_settings")
      .upsert({ id: 1, delivery_fee: n, fast_delivery_fee: fast, updated_at: new Date().toISOString() });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Delivery fees saved");
    setVal(null);
    setFastVal(null);
    qc.invalidateQueries({ queryKey: ["delivery-fee"] });
  };

  return (
    <form onSubmit={save} className="mt-4 max-w-md space-y-3 rounded-2xl border border-border bg-card p-5">
      <Label htmlFor="fee">Delivery fee ($)</Label>
      <Input id="fee" type="number" step="0.01" min="0" value={shown} onChange={(e) => setVal(e.target.value)} />
      <Label htmlFor="fast-fee">Fast delivery fee ($)</Label>
      <Input id="fast-fee" type="number" step="0.01" min="0" value={fastShown} onChange={(e) => setFastVal(e.target.value)} />
      {feesError && <p role="alert" className="text-sm text-destructive">Could not load delivery fees. Please reload this page.</p>}
      <p className="text-xs text-muted-foreground">
        Added to the customer's total at checkout. Order totals here stay without it.
      </p>
      <Button type="submit" className="rounded-full" disabled={saving || !fees || isFetching || !!feesError}>{saving ? "Saving…" : "Save"}</Button>
    </form>
  );
}
