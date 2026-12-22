import { describe, expect, it } from "vitest";
import { interestFreeLimit, merchandiseDiscount } from "./commercialRules";
import { deliveryEstimate } from "./deliveryEstimate";
describe("Violetta commercial display rules",()=>{
  it("preserves 2 installments below R$150 and 3 starting at R$150",()=>{expect(interestFreeLimit(149.99)).toBe(2);expect(interestFreeLimit(150)).toBe(3);});
  it("computes 10% welcome discount, with cent rounding",()=>{expect(merchandiseDiscount(84.90,{type:"PERCENT",value:10})).toBe(8.49);});
  it("caps merchandise discounts at subtotal",()=>{expect(merchandiseDiscount(20,{type:"FIXED",value:50})).toBe(20);expect(merchandiseDiscount(20,null)).toBe(0);});
  it("estimates weekday delivery in Palmas and skips weekend after cutoff",()=>{expect(deliveryEstimate("2026-12-18T13:59:00Z")?.date).toBe("2026-12-18");expect(deliveryEstimate("2026-12-18T14:01:00Z")?.date).toBe("2026-12-21");});
});
