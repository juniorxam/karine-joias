export type AppliedCoupon = { type: string; value: number };
export function merchandiseDiscount(subtotal: number, coupon: AppliedCoupon | null) {
  if (coupon?.type === "PERCENT") return Math.min(subtotal, Math.round(subtotal * coupon.value) / 100);
  if (coupon?.type === "FIXED") return Math.min(subtotal, coupon.value);
  return 0;
}
export const interestFreeLimit = (amount: number) => Math.round(Number(amount) * 100) < 15000 ? 2 : 3;
