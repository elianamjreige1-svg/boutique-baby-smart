export type DeliveryType = "normal" | "fast";
export type DeliveryFees = { normal: number; fast: number };

export function deliveryFee(subtotal: number, type: DeliveryType, fees: DeliveryFees): number {
  return subtotal >= 100 ? 0 : type === "fast" ? fees.fast : fees.normal;
}