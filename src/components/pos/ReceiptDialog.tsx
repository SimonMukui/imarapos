import { useState } from "react";
import { LoaderCircle, MessageCircle, Printer, Undo2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Receipt } from "@/api/functions";
import { formatKes, formatQuantity } from "@/lib/format";
import { Modal } from "./Forms";

type Props = {
  receipt: Receipt;
  canRefund: boolean;
  canVoid: boolean;
  saving: boolean;
  onRefund: (items: { saleItemId: string; quantity: number }[], reason: string) => void;
  onVoid: (saleId: string, reason: string) => void;
  onClose: () => void;
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" });

/** One line describing VAT on a receipt, empty when the sale carried none. */
function vatLine(r: Receipt): string {
  const { tax_total, vat_rate, vat_inclusive } = r.sale;
  if (vat_rate === null || tax_total <= 0) return "";
  return `${vat_inclusive ? "Includes VAT" : "VAT"} ${vat_rate}%: ${formatKes(tax_total)}`;
}

export function receiptText(r: Receipt): string {
  const lines = r.items.map(
    (i) => `${formatQuantity(i.quantity)} x ${i.name}  ${formatKes(i.line_total)}`,
  );
  return [
    r.business.name,
    r.business.address ?? "",
    r.business.phone ? `Tel ${r.business.phone}` : "",
    r.business.kra_pin ? `PIN ${r.business.kra_pin}` : "",
    `Receipt ${r.sale.receipt_no ?? ""}`,
    when(r.sale.created_at),
    "",
    ...lines,
    "",
    r.sale.discount_total > 0 ? `Discount: ${formatKes(r.sale.discount_total)}` : "",
    vatLine(r),
    `TOTAL: ${formatKes(r.sale.total)}`,
    r.sale.credit_outstanding > 0
      ? `Balance due${r.sale.due_date ? ` by ${r.sale.due_date}` : ""}: ${formatKes(r.sale.credit_outstanding)}`
      : "",
    "",
    r.business.footer ?? "Thank you for shopping with us.",
  ]
    .filter((line, index, all) => line !== "" || all[index - 1] !== "")
    .join("\n");
}

export function ReceiptDialog({
  receipt: r,
  canRefund,
  canVoid,
  saving,
  onRefund,
  onVoid,
  onClose,
}: Props) {
  const [refunding, setRefunding] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [voidReason, setVoidReason] = useState("");
  const refundable =
    r.sale.status === "completed" && r.items.some((i) => i.quantity - i.returned_quantity > 0);
  const voidable =
    canVoid && (r.sale.status === "completed" || r.sale.status === "pending_payment");

  const submitRefund = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "").trim();
    const items = r.items
      .map((i) => ({ saleItemId: i.id, quantity: Number(quantities[i.id] ?? 0) }))
      .filter((i) => i.quantity > 0);
    if (items.length) onRefund(items, reason);
  };

  const submitVoid = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("voidReason") ?? "").trim();
    if (reason) onVoid(r.sale.id, reason);
  };

  return (
    <Modal title={refunding ? "Return items" : voiding ? "Void sale" : "Receipt"} onClose={onClose}>
      {refunding ? (
        <form onSubmit={submitRefund} className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Enter how many of each item are being returned. Stock is added back and the refund is
            paid out in cash.
          </p>
          <ul className="divide-y rounded-xl border">
            {r.items.map((i) => {
              const left = i.quantity - i.returned_quantity;
              return (
                <li key={i.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                  <span>
                    <span className="block font-medium">{i.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatQuantity(left)} of {formatQuantity(i.quantity)} returnable
                    </span>
                  </span>
                  <Input
                    type="number"
                    min="0"
                    max={left}
                    step="any"
                    disabled={left <= 0}
                    value={quantities[i.id] ?? ""}
                    onChange={(e) => setQuantities({ ...quantities, [i.id]: e.target.value })}
                    className="h-9 w-24 text-right"
                    placeholder="0"
                  />
                </li>
              );
            })}
          </ul>
          <Input name="reason" maxLength={200} placeholder="Reason (optional)" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRefunding(false)}>
              Back
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <LoaderCircle className="animate-spin" />} Refund
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="receipt-print mx-auto w-full max-w-[22rem] rounded-xl border bg-white p-5 font-mono text-[13px] leading-relaxed text-black">
            <div className="text-center">
              <p className="text-base font-bold">{r.business.name}</p>
              {r.business.address && <p>{r.business.address}</p>}
              {r.business.phone && <p>Tel {r.business.phone}</p>}
              {r.business.kra_pin && <p>PIN {r.business.kra_pin}</p>}
              <p>Receipt {r.sale.receipt_no}</p>
              <p>{when(r.sale.created_at)}</p>
              {r.customer && <p>Customer: {r.customer}</p>}
              {r.sale.salesperson && <p>Served by {r.sale.salesperson}</p>}
              {r.sale.status !== "completed" && (
                <p className="mt-1 font-bold uppercase">{r.sale.status}</p>
              )}
            </div>
            <hr className="my-3 border-dashed border-black/40" />
            {r.items.map((i) => (
              <div key={i.id} className="mb-1.5">
                <div className="flex justify-between gap-2">
                  <span>{i.name}</span>
                  <span>{formatKes(i.line_total)}</span>
                </div>
                <div className="text-black/60">
                  {formatQuantity(i.quantity)} x {formatKes(i.unit_price)}
                  {i.discount > 0 ? ` (-${formatKes(i.discount)})` : ""}
                  {i.returned_quantity > 0
                    ? ` · ${formatQuantity(i.returned_quantity)} returned`
                    : ""}
                </div>
              </div>
            ))}
            <hr className="my-3 border-dashed border-black/40" />
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>{formatKes(r.sale.subtotal)}</span>
            </div>
            {r.sale.discount_total > 0 && (
              <div className="flex justify-between">
                <span>Discount</span>
                <span>-{formatKes(r.sale.discount_total)}</span>
              </div>
            )}
            {r.sale.vat_rate !== null && r.sale.vat_inclusive === false && r.sale.tax_total > 0 && (
              <div className="flex justify-between">
                <span>VAT {r.sale.vat_rate}%</span>
                <span>+{formatKes(r.sale.tax_total)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold">
              <span>TOTAL</span>
              <span>{formatKes(r.sale.total)}</span>
            </div>
            {r.sale.vat_rate !== null && r.sale.vat_inclusive && r.sale.tax_total > 0 && (
              <div className="flex justify-between text-black/70">
                <span>Includes VAT {r.sale.vat_rate}%</span>
                <span>{formatKes(r.sale.tax_total)}</span>
              </div>
            )}
            {r.payments.map((payment, index) => (
              <div key={index}>
                <div className="flex justify-between">
                  <span>
                    {payment.method === "cash"
                      ? "Cash"
                      : payment.method === "credit"
                        ? "On credit"
                        : payment.method}
                  </span>
                  <span>
                    {formatKes(
                      payment.method === "cash"
                        ? (payment.tendered ?? payment.amount)
                        : payment.amount,
                    )}
                  </span>
                </div>
                {payment.change_given > 0 && (
                  <div className="flex justify-between">
                    <span>Change</span>
                    <span>{formatKes(payment.change_given)}</span>
                  </div>
                )}
              </div>
            ))}
            {r.sale.credit_outstanding > 0 && (
              <div className="mt-1 flex justify-between font-bold">
                <span>Balance due{r.sale.due_date ? ` by ${r.sale.due_date}` : ""}</span>
                <span>{formatKes(r.sale.credit_outstanding)}</span>
              </div>
            )}
            {r.refunded > 0 && (
              <div className="mt-1 flex justify-between font-bold">
                <span>
                  Refunded
                  {r.refunded_credit > 0 ? ` (${formatKes(r.refunded_credit)} off balance)` : ""}
                </span>
                <span>-{formatKes(r.refunded)}</span>
              </div>
            )}
            <p className="mt-4 text-center">{r.business.footer ?? "Thank you!"}</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            {canRefund && refundable && (
              <Button variant="outline" onClick={() => setRefunding(true)}>
                <Undo2 /> Return items
              </Button>
            )}
            {voidable && !refunding && !voiding && (
              <Button variant="outline" onClick={() => setVoiding(true)}>
                <XCircle /> Void sale
              </Button>
            )}
            <Button variant="outline" asChild>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(receiptText(r))}`}
                target="_blank"
                rel="noreferrer"
              >
                <MessageCircle /> WhatsApp
              </a>
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              <Printer /> Print
            </Button>
            <Button onClick={onClose}>Done</Button>
          </div>
          {voiding && (
            <form onSubmit={submitVoid} className="space-y-4">
              <p className="text-sm text-rose-600 font-medium">
                Voiding a sale cancels it entirely: inventory is restored, credit is reversed, and
                payments are marked cancelled. This cannot be undone.
              </p>
              <Input
                name="voidReason"
                maxLength={200}
                placeholder="Reason for void (required)"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                required
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setVoiding(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving || !voidReason.trim()}>
                  {saving && <LoaderCircle className="animate-spin" />} Void sale
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </Modal>
  );
}
