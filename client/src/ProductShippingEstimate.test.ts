import { describe, expect, it } from "vitest";
import {shippingGap} from "./ProductShippingEstimate";
describe("free shipping threshold",()=>{it("requires exactly R$99",()=>{expect(shippingGap(98.99,99)).toBe(.01);expect(shippingGap(99,99)).toBe(0);expect(shippingGap(100,99)).toBe(0)});it("honors configured threshold",()=>{expect(shippingGap(99,115)).toBe(16);expect(shippingGap(99,0)).toBeNull()});});
