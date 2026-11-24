import { describe, expect, it } from "vitest";
import { lineCents, saleAmounts, type VatSettings } from "@/lib/tax";

const inc16: VatSettings = { registered: true, rate: 16, inclusive: true };
const exc16: VatSettings = { registered: true, rate: 16, inclusive: false };
const std = (unitPrice: number, quantity: number) => ({
  unitPrice,
  quantity,
  taxClass: "standard" as const,
});
const exempt = (unitPrice: number, quantity: number) => ({
  unitPrice,
  quantity,
  taxClass: "exempt" as const,
});

// The expected numbers below are the ones the database itself returned in its rolled-back VAT test.
describe("saleAmounts matches the database", () => {
  it("G: not VAT registered means no tax", () => {
    expect(saleAmounts([std(100, 3)], 0)).toMatchObject({ tax: 0, total: 300 });
  });
  it("A: inclusive 16% extracts 13.79 from 100", () => {
    expect(saleAmounts([std(100, 1)], 0, inc16)).toMatchObject({ tax: 13.79, total: 100 });
  });
  it("B: inclusive, mixed standard + exempt, with a sale discount", () => {
    expect(saleAmounts([std(100, 3), exempt(50, 2)], 40, inc16)).toMatchObject({
      tax: 37.24,
      total: 360,
    });
  });
  it("C: exclusive 16% adds VAT on top of the discounted price", () => {
    expect(saleAmounts([std(100, 3), exempt(50, 2)], 40, exc16)).toMatchObject({
      tax: 43.2,
      total: 403.2,
    });
  });
  it("F: zero-rated and exempt goods carry no VAT", () => {
    expect(
      saleAmounts([{ unitPrice: 200, quantity: 1, taxClass: "zero_rated" }], 0, inc16),
    ).toMatchObject({ tax: 0, total: 200 });
  });
  it("D: a half-cent rounds up (0.005 -> 0.01)", () => {
    expect(
      saleAmounts([std(0.04, 1)], 0, { registered: true, rate: 12.5, inclusive: false }),
    ).toMatchObject({ tax: 0.01, total: 0.05 });
  });
  it("E: fractional quantity rounds the line half up (10.05 x 0.5 = 5.03)", () => {
    expect(lineCents(10.05, 0.5)).toBe(503n);
    expect(saleAmounts([std(10.05, 0.5)], 0, exc16)).toMatchObject({
      subtotal: 5.03,
      tax: 0.8,
      total: 5.83,
    });
  });
});

describe("saleAmounts edge cases", () => {
  it("never lets a discount exceed the subtotal and flags it", () => {
    const r = saleAmounts([std(100, 1)], 500, inc16);
    expect(r).toMatchObject({ discount: 100, total: 0, tax: 0, discountTooLarge: true });
  });
  it("ignores negative or invalid discounts", () => {
    expect(saleAmounts([std(100, 1)], -50).total).toBe(100);
    expect(saleAmounts([std(100, 1)], Number.NaN).total).toBe(100);
  });
  it("handles an empty cart", () => {
    expect(saleAmounts([], 0, exc16)).toMatchObject({ subtotal: 0, tax: 0, total: 0 });
  });
  it("treats a missing tax class as standard-rated", () => {
    expect(saleAmounts([{ unitPrice: 100, quantity: 1 }], 0, inc16).tax).toBe(13.79);
  });
});
