import { useMemo, useRef, useState } from "react";
import {
  Banknote,
  CreditCard,
  LoaderCircle,
  Minus,
  Plus,
  ScanBarcode,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { CustomerRow } from "@/api/functions";
import {
  addToCart,
  canComplete,
  cartAmounts,
  cashDue,
  changeDue,
  lineTotal,
  quickCashOptions,
  setQuantity,
  type CartLine,
} from "@/lib/cart";
import { formatKes, formatQuantity } from "@/lib/format";
import type { VatSettings } from "@/lib/tax";
import type { Product } from "./types";

export type PaymentMethod = "cash" | "mpesa" | "card" | "bank_transfer" | "credit";

export type SalePayment = {
  method: PaymentMethod;
  amount: number;
  tendered?: number;
  reference?: string | null;
};

export type SaleRequest = {
  clientUuid: string;
  lines: CartLine[];
  discount: number;
  cashTendered: number;
  customerId: string | null;
  creditAmount: number;
  payments?: SalePayment[];
};

type Props = {
  products: Product[];
  customers: CustomerRow[];
  customerId: string | null;
  onCustomerChange: (id: string | null) => void;
  onQuickAddCustomer: () => void;
  requireShift: boolean;
  vat: VatSettings;
  openShift: { id: string; opened_at: string } | null;
  onOpenShifts: () => void;
  loading: boolean;
  saving: boolean;
  /** Resolves true when the sale was recorded. The same clientUuid is reused on retry, so a resend can never double-charge. */
  onComplete: (sale: SaleRequest) => Promise<boolean>;
};

const stockOf = (product: Product) => product.inventory?.quantity_on_hand ?? 0;

export function POS({
  products,
  customers,
  customerId,
  onCustomerChange,
  onQuickAddCustomer,
  requireShift,
  vat,
  openShift,
  onOpenShifts,
  loading,
  saving,
  onComplete,
}: Props) {
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState("");
  const [tendered, setTendered] = useState("");
  const [credit, setCredit] = useState("");
  const [picking, setPicking] = useState(false);
  const [showDiscount, setShowDiscount] = useState(false);
  const [customerQuery, setCustomerQuery] = useState("");
  const clientUuid = useRef<string>(crypto.randomUUID());
  const searchRef = useRef<HTMLInputElement>(null);

  const sellable = useMemo(() => products.filter((product) => product.active), [products]);
  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    const matches = term
      ? sellable.filter((p) =>
          [p.name, p.sku, p.barcode, p.category].some((v) => v?.toLowerCase().includes(term)),
        )
      : sellable;
    return matches.slice(0, 60);
  }, [sellable, query]);

  const customer = customers.find((c) => c.id === customerId) ?? null;
  const customerMatches = useMemo(() => {
    const term = customerQuery.trim().toLowerCase();
    const list = term
      ? customers.filter((c) => [c.name, c.phone].some((v) => v?.toLowerCase().includes(term)))
      : customers;
    return list.slice(0, 6);
  }, [customers, customerQuery]);

  const discountValue = Number(discount) || 0;
  const amounts = cartAmounts(lines, discountValue, vat);
  const subtotal = amounts.subtotal;
  const total = amounts.total;
  const hasCredit = (customer?.credit_limit ?? 0) > 0;
  const blocked = (customer?.overdue ?? 0) > 0;
  const available = customer ? Math.max(0, (customer.credit_limit ?? 0) - customer.balance) : 0;
  const creditValue = customer && hasCredit && !blocked ? Number(credit) || 0 : 0;
  const maxCredit = Math.min(total, available);
  const due = cashDue(total, creditValue);
  const tenderedValue = Number(tendered) || 0;
  const change = changeDue(total, tenderedValue, creditValue);
  const gated = requireShift && !openShift;

  // Split payments state
  const [payments, setPayments] = useState<SalePayment[]>([]);
  const [showSplitPayments, setShowSplitPayments] = useState(false);

  // Calculate total payments amount
  const paymentsTotal = payments.reduce((sum, p) => sum + p.amount, 0);
  const remainingToPay = Math.max(0, total - creditValue - paymentsTotal);

  const ready =
    !gated &&
    lines.length > 0 &&
    !amounts.discountTooLarge &&
    creditValue >= 0 &&
    creditValue <= total &&
    creditValue <= available &&
    (remainingToPay <= 0.01 || (tenderedValue >= remainingToPay && !showSplitPayments));

  const add = (product: Product) => {
    setLines((current) =>
      addToCart(current, {
        productId: product.id,
        name: product.name,
        sku: product.sku,
        unitPrice: product.selling_price,
        maxQuantity: stockOf(product),
        taxClass: product.tax_class,
      }),
    );
    searchRef.current?.focus();
  };

  /** Barcode scanners type the code and press Enter: an exact barcode/SKU match is added straight to the cart. */
  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const code = query.trim().toLowerCase();
    if (!code) return;
    const exact = sellable.find(
      (p) => p.barcode?.toLowerCase() === code || p.sku.toLowerCase() === code,
    );
    const pick = exact ?? (results.length === 1 ? results[0] : undefined);
    if (pick) {
      add(pick);
      setQuery("");
    }
  };

  const reset = () => {
    setLines([]);
    setDiscount("");
    setTendered("");
    setCredit("");
    setQuery("");
    setShowDiscount(false);
    onCustomerChange(null);
  };

  const complete = async () => {
    if (!ready) return;
    const ok = await onComplete({
      clientUuid: clientUuid.current,
      lines,
      discount: discountValue,
      cashTendered: showSplitPayments ? 0 : tenderedValue,
      customerId,
      creditAmount: creditValue,
      ...(showSplitPayments && payments.length > 0 ? { payments } : {}),
    });
    if (ok) {
      reset();
      setPayments([]);
      setShowSplitPayments(false);
      clientUuid.current = crypto.randomUUID();
      searchRef.current?.focus();
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
      <section className="min-w-0 space-y-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Point of sale</h1>
          <p className="text-sm text-muted-foreground">
            Scan a barcode or search, then tap a product to add it.
            {openShift &&
              ` Shift open since ${new Date(openShift.opened_at).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" })}.`}
          </p>
        </div>
        {gated && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm">
            <span className="min-w-0 flex-1 text-amber-900">
              <span className="font-medium">Open a shift to start selling.</span> Your business
              requires a shift so cash is tracked against a drawer count.
            </span>
            <Button size="sm" onClick={onOpenShifts}>
              Open a shift
            </Button>
          </div>
        )}
        <div className="relative">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={searchRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder="Search name or SKU, or scan a barcode"
            className="h-11 bg-card pl-9 pr-10"
          />
          <ScanBarcode
            size={18}
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
        </div>
        {loading ? (
          <div className="flex justify-center py-16">
            <LoaderCircle className="animate-spin text-muted-foreground" />
          </div>
        ) : results.length === 0 ? (
          <div className="rounded-2xl border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
            {sellable.length === 0
              ? "No products yet. Add products in Inventory first."
              : "No products match your search."}
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {results.map((product) => {
              const stock = stockOf(product);
              const inCart = lines.find((line) => line.productId === product.id)?.quantity ?? 0;
              const out = stock <= 0;
              return (
                <li key={product.id}>
                  <button
                    disabled={out || inCart >= stock}
                    onClick={() => add(product)}
                    className="flex h-full w-full flex-col rounded-xl border bg-card p-3 text-left shadow-sm transition hover:border-primary hover:shadow disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span className="line-clamp-2 text-sm font-medium">{product.name}</span>
                    <span className="mt-auto pt-3 text-base font-semibold tabular-nums">
                      {formatKes(product.selling_price)}
                    </span>
                    <span
                      className={`text-xs ${out ? "text-rose-600" : stock <= product.low_stock_threshold ? "text-amber-600" : "text-muted-foreground"}`}
                    >
                      {out ? "Out of stock" : `${formatQuantity(stock)} in stock`}
                      {inCart > 0 && ` · ${formatQuantity(inCart)} in cart`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <aside className="h-fit rounded-2xl border bg-card shadow-sm lg:sticky lg:top-24">
        <div className="border-b p-4">
          <h2 className="font-semibold">Current sale</h2>
        </div>

        <div className="border-b p-3">
          {customer ? (
            <div className="flex items-start justify-between gap-2 rounded-xl bg-muted/50 p-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium">{customer.name}</p>
                {hasCredit ? (
                  blocked ? (
                    <p className="text-xs font-medium text-rose-600">
                      Overdue {formatKes(customer.overdue)}: credit blocked
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Credit available {formatKes(available)}
                    </p>
                  )
                ) : (
                  <p className="text-xs text-muted-foreground">No credit account</p>
                )}
              </div>
              <button
                aria-label="Remove customer"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => {
                  onCustomerChange(null);
                  setCredit("");
                }}
              >
                <X size={15} />
              </button>
            </div>
          ) : picking ? (
            <div className="space-y-2">
              <Input
                autoFocus
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
                placeholder="Search customer name or phone"
                className="h-9"
              />
              <ul className="max-h-40 divide-y overflow-y-auto rounded-lg border text-sm">
                {customerMatches.map((c) => (
                  <li key={c.id}>
                    <button
                      className="flex w-full items-center justify-between gap-2 p-2 text-left hover:bg-muted"
                      onClick={() => {
                        onCustomerChange(c.id);
                        setPicking(false);
                        setCustomerQuery("");
                      }}
                    >
                      <span className="truncate">{c.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{c.phone}</span>
                    </button>
                  </li>
                ))}
                {customerMatches.length === 0 && (
                  <li className="p-2 text-xs text-muted-foreground">No match.</li>
                )}
              </ul>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    setPicking(false);
                    onQuickAddCustomer();
                  }}
                >
                  <UserPlus /> New customer
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPicking(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button size="sm" variant="outline" className="w-full" onClick={() => setPicking(true)}>
              <UserPlus /> Add customer (optional)
            </Button>
          )}
        </div>

        {lines.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Cart is empty.</p>
        ) : (
          <ul className="max-h-72 divide-y overflow-y-auto">
            {lines.map((line) => (
              <li key={line.productId} className="flex items-center gap-3 p-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{line.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatKes(line.unitPrice)} each
                  </span>
                </span>
                <span className="flex items-center gap-1">
                  <button
                    aria-label="Decrease"
                    className="rounded-md border p-1 hover:bg-muted"
                    onClick={() => setLines(setQuantity(lines, line.productId, line.quantity - 1))}
                  >
                    <Minus size={14} />
                  </button>
                  <input
                    aria-label="Quantity"
                    inputMode="decimal"
                    className="h-7 w-12 rounded-md border bg-background text-center text-sm"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines(setQuantity(lines, line.productId, Number(e.target.value)))
                    }
                  />
                  <button
                    aria-label="Increase"
                    className="rounded-md border p-1 hover:bg-muted disabled:opacity-40"
                    disabled={line.quantity >= line.maxQuantity}
                    onClick={() => setLines(setQuantity(lines, line.productId, line.quantity + 1))}
                  >
                    <Plus size={14} />
                  </button>
                </span>
                <span className="w-20 text-right text-sm font-medium tabular-nums">
                  {formatKes(lineTotal(line))}
                </span>
                <button
                  aria-label={`Remove ${line.name}`}
                  className="text-muted-foreground hover:text-rose-600"
                  onClick={() => setLines(setQuantity(lines, line.productId, 0))}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="space-y-3 border-t p-4 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Subtotal</span>
            <span className="tabular-nums">{formatKes(subtotal)}</span>
          </div>
          {showDiscount || discountValue > 0 ? (
            <label className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Discount (KES)</span>
              <Input
                autoFocus={showDiscount}
                inputMode="decimal"
                type="number"
                min="0"
                step="0.01"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="h-8 w-28 text-right"
                placeholder="0"
              />
            </label>
          ) : (
            lines.length > 0 && (
              <button
                className="text-xs font-medium text-primary hover:underline"
                onClick={() => setShowDiscount(true)}
              >
                Add a discount
              </button>
            )
          )}
          {amounts.discountTooLarge && (
            <p className="text-xs text-rose-600">The discount is more than the subtotal.</p>
          )}
          {vat.registered && !vat.inclusive && amounts.tax > 0 && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">VAT {vat.rate}%</span>
              <span className="tabular-nums">{formatKes(amounts.tax)}</span>
            </div>
          )}
          <div className="flex justify-between border-t pt-3 text-base font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{formatKes(total)}</span>
          </div>
          {vat.registered && vat.inclusive && amounts.tax > 0 && (
            <p className="-mt-1 text-right text-xs text-muted-foreground">
              Includes VAT {vat.rate}%: {formatKes(amounts.tax)}
            </p>
          )}

          {customer && hasCredit && !blocked && total > 0 && (
            <div className="space-y-2 border-t pt-3">
              <label className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <CreditCard size={15} /> On credit
                </span>
                <Input
                  inputMode="decimal"
                  type="number"
                  min="0"
                  max={maxCredit}
                  step="0.01"
                  value={credit}
                  onChange={(e) => setCredit(e.target.value)}
                  className="h-9 w-32 text-right"
                  placeholder="0"
                />
              </label>
              <button
                className="text-xs font-medium text-primary hover:underline disabled:opacity-40"
                disabled={maxCredit <= 0}
                onClick={() => setCredit(String(maxCredit))}
              >
                Put {formatKes(maxCredit)} on credit
              </button>
              {creditValue > available && (
                <p className="text-xs text-rose-600">
                  That is more than the {formatKes(available)} available.
                </p>
              )}
              {creditValue > total && (
                <p className="text-xs text-rose-600">Credit is more than the sale total.</p>
              )}
            </div>
          )}

          <div className="space-y-2 border-t pt-3">
            {showSplitPayments ? (
              // Split payments UI
              <>
                <div className="flex items-center justify-between">
                  <span className="font-medium">Split payments</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowSplitPayments(false)}
                  >
                    Back to single payment
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Total: {formatKes(total)}{" "}
                  {creditValue > 0 ? `· Credit: {formatKes(creditValue)}` : ""} · Remaining:{" "}
                  {formatKes(remainingToPay)}
                </p>
                <ul className="divide-y max-h-40 overflow-y-auto">
                  {payments.map((payment, index) => (
                    <li key={index} className="flex items-center justify-between gap-3 p-3 text-sm">
                      <span className="flex items-center gap-2">
                        <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5 text-xs font-medium">
                          {payment.method.toUpperCase()}
                        </span>
                        <span className="font-medium">{formatKes(payment.amount)}</span>
                        {payment.reference && (
                          <span className="text-xs text-muted-foreground">{payment.reference}</span>
                        )}
                      </span>
                      <button
                        onClick={() => setPayments(payments.filter((_, i) => i !== index))}
                        className="text-rose-600 hover:text-rose-700"
                        aria-label="Remove payment"
                      >
                        <X size={14} />
                      </button>
                    </li>
                  ))}
                  {payments.length === 0 && (
                    <li className="p-4 text-center text-sm text-muted-foreground">
                      No payments added yet
                    </li>
                  )}
                </ul>
                <div className="space-y-2">
                  <label className="flex items-center gap-2">
                    <Select
                      value={payments[payments.length - 1]?.method ?? "cash"}
                      onValueChange={(v) => {}}
                    >
                      <SelectTrigger className="w-36">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cash">Cash</SelectItem>
                        <SelectItem value="mpesa">M-Pesa</SelectItem>
                        <SelectItem value="card">Card</SelectItem>
                        <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                        {creditValue > 0 ? null : <SelectItem value="credit">Credit</SelectItem>}
                      </SelectContent>
                    </Select>
                    <Input
                      inputMode="decimal"
                      type="number"
                      min="0.01"
                      max={remainingToPay}
                      step="0.01"
                      placeholder="Amount"
                      className="h-9 w-28 text-right"
                      onChange={(e) => {
                        const amount = Number(e.target.value) || 0;
                        if (amount > 0 && amount <= remainingToPay) {
                          const method = payments[payments.length - 1]?.method ?? "cash";
                          setPayments([...payments, { method: method as PaymentMethod, amount }]);
                        }
                      }}
                    />
                  </label>
                  {payments.length > 0 && remainingToPay > 0.01 && (
                    <p className="text-xs text-amber-600">Remaining: {formatKes(remainingToPay)}</p>
                  )}
                </div>
              </>
            ) : (
              // Single payment UI (cash + credit)
              <>
                <label className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Banknote size={15} /> Cash received
                  </span>
                  <Input
                    inputMode="decimal"
                    type="number"
                    min="0"
                    step="0.01"
                    value={tendered}
                    onChange={(e) => setTendered(e.target.value)}
                    className="h-9 w-32 text-right"
                    placeholder="0"
                  />
                </label>
                {due > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {quickCashOptions(due).map((amount) => (
                      <button
                        key={amount}
                        onClick={() => setTendered(String(amount))}
                        className="rounded-full border px-3 py-1 text-xs font-medium hover:bg-muted"
                      >
                        {amount === due ? "Exact" : amount.toLocaleString("en-KE")}
                      </button>
                    ))}
                  </div>
                )}
                {creditValue > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Cash due now</span>
                    <span className="font-medium tabular-nums">{formatKes(due)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Change</span>
                  <span className="font-medium tabular-nums">{formatKes(change)}</span>
                </div>
                {total > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      setShowSplitPayments(true);
                      setPayments([]);
                    }}
                  >
                    Split payment (M-Pesa, Card, Bank Transfer)
                  </Button>
                )}
              </>
            )}
          </div>

          <Button
            className="h-12 w-full text-base"
            disabled={!ready}
            onClick={() => void complete()}
          >
            {saving && <LoaderCircle className="animate-spin" />} Complete sale · {formatKes(total)}
          </Button>
          {lines.length > 0 && (
            <button
              className="w-full text-xs text-muted-foreground hover:text-foreground"
              onClick={reset}
            >
              Clear cart
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
