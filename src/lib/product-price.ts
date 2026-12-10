export type ProductPrice = { price: number; sale_price?: number | null };

export function sellingPrice(product: ProductPrice): number {
  const sale = product.sale_price;
  return sale != null && Number.isFinite(sale) && sale >= 0 && sale < Number(product.price)
    ? sale
    : Number(product.price);
}

export function salePriceError(value: string, price: string): string | null {
  if (!value.trim()) return null;
  const sale = Number(value);
  return Number.isFinite(sale) && sale >= 0 && sale < Number(price)
    ? null
    : "Sale price must be 0 or more and lower than the regular price";
}