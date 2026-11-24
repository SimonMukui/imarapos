export type TaxClass = "standard" | "zero_rated" | "exempt";
export type VatSettings = { registered: boolean; rate: number; inclusive: boolean };
export const NO_VAT: VatSettings = { registered: false, rate: 0, inclusive: true };

export type TaxLine = { unitPrice: number; quantity: number; taxClass?: TaxClass };
export type SaleAmounts = {
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  discountTooLarge: boolean;
};

/**
 * Exact integer (cent) arithmetic that mirrors the database's complete_sale, so the amount shown at the till is
 * always the amount the server charges. Rounding is "half up", like Postgres round() on positive numbers.
 */
const toCents = (value: number) => BigInt(Math.round(value * 100));
const roundDiv = (num: bigint, den: bigint) => (2n * num + den) / (2n * den);
const fromCents = (cents: bigint) => Number(cents) / 100;

/** Line amount = round(unit price x quantity, 2), with the quantity held to thousandths like inventory. */
export const lineCents = (unitPrice: number, quantity: number): bigint =>
  roundDiv(toCents(unitPrice) * BigInt(Math.round(quantity * 1000)), 1000n);

/**
 * VAT applies to standard-rated lines only, after the sale-level discount is spread across all lines in proportion.
 * Inclusive pricing extracts VAT from the price; exclusive pricing adds it on top.
 */
export function saleAmounts(
  lines: TaxLine[],
  discount: number,
  vat: VatSettings = NO_VAT,
): SaleAmounts {
  let net = 0n;
  let standard = 0n;
  for (const line of lines) {
    const cents = lineCents(line.unitPrice, line.quantity);
    net += cents;
    if ((line.taxClass ?? "standard") === "standard") standard += cents;
  }
  const requested = toCents(Math.max(0, Number.isFinite(discount) ? discount : 0));
  const discountTooLarge = requested > net;
  const applied = discountTooLarge ? net : requested;
  const after = net - applied;

  let tax = 0n;
  let total = after;
  if (vat.registered && net > 0n) {
    const rate = BigInt(Math.round(vat.rate * 100));
    if (vat.inclusive) tax = roundDiv(standard * after * rate, net * (10000n + rate));
    else {
      tax = roundDiv(standard * after * rate, net * 10000n);
      total = after + tax;
    }
  }
  return {
    subtotal: fromCents(net),
    discount: fromCents(applied),
    tax: fromCents(tax),
    total: fromCents(total),
    discountTooLarge,
  };
}

/** Wording for receipts and the till. */
export function vatLabel(vat: { rate: number; inclusive: boolean }, tax: number) {
  const rate = Number(vat.rate.toFixed(2)).toString();
  return vat.inclusive ? `Includes VAT ${rate}%` : `VAT ${rate}%${tax === 0 ? "" : ""}`;
}
