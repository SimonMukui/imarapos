import { useState } from "react";
import { Info, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BusinessSettings } from "@/api/functions";
import { formatKes } from "@/lib/format";
import { saleAmounts } from "@/lib/tax";

export type SettingsValues = {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  kraPin: string | null;
  receiptFooter: string | null;
  vatRegistered: boolean;
  vatRate: number;
  pricesIncludeVat: boolean;
  maxDiscountPct: number;
};

type Props = {
  settings: BusinessSettings;
  requireShift: boolean;
  saving: boolean;
  onSave: (values: SettingsValues) => void;
  onToggleRequire: (value: boolean) => void;
};

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
      <h2 className="font-semibold">{title}</h2>
      {hint && <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function Settings({ settings: s, requireShift, saving, onSave, onToggleRequire }: Props) {
  const [registered, setRegistered] = useState(s.vat_registered);
  const [rate, setRate] = useState(String(s.vat_rate));
  const [inclusive, setInclusive] = useState(s.prices_include_vat);
  const rateValue = Number(rate);
  const rateValid = Number.isFinite(rateValue) && rateValue >= 0 && rateValue <= 100;
  const example = saleAmounts([{ unitPrice: 1000, quantity: 1 }], 0, {
    registered,
    rate: rateValid ? rateValue : 0,
    inclusive,
  });

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rateValid) return;
    const f = new FormData(event.currentTarget);
    const text = (key: string) => String(f.get(key) ?? "").trim() || null;
    const maxDiscountPct = Number(f.get("maxDiscountPct") ?? "0");
    onSave({
      name: String(f.get("name") ?? "").trim(),
      phone: text("phone"),
      email: text("email"),
      address: text("address"),
      kraPin: text("kraPin"),
      receiptFooter: text("footer"),
      vatRegistered: registered,
      vatRate: rateValue,
      pricesIncludeVat: inclusive,
      maxDiscountPct: Number.isFinite(maxDiscountPct) ? maxDiscountPct : 0,
    });
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Your business details, receipts and VAT. Only owners can change these.
        </p>
      </div>

      <Section
        title="Business profile"
        hint="Shown at the top of every receipt and purchase order."
      >
        <Field label="Business name">
          <Input name="name" required maxLength={120} defaultValue={s.name} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone">
            <Input
              name="phone"
              type="tel"
              maxLength={40}
              defaultValue={s.phone ?? ""}
              placeholder="0712 345 678"
            />
          </Field>
          <Field label="Email">
            <Input name="email" type="email" maxLength={160} defaultValue={s.email ?? ""} />
          </Field>
        </div>
        <Field label="Address">
          <Input
            name="address"
            maxLength={300}
            defaultValue={s.address ?? ""}
            placeholder="Street, building, town"
          />
        </Field>
        <Field label="KRA PIN" hint="Printed on receipts. Leave blank if you do not have one.">
          <Input
            name="kraPin"
            maxLength={15}
            defaultValue={s.kra_pin ?? ""}
            placeholder="A123456789B"
            className="uppercase"
          />
        </Field>
      </Section>

      <Section title="Receipts">
        <Field
          label="Receipt footer"
          hint="A short thank-you or policy line, e.g. “Goods once sold are not returnable.”"
        >
          <Input
            name="footer"
            maxLength={200}
            defaultValue={s.receipt_footer ?? ""}
            placeholder="Thank you for shopping with us!"
          />
        </Field>
      </Section>

      <Section title="Cash handling">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={requireShift}
            onChange={(e) => onToggleRequire(e.target.checked)}
            className="mt-0.5 size-4 accent-emerald-700"
          />
          <span>
            <span className="block text-sm font-medium">
              Require an open shift to sell or handle cash
            </span>
            <span className="text-xs text-muted-foreground">
              Sales, cash refunds and cash repayments are blocked until the person opens a shift, so
              every cash movement is tied to a drawer count. This switch applies immediately,
              without pressing Save.
            </span>
          </span>
        </label>
        <Field
          label="Max cashier discount (%)"
          hint="Maximum discount percentage a cashier can apply to a sale. Set to 0 to disable discounts for cashiers. Managers and owners are not limited."
        >
          <Input
            name="maxDiscountPct"
            type="number"
            min="0"
            max="100"
            step="0.01"
            defaultValue={String((s as BusinessSettings).max_discount_pct ?? 0)}
            className="w-32"
          />
        </Field>
      </Section>

      <Section title="VAT" hint="Turn this on only if your business is registered for VAT.">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={registered}
            onChange={(e) => setRegistered(e.target.checked)}
            className="mt-0.5 size-4 accent-emerald-700"
          />
          <span>
            <span className="block text-sm font-medium">My business is VAT registered</span>
            <span className="text-xs text-muted-foreground">
              VAT is then worked out on every sale, shown on receipts, and left out of your revenue
              in reports.
            </span>
          </span>
        </label>
        {registered && (
          <>
            <Field label="VAT rate (%)">
              <Input
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                className="w-32"
              />
            </Field>
            {!rateValid && <p className="text-xs text-rose-600">Enter a rate between 0 and 100.</p>}
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">How are your selling prices set?</legend>
              {[
                [
                  true,
                  "Prices already include VAT",
                  "The customer pays the price shown. VAT is the part of it that belongs to the taxman.",
                ],
                [false, "Prices exclude VAT", "VAT is added on top of the price at checkout."],
              ].map(([value, title, text]) => (
                <label
                  key={String(value)}
                  className="flex items-start gap-3 rounded-xl border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
                >
                  <input
                    type="radio"
                    name="inclusive"
                    checked={inclusive === value}
                    onChange={() => setInclusive(value as boolean)}
                    className="mt-0.5 accent-emerald-700"
                  />
                  <span>
                    <span className="block font-medium">{String(title)}</span>
                    <span className="text-xs text-muted-foreground">{String(text)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="rounded-xl bg-muted/50 p-4 text-sm">
              <p className="font-medium">Example: an item priced {formatKes(1000)}</p>
              <p className="mt-1 text-muted-foreground">
                Customer pays{" "}
                <span className="font-medium text-foreground">{formatKes(example.total)}</span>, of
                which VAT is{" "}
                <span className="font-medium text-foreground">{formatKes(example.tax)}</span>.
              </p>
            </div>
            <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <Info size={18} className="mt-0.5 shrink-0" />
              <p>
                After you turn VAT on, set each product to standard rated, zero rated or exempt when
                you edit it. New products default to standard rated. These receipts are not
                KRA-approved tax invoices. If your business must issue eTIMS invoices, confirm the
                requirements with KRA or your accountant before relying on them.
              </p>
            </div>
          </>
        )}
      </Section>

      <div className="flex justify-end">
        <Button type="submit" disabled={saving || !rateValid}>
          {saving && <LoaderCircle className="animate-spin" />} Save settings
        </Button>
      </div>
    </form>
  );
}
