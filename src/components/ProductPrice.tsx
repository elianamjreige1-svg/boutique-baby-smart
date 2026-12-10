import { money } from "@/lib/cart";
import { sellingPrice, type ProductPrice as Price } from "@/lib/product-price";

export function ProductPrice({ product }: { product: Price }) {
  const current = sellingPrice(product);
  return (
    <span className="inline-flex flex-wrap items-baseline justify-center gap-x-2 gap-y-1">
      {current < Number(product.price) && <del className="text-muted-foreground font-normal">{money(Number(product.price))}</del>}
      <span>{money(current)}</span>
    </span>
  );
}