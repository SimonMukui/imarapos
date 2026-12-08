# KiooPOS

A multi-tenant POS and business-management app for SMEs in Kenya: inventory, suppliers, sales, customers, payments and reporting, with row-level data isolation per business.

**Stack:** TanStack Start (React 19, Vite, Nitro) · Neon Postgres + Neon Auth (managed Better Auth) · Tailwind 4 + shadcn/ui · Vercel.

> **Naming:** the product is called **KiooPOS**. Some infrastructure still carries the earlier project name `imarapos` (GitHub repository, Vercel project and URL, Neon project, database and role names). These are internal and unchanged on purpose, because renaming them would break sign-in and database access.

## Status

Done: sign-in and password reset, business setup, roles, team invites, inventory (products, categories, stock adjustments with history, edit/archive), suppliers, cash and credit sales with receipts and refunds, customers with credit accounts and statements, expenses, reports and stock analytics, purchase orders with stock receiving, cashier shifts and cash drawer, business settings and VAT.
Next: M-Pesa and payments, product images, PWA/offline. See `roadmap.md`.

## How it works

- The browser never talks to the database. Server functions in `src/api/functions.ts` verify the caller's Neon Auth JWT (`src/server/verify-token.ts`), then run in one transaction as the restricted `imarapos_app` role (`src/server/db.ts`).
- Every transaction sets `app.user_id` and `app.business_id`. Postgres row-level security uses them to isolate each business and to enforce roles (`owner`, `manager`, `cashier`), so a missed filter in code cannot leak or modify another business's data.
- Business rules that must be atomic live in SQL functions (`create_business`, `complete_sale`, `refund_sale`, `record_credit_payment`, `set_credit_terms`, `create_purchase_order`, `receive_purchase_order`, `open_shift`, `close_shift`, `add_product_with_stock`, `adjust_inventory`, `update_product`, `accept_invite`, `update_member`, `list_team`).

## Environments

| Vercel env | Git branch                          | Neon branch  |
| ---------- | ----------------------------------- | ------------ |
| Production | `main`                              | `production` |
| Preview    | `neon-migration` and other branches | `dev`        |

Push every change to both `neon-migration` and `main` once it is verified.

## Environment variables

See `.env.example`. `NEON_AUTH_URL` and `DATABASE_URL` are server-only. `VITE_NEON_AUTH_URL` is baked into the client at build time, so redeploy after changing it. Use the pooled connection string for the `imarapos_app` role, never the owner role.

## Database migrations

Plain SQL in `db/migrations/`, applied in order to the `dev` branch first, then `production`. Neon Auth must be enabled on the branch first because tables reference `neon_auth."user"`.

## Develop

```bash
npm install
cp .env.example .env   # fill in the dev branch values
npm run dev
npm run lint && npx tsc --noEmit && npx vitest run
```

## Costs and permissions

Cost prices are only sent to owners and managers; cashiers never receive them. Receiving stock on a purchase order sets each product's cost to the weighted average of the stock on hand and the delivery.

## VAT

Optional per business (Settings, owner only): registered or not, rate, and whether prices include VAT. VAT applies to standard-rated products only, after the sale-level discount is spread across lines. The browser (`src/lib/tax.ts`) and the database (`complete_sale`) use the same exact cent arithmetic and the same worked test cases, so the till total always equals the charged total. Each sale stores the VAT rate and mode it was made under. Reports show revenue excluding VAT and VAT separately. Receipts are not KRA-approved eTIMS invoices.

## Shifts and cash

A database trigger stamps each sale, cash refund and cash repayment with the user's open shift. Expected drawer cash = opening float + cash sales + cash repayments + cash in - cash out - cash refunds. Owners can require a shift before any cash handling.

## Reports

Reports attribute each sale to the Nairobi calendar day it was made. Revenue is net of refunds; cost of goods is net of returns; net profit subtracts recorded expenses. Reports and expenses are owner/manager only because they expose cost prices.

## Security notes

- Never commit `.env`. Rotate database passwords if they are shared.
- Cashiers can read data but cannot change products, stock, suppliers or team (enforced in the database as well as the UI).
- Payments must never be marked confirmed without a payment time; provider callbacks will be the only path to `confirmed` for M-Pesa.
