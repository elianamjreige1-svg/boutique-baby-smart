export type DeliveryType = "normal" | "fast";
export type DeliveryFees = { normal: number; fast: number };

export function deliveryFee(subtotal: number, type: DeliveryType, fees: DeliveryFees): number {
  return type === "fast" ? fees.fast : subtotal >= 100 ? 0 : fees.normal;
}