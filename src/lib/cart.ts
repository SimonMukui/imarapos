import { NO_VAT, lineCents, saleAmounts, type TaxClass, type VatSettings } from "./tax";

export type CartLine = {
  productId: string;
  name: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  maxQuantity: number;
  taxClass?: TaxClass;
};

/** Money maths in cents-safe form: round to 2 decimals after every multiplication. */
export const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function addToCart(
  lines: CartLine[],
  product: Omit<CartLine, "quantity">,
  quantity = 1,
): CartLine[] {
  if (product.maxQuantity <= 0) return lines;
  const existing = lines.find((line) => line.productId === product.productId);
  if (!existing)
    return [...lines, { ...product, quantity: Math.min(quantity, product.maxQuantity) }];
  return lines.map((line) =>
    line.productId === product.productId
      ? { ...line, quantity: Math.min(line.quantity + quantity, line.maxQuantity) }
      : line,
  );
}

/** Sets a line's quantity, clamped to available stock; a quantity of zero or less removes the line. */
export function setQuantity(lines: CartLine[], productId: string, quantity: number): CartLine[] {
  if (!Number.isFinite(quantity) || quantity <= 0)
    return lines.filter((line) => line.productId !== productId);
  return lines.map((line) =>
    line.productId === productId
      ? { ...line, quantity: Math.min(quantity, line.maxQuantity) }
      : line,
  );
}

export const lineTotal = (line: CartLine) => Number(lineCents(line.unitPrice, line.quantity)) / 100;
export const cartSubtotal = (lines: CartLine[]) => saleAmounts(lines, 0).subtotal;

/** Everything the till shows for the current cart, computed exactly like the database does. */
export const cartAmounts = (lines: CartLine[], discount: number, vat: VatSettings = NO_VAT) =>
  saleAmounts(lines, discount, vat);

/** The amount to collect. A discount can never push the total below zero. */
export const cartTotal = (lines: CartLine[], discount: number, vat: VatSettings = NO_VAT) =>
  saleAmounts(lines, discount, vat).total;

/** Cash that must be collected now = the total minus whatever is put on the customer's credit account. */
export const cashDue = (total: number, credit: number) =>
  round2(Math.max(0, total - Math.max(0, credit || 0)));
export const changeDue = (total: number, tendered: number, credit = 0) =>
  round2(Math.max(0, (tendered || 0) - cashDue(total, credit)));
export const canComplete = (
  lines: CartLine[],
  discount: number,
  tendered: number,
  credit = 0,
  vat: VatSettings = NO_VAT,
) => {
  const amounts = saleAmounts(lines, discount, vat);
  return (
    lines.length > 0 &&
    !amounts.discountTooLarge &&
    (credit || 0) >= 0 &&
    (credit || 0) <= amounts.total &&
    (tendered || 0) >= cashDue(amounts.total, credit)
  );
};

/** Cash buttons: the exact total plus the next few common notes above it. */
export function quickCashOptions(total: number): number[] {
  const notes = [50, 100, 200, 500, 1000, 2000, 5000];
  const above = notes.filter((note) => note > total).slice(0, 3);
  return [...new Set([round2(total), ...above])].filter((amount) => amount > 0);
}
