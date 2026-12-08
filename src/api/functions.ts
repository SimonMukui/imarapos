import { createServerFn } from "@tanstack/react-start";
import type { PoolClient } from "@neondatabase/serverless";
import { z } from "zod";
import { requireRole, withDb, type Role } from "@/server/db";
import { hashInviteToken, newInviteToken } from "@/server/invite";
import { userIdFromToken } from "@/server/verify-token";

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const uuid = z.string().uuid();
const base = { token: z.string().min(10) };
const inBusiness = { ...base, businessId: uuid };
const MANAGERS: readonly Role[] = ["owner", "manager"];
const ANYONE: readonly Role[] = ["owner", "manager", "cashier"];

function friendly(error: unknown): string {
  const e = error as { code?: string; message?: string; constraint?: string };
  if (e.code === "23505") {
    if (e.constraint?.includes("sku")) return "That SKU is already in use.";
    if (e.constraint?.includes("barcode")) return "That barcode is already in use.";
    return "That already exists.";
  }
  if (e.code === "23503")
    return "This is still linked to products or orders, so it can’t be deleted.";
  if (e.code === "42501") return "You do not have permission to do that.";
  if (e.code === "23514") return "One of the values is not allowed (check prices and quantities).";
  if (e.code === "P0001" || e.message?.startsWith("You do not have"))
    return e.message ?? "Request failed.";
  if (e.message === "Invalid session." || /JWT|JWS|signature|exp/.test(e.message ?? ""))
    return "Your session has expired. Please sign in again.";
  console.error(error);
  return "Something went wrong. Please try again.";
}

async function run<T>(
  token: string,
  businessId: string | null,
  roles: readonly Role[] | null,
  fn: (db: PoolClient, userId: string) => Promise<T>,
): Promise<Result<T>> {
  try {
    const userId = await userIdFromToken(token);
    const data = await withDb(userId, businessId, async (db) => {
      if (roles) await requireRole(db, [...roles]);
      return fn(db, userId);
    });
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: friendly(error) };
  }
}

const notFound = (what: string) =>
  Object.assign(new Error(`${what} not found.`), { code: "P0001" });

export const listBusinesses = createServerFn({ method: "POST" })
  .validator(z.object(base))
  .handler(({ data }) =>
    run(
      data.token,
      null,
      null,
      async (db) =>
        (await db.query("SELECT id, name, currency FROM businesses ORDER BY created_at")).rows as {
          id: string;
          name: string;
          currency: string;
        }[],
    ),
  );

export const createBusiness = createServerFn({ method: "POST" })
  .validator(z.object({ ...base, name: z.string().trim().min(1).max(120) }))
  .handler(({ data }) =>
    run(data.token, null, null, async (db) => {
      const created = await db.query<{ id: string }>("SELECT create_business($1) AS id", [
        data.name,
      ]);
      return (
        await db.query("SELECT id, name, currency FROM businesses WHERE id = $1", [
          created.rows[0]!.id,
        ])
      ).rows[0] as { id: string; name: string; currency: string };
    }),
  );

export type ProductRow = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  category_id: string | null;
  supplier_id: string | null;
  cost_price: number | null;
  selling_price: number;
  low_stock_threshold: number;
  active: boolean;
  tax_class: "standard" | "zero_rated" | "exempt";
  quantity_on_hand: number | null;
};
export type BusinessSettings = {
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  kra_pin: string | null;
  receipt_footer: string | null;
  vat_registered: boolean;
  vat_rate: number;
  prices_include_vat: boolean;
  max_discount_pct: number;
};
export type SupplierRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  product_count: number;
};

export const loadBusinessData = createServerFn({ method: "POST" })
  .validator(z.object(inBusiness))
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      const products = await db.query(
        `SELECT p.id, p.name, p.sku, p.barcode, p.category_id, p.supplier_id, CASE WHEN app_role() IN ('owner', 'manager') THEN p.cost_price::float8 END AS cost_price, p.selling_price::float8 AS selling_price,
                p.low_stock_threshold::float8 AS low_stock_threshold, p.active, p.tax_class, i.quantity_on_hand::float8 AS quantity_on_hand
           FROM products p LEFT JOIN inventory i ON i.product_id = p.id AND i.business_id = p.business_id
          ORDER BY p.active DESC, p.name`,
      );
      const categories = await db.query("SELECT id, name FROM categories ORDER BY name");
      const suppliers = await db.query(
        `SELECT s.id, s.name, s.phone, s.email, s.address, s.notes,
                (SELECT count(*)::int FROM products p WHERE p.supplier_id = s.id) AS product_count
           FROM suppliers s ORDER BY s.name`,
      );
      const role = (await db.query("SELECT app_role() AS role")).rows[0].role as Role;
      const sales = await db.query(
        `SELECT (SELECT count(*)::int FROM sales WHERE status IN ('completed', 'refunded')) AS count,
                (SELECT COALESCE(sum(CASE WHEN s.total = 0 THEN 0
                          ELSE (s.total - s.tax_total) * (s.total - COALESCE(r.refunded, 0)) / s.total END), 0)
                   FROM sales s LEFT JOIN (SELECT sale_id, sum(amount) AS refunded FROM refunds GROUP BY sale_id) r ON r.sale_id = s.id
                  WHERE s.status IN ('completed', 'refunded'))::float8 AS revenue`,
      );
      const customers = await db.query("SELECT count(*)::int AS count FROM customers");
      const trend = await db.query(
        `SELECT to_char((created_at AT TIME ZONE 'Africa/Nairobi')::date, 'YYYY-MM-DD') AS bucket,
                (count(*) FILTER (WHERE status = 'completed'))::int AS sales,
                sum(CASE WHEN total = 0 THEN 0 ELSE (total - tax_total) * (total - COALESCE((SELECT sum(amount) FROM refunds r WHERE r.sale_id = sales.id), 0)) / total END)::float8 AS revenue
           FROM sales
          WHERE status IN ('completed', 'refunded') AND created_at >= now() - interval '15 days'
          GROUP BY 1 ORDER BY 1`,
      );
      const settings = await db.query(
        `SELECT name, phone, email, address, kra_pin, receipt_footer, vat_registered,
                vat_rate::float8 AS vat_rate, prices_include_vat, max_discount_pct::float8 AS max_discount_pct
           FROM businesses WHERE id = app_business()`,
      );
      const shiftInfo = await db.query(
        `SELECT (SELECT require_shift FROM businesses WHERE id = app_business()) AS require_shift,
                (SELECT row_to_json(x) FROM (SELECT id, opened_at FROM shifts WHERE cashier_id = app_user() AND status = 'open' LIMIT 1) x) AS open_shift`,
      );
      const credit = await db.query(
        `SELECT COALESCE((SELECT sum(balance) FROM credit_accounts), 0)::float8 AS outstanding,
                COALESCE((SELECT sum(credit_outstanding) FROM sales WHERE credit_outstanding > 0 AND due_date < current_date), 0)::float8 AS overdue`,
      );
      return {
        role,
        products: products.rows as ProductRow[],
        categories: categories.rows as { id: string; name: string }[],
        suppliers: suppliers.rows as SupplierRow[],
        salesCount: sales.rows[0].count as number,
        revenue: sales.rows[0].revenue as number,
        customersCount: customers.rows[0].count as number,
        creditOutstanding: credit.rows[0].outstanding as number,
        creditOverdue: credit.rows[0].overdue as number,
        settings: settings.rows[0] as BusinessSettings,
        requireShift: shiftInfo.rows[0].require_shift as boolean,
        openShift: shiftInfo.rows[0].open_shift as { id: string; opened_at: string } | null,
        trend: trend.rows.map((row) => ({
          bucket: row.bucket as string,
          sales: row.sales as number,
          revenue: row.revenue as number,
          profit: 0,
        })),
      };
    }),
  );

export const createCategory = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, name: z.string().trim().min(1).max(80) }))
  .handler(({ data }) =>
    run(
      data.token,
      data.businessId,
      MANAGERS,
      async (db) =>
        (
          await db.query(
            "INSERT INTO categories (business_id, name) VALUES (app_business(), $1) RETURNING id, name",
            [data.name],
          )
        ).rows[0] as { id: string; name: string },
    ),
  );

const productFields = {
  name: z.string().trim().min(1).max(160),
  sku: z.string().trim().min(1).max(64),
  barcode: z.string().trim().max(64).nullable(),
  categoryId: uuid.nullable(),
  supplierId: uuid.nullable(),
  costPrice: z.number().finite().min(0),
  sellingPrice: z.number().finite().min(0),
  lowStockThreshold: z.number().finite().min(0),
  taxClass: z.enum(["standard", "zero_rated", "exempt"]),
};

export const createProduct = createServerFn({ method: "POST" })
  .validator(
    z.object({ ...inBusiness, ...productFields, initialStock: z.number().finite().min(0) }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const id = (
        await db.query("SELECT add_product_with_stock($1,$2,$3,$4,$5,$6,$7,$8) AS id", [
          data.name,
          data.sku,
          data.barcode,
          data.categoryId,
          data.costPrice,
          data.sellingPrice,
          data.lowStockThreshold,
          data.initialStock,
        ])
      ).rows[0].id as string;
      await db.query("UPDATE products SET supplier_id = $2, tax_class = $3 WHERE id = $1", [
        id,
        data.supplierId,
        data.taxClass,
      ]);
      return id;
    }),
  );

export const updateProduct = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, ...productFields, productId: uuid, active: z.boolean() }))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      await db.query("SELECT update_product($1,$2,$3,$4,$5,$6,$7,$8,$9)", [
        data.productId,
        data.name,
        data.sku,
        data.barcode,
        data.categoryId,
        data.costPrice,
        data.sellingPrice,
        data.lowStockThreshold,
        data.active,
      ]);
      await db.query("UPDATE products SET supplier_id = $2, tax_class = $3 WHERE id = $1", [
        data.productId,
        data.supplierId,
        data.taxClass,
      ]);
      return true as const;
    }),
  );

export const adjustStock = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      productId: uuid,
      delta: z
        .number()
        .finite()
        .refine((n) => n !== 0),
      note: z.string().trim().max(200).optional(),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) =>
      Number(
        (
          await db.query("SELECT adjust_inventory($1, $2, 'adjustment', $3) AS qty", [
            data.productId,
            data.delta,
            data.note ?? null,
          ])
        ).rows[0].qty,
      ),
    ),
  );

const supplierFields = {
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(40).nullable(),
  email: z.string().trim().max(160).nullable(),
  address: z.string().trim().max(300).nullable(),
  notes: z.string().trim().max(500).nullable(),
};

export const createSupplier = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, ...supplierFields }))
  .handler(({ data }) =>
    run(
      data.token,
      data.businessId,
      MANAGERS,
      async (db) =>
        (
          await db.query(
            "INSERT INTO suppliers (business_id, name, phone, email, address, notes) VALUES (app_business(), $1, $2, $3, $4, $5) RETURNING id",
            [data.name, data.phone, data.email, data.address, data.notes],
          )
        ).rows[0].id as string,
    ),
  );

export const updateSupplier = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, supplierId: uuid, ...supplierFields }))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const result = await db.query(
        "UPDATE suppliers SET name = $2, phone = $3, email = $4, address = $5, notes = $6 WHERE id = $1",
        [data.supplierId, data.name, data.phone, data.email, data.address, data.notes],
      );
      if (!result.rowCount) throw notFound("Supplier");
      return true as const;
    }),
  );

export const deleteSupplier = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, supplierId: uuid }))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const result = await db.query("DELETE FROM suppliers WHERE id = $1", [data.supplierId]);
      if (!result.rowCount) throw notFound("Supplier");
      return true as const;
    }),
  );

// ---- Team and invites -------------------------------------------------------------------------

const OWNER_ONLY: readonly Role[] = ["owner"];
const inviteToken = z.string().min(20).max(100);
const invalidInvite = () =>
  Object.assign(new Error("This invite is invalid or has expired"), { code: "P0001" });

export type TeamMember = {
  user_id: string;
  name: string | null;
  email: string;
  role: Role;
  active: boolean;
  joined_at: string;
};
export type PendingInvite = { id: string; email: string; role: Role; expires_at: string };

export const loadTeam = createServerFn({ method: "POST" })
  .validator(z.object(inBusiness))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db, userId) => {
      const members = (
        await db.query("SELECT user_id, name, email, role, active, joined_at FROM list_team()")
      ).rows as TeamMember[];
      const invites = (
        await db.query(
          "SELECT id, email, role, expires_at FROM business_invites WHERE accepted_at IS NULL AND expires_at > now() ORDER BY created_at DESC",
        )
      ).rows as PendingInvite[];
      return { members, invites, me: userId };
    }),
  );

export const createInvite = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      email: z.string().trim().toLowerCase().email().max(160),
      role: z.enum(["manager", "cashier"]),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, OWNER_ONLY, async (db) => {
      const existing = await db.query(
        "SELECT 1 FROM list_team() WHERE lower(email) = $1 AND active",
        [data.email],
      );
      if (existing.rowCount)
        throw Object.assign(new Error("That person is already on your team."), { code: "P0001" });
      await db.query(
        "DELETE FROM business_invites WHERE lower(email) = $1 AND accepted_at IS NULL",
        [data.email],
      );
      const secret = newInviteToken();
      await db.query(
        "INSERT INTO business_invites (business_id, email, role, token_hash, invited_by, expires_at) VALUES (app_business(), $1, $2, $3, app_user(), now() + interval '7 days')",
        [data.email, data.role, await hashInviteToken(secret)],
      );
      await db.query(
        "INSERT INTO audit_logs (business_id, actor_id, action, entity, detail) VALUES (app_business(), app_user(), 'invite.created', 'invite', $1)",
        [JSON.stringify({ email: data.email, role: data.role })],
      );
      return secret;
    }),
  );

export const revokeInvite = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, inviteId: uuid }))
  .handler(({ data }) =>
    run(data.token, data.businessId, OWNER_ONLY, async (db) => {
      const result = await db.query(
        "DELETE FROM business_invites WHERE id = $1 AND accepted_at IS NULL",
        [data.inviteId],
      );
      if (!result.rowCount) throw notFound("Invite");
      return true as const;
    }),
  );

export const updateMember = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      userId: uuid,
      role: z.enum(["owner", "manager", "cashier"]),
      active: z.boolean(),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, OWNER_ONLY, async (db) => {
      await db.query("SELECT update_member($1, $2, $3)", [data.userId, data.role, data.active]);
      return true as const;
    }),
  );

export const previewInvite = createServerFn({ method: "POST" })
  .validator(z.object({ ...base, inviteToken }))
  .handler(({ data }) =>
    run(data.token, null, null, async (db) => {
      const row = (
        await db.query("SELECT business_name, role, email FROM invite_preview($1)", [
          await hashInviteToken(data.inviteToken),
        ])
      ).rows[0];
      if (!row) throw invalidInvite();
      return row as { business_name: string; role: Role; email: string };
    }),
  );

export const acceptInvite = createServerFn({ method: "POST" })
  .validator(z.object({ ...base, inviteToken }))
  .handler(({ data }) =>
    run(
      data.token,
      null,
      null,
      async (db) =>
        (
          await db.query("SELECT accept_invite($1) AS id", [
            await hashInviteToken(data.inviteToken),
          ])
        ).rows[0].id as string,
    ),
  );

// ---- Sales, receipts and refunds ----------------------------------------------------------------

export type SaleListRow = {
  id: string;
  receipt_no: string | null;
  total: number;
  status: string;
  created_at: string;
  salesperson: string | null;
  customer: string | null;
  items: number;
};

export type Receipt = {
  business: {
    name: string;
    phone: string | null;
    email: string | null;
    address: string | null;
    kra_pin: string | null;
    footer: string | null;
  };
  customer: string | null;
  sale: {
    id: string;
    receipt_no: string | null;
    status: string;
    created_at: string;
    subtotal: number;
    discount_total: number;
    total: number;
    salesperson: string | null;
    due_date: string | null;
    credit_outstanding: number;
    tax_total: number;
    vat_rate: number | null;
    vat_inclusive: boolean | null;
  };
  items: {
    id: string;
    name: string;
    sku: string;
    quantity: number;
    unit_price: number;
    discount: number;
    line_total: number;
    returned_quantity: number;
  }[];
  payments: { method: string; amount: number; tendered: number | null; change_given: number }[];
  refunded: number;
  refunded_credit: number;
};

export const listSales = createServerFn({ method: "POST" })
  .validator(z.object(inBusiness))
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      const role = (await db.query("SELECT app_role() AS role")).rows[0].role as Role;
      const result = await db.query(
        `SELECT s.id, s.receipt_no, s.total::float8 AS total, s.status, s.created_at,
                member_name(s.salesperson_id) AS salesperson,
                (SELECT name FROM customers c WHERE c.id = s.customer_id) AS customer,
                (SELECT count(*)::int FROM sale_items i WHERE i.sale_id = s.id) AS items
           FROM sales s
          WHERE s.status <> 'draft' AND ($1::boolean OR s.salesperson_id = app_user())
          ORDER BY s.created_at DESC LIMIT 200`,
        [role !== "cashier"],
      );
      return result.rows as SaleListRow[];
    }),
  );

export const getReceipt = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, saleId: uuid }))
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      const role = (await db.query("SELECT app_role() AS role")).rows[0].role as Role;
      const sale = await db.query(
        `SELECT s.id, s.receipt_no, s.status, s.created_at, s.subtotal::float8 AS subtotal,
                s.discount_total::float8 AS discount_total, s.total::float8 AS total,
                to_char(s.due_date, 'YYYY-MM-DD') AS due_date, s.credit_outstanding::float8 AS credit_outstanding,
                member_name(s.salesperson_id) AS salesperson,
                s.tax_total::float8 AS tax_total, s.vat_rate::float8 AS vat_rate, s.vat_inclusive,
                (SELECT row_to_json(b) FROM (SELECT name, phone, email, address, kra_pin, receipt_footer AS footer FROM businesses WHERE id = s.business_id) b) AS business,
                (SELECT name FROM customers c WHERE c.id = s.customer_id) AS customer
           FROM sales s WHERE s.id = $1 AND ($2::boolean OR s.salesperson_id = app_user())`,
        [data.saleId, role !== "cashier"],
      );
      if (!sale.rowCount) throw notFound("Sale");
      const items = await db.query(
        `SELECT id, product_name AS name, product_sku AS sku, quantity::float8 AS quantity, unit_price::float8 AS unit_price,
                discount::float8 AS discount, line_total::float8 AS line_total, returned_quantity::float8 AS returned_quantity
           FROM sale_items WHERE sale_id = $1 ORDER BY product_name`,
        [data.saleId],
      );
      const payments = await db.query(
        "SELECT method, amount::float8 AS amount, tendered::float8 AS tendered, change_given::float8 AS change_given FROM payments WHERE sale_id = $1 AND status = 'confirmed' ORDER BY created_at, method",
        [data.saleId],
      );
      const refunded = await db.query(
        "SELECT COALESCE(sum(amount), 0)::float8 AS amount, COALESCE(sum(credit_applied), 0)::float8 AS credit FROM refunds WHERE sale_id = $1",
        [data.saleId],
      );
      const row = sale.rows[0];
      return {
        business: row.business as Receipt["business"],
        customer: row.customer as string | null,
        sale: {
          id: row.id,
          receipt_no: row.receipt_no,
          status: row.status,
          created_at: row.created_at,
          subtotal: row.subtotal,
          discount_total: row.discount_total,
          total: row.total,
          salesperson: row.salesperson,
          due_date: row.due_date,
          credit_outstanding: row.credit_outstanding,
          tax_total: row.tax_total,
          vat_rate: row.vat_rate,
          vat_inclusive: row.vat_inclusive,
        },
        items: items.rows,
        payments: payments.rows,
        refunded: refunded.rows[0].amount as number,
        refunded_credit: refunded.rows[0].credit as number,
      } as Receipt;
    }),
  );

// Payment input for split payments
const paymentInput = z.object({
  method: z.enum(["cash", "mpesa", "card", "bank_transfer", "credit"]),
  amount: z.number().finite().positive(),
  tendered: z.number().finite().min(0).optional(),
  reference: z.string().trim().max(120).nullable().optional(),
});

export const createSale = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      clientUuid: uuid,
      items: z
        .array(
          z.object({
            productId: uuid,
            quantity: z.number().finite().positive(),
            discount: z.number().finite().min(0).optional(),
          }),
        )
        .min(1)
        .max(100),
      discount: z.number().finite().min(0),
      // cashTendered is kept for backwards compat (cash-only); use payments for split
      cashTendered: z.number().finite().min(0).optional(),
      customerId: uuid.nullable(),
      creditAmount: z.number().finite().min(0),
      // New: array of payments for split tender
      payments: z.array(paymentInput).optional(),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      const items = data.items.map((item) => ({
        product_id: item.productId,
        quantity: item.quantity,
        discount: item.discount ?? 0,
      }));
      // Build payments JSON for the new complete_sale (we'll extend it to accept payments array)
      // For now, pass cashTendered for backwards compat; the DB function handles cash payment
      const result = await db.query("SELECT complete_sale($1, $2::jsonb, $3, $4, $5, $6) AS id", [
        data.clientUuid,
        JSON.stringify(items),
        data.discount,
        data.cashTendered ?? 0,
        data.customerId,
        data.creditAmount,
      ]);
      const saleId = result.rows[0].id as string;

      // If split payments provided, add non-cash payments after sale creation
      if (data.payments && data.payments.length > 0) {
        for (const p of data.payments) {
          if (p.method === "cash") continue; // already handled by complete_sale
          await db.query(
            `INSERT INTO payments (business_id, sale_id, customer_id, method, status, amount, tendered, change_given, reference, paid_at, created_by)
             VALUES (app_business(), $1, $2, $3, 'confirmed', $4, $5, $6, $7, now(), app_user())`,
            [
              saleId,
              data.customerId,
              p.method,
              p.amount,
              p.tendered ?? null,
              p.tendered ? p.tendered - p.amount : null,
              p.reference ?? null,
            ],
          );
        }
      }
      return saleId;
    }),
  );

// Add additional payment to an existing sale (for split payments flow)
export const addSalePayment = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      saleId: uuid,
      method: z.enum(["cash", "mpesa", "card", "bank_transfer", "credit"]),
      amount: z.number().finite().positive(),
      tendered: z.number().finite().min(0).optional(),
      reference: z.string().trim().max(120).nullable().optional(),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      // Verify sale exists and is completed
      const sale = await db.query(
        `SELECT total, COALESCE((SELECT sum(amount) FROM payments WHERE sale_id = s.id AND status = 'confirmed'), 0) AS paid
           FROM sales s WHERE s.id = $1 AND s.business_id = app_business()`,
        [data.saleId],
      );
      if (!sale.rowCount) throw notFound("Sale");
      const { total, paid } = sale.rows[0] as { total: number; paid: number };
      const remaining = total - paid;
      if (data.amount > remaining + 0.01) {
        throw Object.assign(new Error(`Payment exceeds remaining balance of ${remaining}`), {
          code: "P0001",
        });
      }
      await db.query(
        `INSERT INTO payments (business_id, sale_id, customer_id, method, status, amount, tendered, change_given, reference, paid_at, created_by)
         VALUES (app_business(), $1, (SELECT customer_id FROM sales WHERE id = $1), $2, 'confirmed', $3, $4, $5, $6, now(), app_user())`,
        [
          data.saleId,
          data.method,
          data.amount,
          data.tendered ?? null,
          data.tendered ? data.tendered - data.amount : null,
          data.reference ?? null,
        ],
      );
      return true as const;
    }),
  );

export const voidSale = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      saleId: uuid,
      reason: z.string().trim().max(200),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      await db.query("SELECT void_sale($1, $2)", [data.saleId, data.reason]);
      return true as const;
    }),
  );

export const refundSale = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      saleId: uuid,
      reason: z.string().trim().max(200),
      items: z
        .array(z.object({ saleItemId: uuid, quantity: z.number().finite().positive() }))
        .min(1)
        .max(100),
      method: z.enum(["cash", "mpesa", "card", "bank_transfer", "credit"]).default("cash"),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const items = data.items.map((item) => ({
        sale_item_id: item.saleItemId,
        quantity: item.quantity,
      }));
      const result = await db.query("SELECT refund_sale($1, $2::jsonb, $3, $4) AS amount", [
        data.saleId,
        JSON.stringify(items),
        data.reason,
        data.method,
      ]);
      return Number(result.rows[0].amount);
    }),
  );

// ---- Customers & credit --------------------------------------------------------------------------

export type CustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  address: string | null;
  town: string | null;
  total_spent: number;
  orders: number;
  last_purchase: string | null;
  credit_limit: number | null;
  terms_days: number | null;
  balance: number;
  overdue: number;
};
export type CreditSummary = {
  outstanding: number;
  overdue: number;
  creditCustomers: number;
  aging: { not_due: number; d1_30: number; d31_60: number; d61_plus: number };
};
export type StatementEntry = {
  id: string;
  kind: "sale" | "payment" | "credit_note";
  amount: number;
  balance_after: number;
  method: string | null;
  reference: string | null;
  note: string | null;
  created_at: string;
  receipt_no: string | null;
};
export type CustomerSale = {
  id: string;
  receipt_no: string | null;
  total: number;
  status: string;
  created_at: string;
  credit_outstanding: number;
  due_date: string | null;
};

const CUSTOMER_SQL = `
  SELECT c.id, c.name, c.phone, c.email, c.notes, a.address, a.town,
         (COALESCE(s.spent, 0) - COALESCE(r.refunded, 0))::float8 AS total_spent,
         COALESCE(s.orders, 0)::int AS orders, s.last_purchase,
         ca.credit_limit::float8 AS credit_limit, ca.terms_days, COALESCE(ca.balance, 0)::float8 AS balance,
         COALESCE(o.overdue, 0)::float8 AS overdue
    FROM customers c
    LEFT JOIN LATERAL (SELECT address, town FROM customer_addresses WHERE customer_id = c.id ORDER BY is_primary DESC LIMIT 1) a ON true
    LEFT JOIN (SELECT customer_id, sum(total) AS spent, count(*) AS orders, max(created_at) AS last_purchase FROM sales WHERE status IN ('completed', 'refunded') GROUP BY customer_id) s ON s.customer_id = c.id
    LEFT JOIN (SELECT s2.customer_id, sum(rf.amount) AS refunded FROM refunds rf JOIN sales s2 ON s2.id = rf.sale_id GROUP BY s2.customer_id) r ON r.customer_id = c.id
    LEFT JOIN credit_accounts ca ON ca.customer_id = c.id
    LEFT JOIN (SELECT customer_id, sum(credit_outstanding) AS overdue FROM sales WHERE credit_outstanding > 0 AND due_date < current_date GROUP BY customer_id) o ON o.customer_id = c.id`;

export const listCustomers = createServerFn({ method: "POST" })
  .validator(z.object(inBusiness))
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      const customers = await db.query(`${CUSTOMER_SQL} ORDER BY c.name`);
      const aging = await db.query(
        `SELECT COALESCE(sum(credit_outstanding) FILTER (WHERE due_date >= current_date), 0)::float8 AS not_due,
                COALESCE(sum(credit_outstanding) FILTER (WHERE due_date < current_date AND due_date >= current_date - 30), 0)::float8 AS d1_30,
                COALESCE(sum(credit_outstanding) FILTER (WHERE due_date < current_date - 30 AND due_date >= current_date - 60), 0)::float8 AS d31_60,
                COALESCE(sum(credit_outstanding) FILTER (WHERE due_date < current_date - 60), 0)::float8 AS d61_plus
           FROM sales WHERE credit_outstanding > 0`,
      );
      const rows = customers.rows as CustomerRow[];
      const a = aging.rows[0];
      const summary: CreditSummary = {
        outstanding: rows.reduce((sum, c) => sum + c.balance, 0),
        overdue: a.d1_30 + a.d31_60 + a.d61_plus,
        creditCustomers: rows.filter((c) => (c.credit_limit ?? 0) > 0).length,
        aging: { not_due: a.not_due, d1_30: a.d1_30, d31_60: a.d31_60, d61_plus: a.d61_plus },
      };
      return { customers: rows, summary };
    }),
  );

export const customerStatement = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, customerId: uuid }))
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      const customer = await db.query(`${CUSTOMER_SQL} WHERE c.id = $1`, [data.customerId]);
      if (!customer.rowCount) throw notFound("Customer");
      const entries = await db.query(
        `SELECT t.id, t.kind, t.amount::float8 AS amount, t.balance_after::float8 AS balance_after, t.method, t.reference, t.note, t.created_at, s.receipt_no
           FROM credit_transactions t LEFT JOIN sales s ON s.id = t.sale_id
          WHERE t.customer_id = $1 ORDER BY t.created_at DESC, t.id LIMIT 300`,
        [data.customerId],
      );
      const sales = await db.query(
        `SELECT id, receipt_no, total::float8 AS total, status, created_at, credit_outstanding::float8 AS credit_outstanding, to_char(due_date, 'YYYY-MM-DD') AS due_date
           FROM sales WHERE customer_id = $1 AND status <> 'draft' ORDER BY created_at DESC LIMIT 50`,
        [data.customerId],
      );
      return {
        customer: customer.rows[0] as CustomerRow,
        entries: entries.rows as StatementEntry[],
        sales: sales.rows as CustomerSale[],
      };
    }),
  );

export const saveCustomer = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      customerId: uuid.nullable(),
      name: z.string().trim().min(1).max(120),
      phone: z.string().trim().max(40).nullable(),
      email: z.string().trim().max(160).nullable(),
      notes: z.string().trim().max(500).nullable(),
      address: z.string().trim().max(300).nullable(),
      town: z.string().trim().max(80).nullable(),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      let id = data.customerId;
      if (id) {
        const result = await db.query(
          "UPDATE customers SET name = $2, phone = $3, email = $4, notes = $5 WHERE id = $1",
          [id, data.name, data.phone, data.email, data.notes],
        );
        if (!result.rowCount) throw notFound("Customer");
      } else {
        id = (
          await db.query(
            "INSERT INTO customers (business_id, name, phone, email, notes) VALUES (app_business(), $1, $2, $3, $4) RETURNING id",
            [data.name, data.phone, data.email, data.notes],
          )
        ).rows[0].id as string;
      }
      await db.query("DELETE FROM customer_addresses WHERE customer_id = $1 AND is_primary", [id]);
      if (data.address)
        await db.query(
          "INSERT INTO customer_addresses (business_id, customer_id, address, town, is_primary) VALUES (app_business(), $1, $2, $3, true)",
          [id, data.address, data.town],
        );
      return id;
    }),
  );

export const deleteCustomer = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, customerId: uuid }))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const result = await db.query("DELETE FROM customers WHERE id = $1", [data.customerId]);
      if (!result.rowCount) throw notFound("Customer");
      return true as const;
    }),
  );

export const setCreditTerms = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      customerId: uuid,
      creditLimit: z.number().finite().min(0),
      termsDays: z.number().int().min(0).max(365),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      await db.query("SELECT set_credit_terms($1, $2, $3)", [
        data.customerId,
        data.creditLimit,
        data.termsDays,
      ]);
      return true as const;
    }),
  );

export const recordCreditPayment = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      customerId: uuid,
      amount: z.number().finite().positive(),
      reference: z.string().trim().max(120).nullable(),
      clientUuid: uuid,
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) =>
      Number(
        (
          await db.query("SELECT record_credit_payment($1, $2, $3, $4) AS balance", [
            data.customerId,
            data.amount,
            data.reference,
            data.clientUuid,
          ])
        ).rows[0].balance,
      ),
    ),
  );

// ---- Reports, stock insights and expenses --------------------------------------------------------

export type ReportData = {
  totals: {
    sales: number;
    gross_sales: number;
    discounts: number;
    refunds: number;
    revenue: number;
    vat: number;
    cogs: number;
    gross_profit: number;
    expenses: number;
    net_profit: number;
    avg_sale: number;
    units: number;
  };
  series: { bucket: string; sales: number; revenue: number; profit: number }[];
  products: {
    id: string;
    name: string;
    sku: string;
    units: number;
    revenue: number;
    profit: number;
  }[];
  staff: {
    id: string | null;
    name: string | null;
    sales: number;
    revenue: number;
    avg_sale: number;
  }[];
  payments: { method: string; amount: number }[];
  expensesByCategory: { category: string; amount: number }[];
};

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const rangeFields = { from: dateString, to: dateString };

/** Sales in the range, net of refunds, with cost of goods net of returns. Dates are Nairobi calendar days. */
const NET_SALES = `
  s AS (
    SELECT id, total, tax_total, subtotal, discount_total, salesperson_id, status,
           (created_at AT TIME ZONE 'Africa/Nairobi')::date AS d
      FROM sales
     WHERE status IN ('completed', 'refunded')
       AND created_at >= ($1::date)::timestamp AT TIME ZONE 'Africa/Nairobi'
       AND created_at <  (($2::date) + 1)::timestamp AT TIME ZONE 'Africa/Nairobi'),
  r AS (SELECT sale_id, sum(amount) AS amount FROM refunds WHERE sale_id IN (SELECT id FROM s) GROUP BY sale_id),
  c AS (SELECT sale_id, sum((quantity - returned_quantity) * unit_cost) AS cogs, sum(quantity - returned_quantity) AS units
          FROM sale_items WHERE sale_id IN (SELECT id FROM s) GROUP BY sale_id),
  n AS (
    SELECT s.*, COALESCE(r.amount, 0) AS refunded, COALESCE(c.cogs, 0) AS cogs, COALESCE(c.units, 0) AS units,
           s.total - COALESCE(r.amount, 0) AS net,
           CASE WHEN s.total = 0 THEN 0 ELSE (s.total - s.tax_total) * (s.total - COALESCE(r.amount, 0)) / s.total END AS net_ex
      FROM s LEFT JOIN r ON r.sale_id = s.id LEFT JOIN c ON c.sale_id = s.id)`;

export const getReport = createServerFn({ method: "POST" })
  .validator(
    z.object({ ...inBusiness, ...rangeFields, granularity: z.enum(["day", "week", "month"]) }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const range = [data.from, data.to];
      const totals = await db.query(
        `WITH ${NET_SALES}
         SELECT count(*) FILTER (WHERE status = 'completed')::int AS sales,
                COALESCE(sum(subtotal), 0)::float8 AS gross_sales, COALESCE(sum(discount_total), 0)::float8 AS discounts,
                COALESCE(sum(refunded), 0)::float8 AS refunds, COALESCE(sum(net_ex), 0)::float8 AS revenue, COALESCE(sum(net - net_ex), 0)::float8 AS vat,
                COALESCE(sum(cogs), 0)::float8 AS cogs, COALESCE(sum(units), 0)::float8 AS units
           FROM n`,
        range,
      );
      const series = await db.query(
        `WITH ${NET_SALES}
         SELECT to_char(date_trunc($3::text, d::timestamp)::date, 'YYYY-MM-DD') AS bucket,
                (count(*) FILTER (WHERE status = 'completed'))::int AS sales,
                sum(net_ex)::float8 AS revenue, sum(net_ex - cogs)::float8 AS profit
           FROM n GROUP BY 1 ORDER BY 1`,
        [...range, data.granularity],
      );
      const products = await db.query(
        `WITH ${NET_SALES},
         ls AS (SELECT sale_id, sum(line_total) AS line_sum FROM sale_items WHERE sale_id IN (SELECT id FROM s) GROUP BY sale_id)
         SELECT i.product_id AS id, max(i.product_name) AS name, max(i.product_sku) AS sku,
                sum(i.quantity - i.returned_quantity)::float8 AS units,
                sum(CASE WHEN i.quantity = 0 OR ls.line_sum = 0 THEN 0
                         ELSE i.line_total * (i.quantity - i.returned_quantity) / i.quantity * (s.total - s.tax_total) / ls.line_sum END)::float8 AS revenue,
                sum((i.quantity - i.returned_quantity) * i.unit_cost)::float8 AS cost
           FROM sale_items i JOIN s ON s.id = i.sale_id JOIN ls ON ls.sale_id = i.sale_id
          GROUP BY i.product_id HAVING sum(i.quantity - i.returned_quantity) > 0
          ORDER BY revenue DESC LIMIT 15`,
        range,
      );
      const staff = await db.query(
        `WITH ${NET_SALES}
         SELECT salesperson_id AS id, member_name(salesperson_id) AS name,
                (count(*) FILTER (WHERE status = 'completed'))::int AS sales, sum(net_ex)::float8 AS revenue
           FROM n GROUP BY salesperson_id ORDER BY revenue DESC`,
        range,
      );
      const payments = await db.query(
        `SELECT method, sum(amount)::float8 AS amount FROM payments
          WHERE status = 'confirmed'
            AND created_at >= ($1::date)::timestamp AT TIME ZONE 'Africa/Nairobi'
            AND created_at <  (($2::date) + 1)::timestamp AT TIME ZONE 'Africa/Nairobi'
          GROUP BY method ORDER BY 2 DESC`,
        range,
      );
      const expenses = await db.query(
        "SELECT category, sum(amount)::float8 AS amount FROM expenses WHERE spent_on BETWEEN $1::date AND $2::date GROUP BY category ORDER BY 2 DESC",
        range,
      );
      const t = totals.rows[0];
      const expenseTotal = (expenses.rows as { amount: number }[]).reduce(
        (sum, row) => sum + row.amount,
        0,
      );
      const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
      const grossProfit = r2(t.revenue - t.cogs);
      return {
        totals: {
          sales: t.sales as number,
          gross_sales: t.gross_sales,
          discounts: t.discounts,
          refunds: t.refunds,
          revenue: t.revenue,
          vat: t.vat,
          cogs: t.cogs,
          gross_profit: grossProfit,
          expenses: r2(expenseTotal),
          net_profit: r2(grossProfit - expenseTotal),
          avg_sale: t.sales > 0 ? r2(t.revenue / t.sales) : 0,
          units: t.units,
        },
        series: series.rows,
        products: (
          products.rows as {
            id: string;
            name: string;
            sku: string;
            units: number;
            revenue: number;
            cost: number;
          }[]
        ).map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
          units: p.units,
          revenue: r2(p.revenue),
          profit: r2(p.revenue - p.cost),
        })),
        staff: (
          staff.rows as { id: string | null; name: string | null; sales: number; revenue: number }[]
        ).map((row) => ({
          ...row,
          avg_sale: row.sales > 0 ? r2(row.revenue / row.sales) : 0,
        })),
        payments: payments.rows,
        expensesByCategory: expenses.rows,
      } as ReportData;
    }),
  );

export type StockRow = {
  id: string;
  name: string;
  sku: string;
  supplier_id: string | null;
  cost_price: number;
  selling_price: number;
  low_stock_threshold: number;
  quantity: number;
  units_30: number;
  units_90: number;
  age_days: number;
};

export const getStockInsights = createServerFn({ method: "POST" })
  .validator(z.object(inBusiness))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const result = await db.query(
        `WITH sold AS (
           SELECT i.product_id,
                  COALESCE(sum(i.quantity - i.returned_quantity) FILTER (WHERE s.created_at >= now() - interval '30 days'), 0) AS u30,
                  COALESCE(sum(i.quantity - i.returned_quantity) FILTER (WHERE s.created_at >= now() - interval '90 days'), 0) AS u90
             FROM sale_items i JOIN sales s ON s.id = i.sale_id AND s.status IN ('completed', 'refunded')
            GROUP BY i.product_id)
         SELECT p.id, p.name, p.sku, p.supplier_id, p.cost_price::float8 AS cost_price, p.selling_price::float8 AS selling_price,
                p.low_stock_threshold::float8 AS low_stock_threshold, COALESCE(inv.quantity_on_hand, 0)::float8 AS quantity,
                COALESCE(sold.u30, 0)::float8 AS units_30, COALESCE(sold.u90, 0)::float8 AS units_90,
                GREATEST(0, floor(extract(epoch FROM (now() - p.created_at)) / 86400))::int AS age_days
           FROM products p
           LEFT JOIN inventory inv ON inv.product_id = p.id AND inv.business_id = p.business_id
           LEFT JOIN sold ON sold.product_id = p.id
          WHERE p.active ORDER BY p.name`,
      );
      return result.rows as StockRow[];
    }),
  );

export type ExpenseRow = {
  id: string;
  category: string;
  description: string | null;
  amount: number;
  spent_on: string;
  created_by_name: string | null;
};

export const listExpenses = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, ...rangeFields }))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const result = await db.query(
        `SELECT id, category, description, amount::float8 AS amount, to_char(spent_on, 'YYYY-MM-DD') AS spent_on, member_name(created_by) AS created_by_name
           FROM expenses WHERE spent_on BETWEEN $1::date AND $2::date ORDER BY spent_on DESC, created_at DESC LIMIT 500`,
        [data.from, data.to],
      );
      return result.rows as ExpenseRow[];
    }),
  );

export const createExpense = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      category: z.string().trim().min(1).max(60),
      description: z.string().trim().max(200).nullable(),
      amount: z.number().finite().positive().max(100_000_000),
      spentOn: dateString,
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db, userId) => {
      const id = (
        await db.query(
          "INSERT INTO expenses (business_id, category, description, amount, spent_on, created_by) VALUES (app_business(), $1, $2, $3, $4::date, $5) RETURNING id",
          [data.category, data.description, data.amount, data.spentOn, userId],
        )
      ).rows[0].id as string;
      await db.query(
        "INSERT INTO audit_logs (business_id, actor_id, action, entity, entity_id, detail) VALUES (app_business(), $1, 'expense.created', 'expense', $2, $3::jsonb)",
        [userId, id, JSON.stringify({ category: data.category, amount: data.amount })],
      );
      return id;
    }),
  );

export const deleteExpense = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, expenseId: uuid }))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db, userId) => {
      const result = await db.query(
        "DELETE FROM expenses WHERE id = $1 RETURNING category, amount::float8 AS amount",
        [data.expenseId],
      );
      if (!result.rowCount) throw notFound("Expense");
      await db.query(
        "INSERT INTO audit_logs (business_id, actor_id, action, entity, entity_id, detail) VALUES (app_business(), $1, 'expense.deleted', 'expense', $2, $3::jsonb)",
        [userId, data.expenseId, JSON.stringify(result.rows[0])],
      );
      return true as const;
    }),
  );

// ---- Purchase orders -----------------------------------------------------------------------------

export type PoStatus = "draft" | "ordered" | "received" | "cancelled";
export type PurchaseOrderRow = {
  id: string;
  po_number: string;
  supplier_id: string;
  supplier: string;
  status: PoStatus;
  created_at: string;
  expected_date: string | null;
  total: number;
  items: number;
  units_ordered: number;
  units_received: number;
};
export type PurchaseOrderDetail = {
  business: string;
  order: {
    id: string;
    po_number: string;
    status: PoStatus;
    created_at: string;
    ordered_at: string | null;
    received_at: string | null;
    expected_date: string | null;
    notes: string | null;
    supplier_id: string;
  };
  supplier: { name: string; phone: string | null; email: string | null };
  items: {
    id: string;
    product_id: string;
    name: string;
    sku: string;
    quantity: number;
    unit_cost: number;
    received_quantity: number;
  }[];
  total: number;
};

export const listPurchaseOrders = createServerFn({ method: "POST" })
  .validator(z.object(inBusiness))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const result = await db.query(
        `SELECT po.id, po.po_number, po.supplier_id, s.name AS supplier, po.status::text AS status, po.created_at,
                to_char(po.expected_date, 'YYYY-MM-DD') AS expected_date,
                COALESCE(sum(i.quantity * i.unit_cost), 0)::float8 AS total, count(i.id)::int AS items,
                COALESCE(sum(i.quantity), 0)::float8 AS units_ordered, COALESCE(sum(i.received_quantity), 0)::float8 AS units_received
           FROM purchase_orders po
           JOIN suppliers s ON s.id = po.supplier_id
           LEFT JOIN purchase_order_items i ON i.purchase_order_id = po.id
          GROUP BY po.id, s.name ORDER BY po.created_at DESC LIMIT 300`,
      );
      return result.rows as PurchaseOrderRow[];
    }),
  );

export const getPurchaseOrder = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, poId: uuid }))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const header = await db.query(
        `SELECT po.id, po.po_number, po.status::text AS status, po.created_at, po.ordered_at, po.received_at,
                to_char(po.expected_date, 'YYYY-MM-DD') AS expected_date, po.notes, po.supplier_id,
                s.name AS supplier_name, s.phone AS supplier_phone, s.email AS supplier_email,
                (SELECT name FROM businesses WHERE id = po.business_id) AS business
           FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id WHERE po.id = $1`,
        [data.poId],
      );
      if (!header.rowCount) throw notFound("Purchase order");
      const items = await db.query(
        `SELECT i.id, i.product_id, p.name, p.sku, i.quantity::float8 AS quantity, i.unit_cost::float8 AS unit_cost, i.received_quantity::float8 AS received_quantity
           FROM purchase_order_items i JOIN products p ON p.id = i.product_id WHERE i.purchase_order_id = $1 ORDER BY p.name`,
        [data.poId],
      );
      const h = header.rows[0];
      const rows = items.rows as PurchaseOrderDetail["items"];
      return {
        business: h.business as string,
        order: {
          id: h.id,
          po_number: h.po_number,
          status: h.status,
          created_at: h.created_at,
          ordered_at: h.ordered_at,
          received_at: h.received_at,
          expected_date: h.expected_date,
          notes: h.notes,
          supplier_id: h.supplier_id,
        },
        supplier: { name: h.supplier_name, phone: h.supplier_phone, email: h.supplier_email },
        items: rows,
        total: Math.round(rows.reduce((sum, i) => sum + i.quantity * i.unit_cost, 0) * 100) / 100,
      } as PurchaseOrderDetail;
    }),
  );

const poLines = z
  .array(
    z.object({
      productId: uuid,
      quantity: z.number().finite().positive().max(1_000_000),
      unitCost: z.number().finite().min(0).max(100_000_000),
    }),
  )
  .min(1)
  .max(100);
const poFields = {
  supplierId: uuid,
  items: poLines,
  expectedDate: dateString.nullable(),
  notes: z.string().trim().max(500).nullable(),
};
const poItemsJson = (items: { productId: string; quantity: number; unitCost: number }[]) =>
  JSON.stringify(
    items.map((i) => ({ product_id: i.productId, quantity: i.quantity, unit_cost: i.unitCost })),
  );

export const createPurchaseOrder = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, ...poFields, markOrdered: z.boolean() }))
  .handler(({ data }) =>
    run(
      data.token,
      data.businessId,
      MANAGERS,
      async (db) =>
        (
          await db.query("SELECT create_purchase_order($1, $2::jsonb, $3::date, $4, $5) AS id", [
            data.supplierId,
            poItemsJson(data.items),
            data.expectedDate,
            data.notes,
            data.markOrdered,
          ])
        ).rows[0].id as string,
    ),
  );

export const updatePurchaseOrder = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, ...poFields, poId: uuid }))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      await db.query("SELECT update_purchase_order($1, $2, $3::jsonb, $4::date, $5)", [
        data.poId,
        data.supplierId,
        poItemsJson(data.items),
        data.expectedDate,
        data.notes,
      ]);
      return true as const;
    }),
  );

export const setPurchaseOrderStatus = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, poId: uuid, status: z.enum(["ordered", "cancelled"]) }))
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      await db.query("SELECT set_po_status($1, $2)", [data.poId, data.status]);
      return true as const;
    }),
  );

export const receivePurchaseOrder = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      poId: uuid,
      note: z.string().trim().max(200).nullable(),
      items: z
        .array(z.object({ itemId: uuid, quantity: z.number().finite().min(0) }))
        .min(1)
        .max(100),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, MANAGERS, async (db) => {
      const items = data.items.map((i) => ({ item_id: i.itemId, quantity: i.quantity }));
      return (
        await db.query("SELECT receive_purchase_order($1, $2::jsonb, $3) AS status", [
          data.poId,
          JSON.stringify(items),
          data.note,
        ])
      ).rows[0].status as PoStatus;
    }),
  );

// ---- Shifts & cash drawer ------------------------------------------------------------------------

export type ShiftBreakdown = {
  opening: number;
  cash_sales: number;
  credit_repayments: number;
  pay_ins: number;
  pay_outs: number;
  cash_refunds: number;
  expected: number;
};
export type ShiftRow = {
  id: string;
  cashier_id: string;
  cashier: string | null;
  status: "open" | "closed";
  opened_at: string;
  closed_at: string | null;
  opening_float: number;
  expected_cash: number | null;
  counted_cash: number | null;
  variance: number | null;
  notes: string | null;
  live_expected: number | null;
};
export type ShiftDetail = {
  business: string;
  shift: ShiftRow;
  breakdown: ShiftBreakdown;
  sales_count: number;
  sales_total: number;
  movements: {
    id: string;
    kind: "pay_in" | "pay_out";
    amount: number;
    reason: string | null;
    created_at: string;
    by: string | null;
  }[];
};

const SHIFT_SELECT = `
  SELECT s.id, s.cashier_id, member_name(s.cashier_id) AS cashier, s.status, s.opened_at, s.closed_at,
         s.opening_float::float8 AS opening_float, s.expected_cash::float8 AS expected_cash, s.counted_cash::float8 AS counted_cash,
         s.variance::float8 AS variance, s.notes, b.expected::float8 AS live_expected
    FROM shifts s
    LEFT JOIN LATERAL (SELECT expected FROM shift_breakdown(s.id) WHERE s.status = 'open') b ON true`;
const BREAKDOWN_SELECT = `SELECT opening::float8 AS opening, cash_sales::float8 AS cash_sales, credit_repayments::float8 AS credit_repayments,
  pay_ins::float8 AS pay_ins, pay_outs::float8 AS pay_outs, cash_refunds::float8 AS cash_refunds, expected::float8 AS expected FROM shift_breakdown($1)`;

export const getShiftState = createServerFn({ method: "POST" })
  .validator(z.object(inBusiness))
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      const role = (await db.query("SELECT app_role() AS role")).rows[0].role as Role;
      const mine = await db.query(
        `${SHIFT_SELECT} WHERE s.cashier_id = app_user() AND s.status = 'open' LIMIT 1`,
      );
      const breakdown = mine.rowCount
        ? ((await db.query(BREAKDOWN_SELECT, [mine.rows[0].id])).rows[0] as ShiftBreakdown)
        : null;
      const list = await db.query(
        `${SHIFT_SELECT} WHERE ($1::boolean OR s.cashier_id = app_user()) ORDER BY s.opened_at DESC LIMIT 100`,
        [role !== "cashier"],
      );
      const req = await db.query("SELECT require_shift FROM businesses WHERE id = app_business()");
      return {
        open: (mine.rows[0] ?? null) as ShiftRow | null,
        breakdown,
        shifts: list.rows as ShiftRow[],
        requireShift: req.rows[0].require_shift as boolean,
      };
    }),
  );

export const getShift = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, shiftId: uuid }))
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) => {
      const role = (await db.query("SELECT app_role() AS role")).rows[0].role as Role;
      const found = await db.query(
        `${SHIFT_SELECT} WHERE s.id = $1 AND ($2::boolean OR s.cashier_id = app_user())`,
        [data.shiftId, role !== "cashier"],
      );
      if (!found.rowCount) throw notFound("Shift");
      const breakdown = (await db.query(BREAKDOWN_SELECT, [data.shiftId]))
        .rows[0] as ShiftBreakdown;
      const sales = await db.query(
        "SELECT count(*) FILTER (WHERE status IN ('completed', 'refunded'))::int AS n, COALESCE(sum(total) FILTER (WHERE status IN ('completed', 'refunded')), 0)::float8 AS total FROM sales WHERE shift_id = $1",
        [data.shiftId],
      );
      const movements = await db.query(
        "SELECT id, kind, amount::float8 AS amount, reason, created_at, member_name(created_by) AS by FROM cash_movements WHERE shift_id = $1 ORDER BY created_at",
        [data.shiftId],
      );
      const business = await db.query("SELECT name FROM businesses WHERE id = app_business()");
      return {
        business: business.rows[0].name as string,
        shift: found.rows[0] as ShiftRow,
        breakdown,
        sales_count: sales.rows[0].n as number,
        sales_total: sales.rows[0].total as number,
        movements: movements.rows as ShiftDetail["movements"],
      } as ShiftDetail;
    }),
  );

export const openShift = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, openingFloat: z.number().finite().min(0).max(100_000_000) }))
  .handler(({ data }) =>
    run(
      data.token,
      data.businessId,
      ANYONE,
      async (db) =>
        (await db.query("SELECT open_shift($1) AS id", [data.openingFloat])).rows[0].id as string,
    ),
  );

export const addCashMovement = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      kind: z.enum(["pay_in", "pay_out"]),
      amount: z.number().finite().positive().max(100_000_000),
      reason: z.string().trim().max(200).nullable(),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) =>
      Number(
        (
          await db.query("SELECT add_cash_movement($1, $2, $3) AS expected", [
            data.kind,
            data.amount,
            data.reason,
          ])
        ).rows[0].expected,
      ),
    ),
  );

export const closeShift = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      shiftId: uuid,
      counted: z.number().finite().min(0).max(100_000_000),
      notes: z.string().trim().max(300).nullable(),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, ANYONE, async (db) =>
      Number(
        (
          await db.query("SELECT close_shift($1, $2, $3) AS variance", [
            data.shiftId,
            data.counted,
            data.notes,
          ])
        ).rows[0].variance,
      ),
    ),
  );

export const setRequireShift = createServerFn({ method: "POST" })
  .validator(z.object({ ...inBusiness, value: z.boolean() }))
  .handler(({ data }) =>
    run(data.token, data.businessId, ["owner"], async (db, userId) => {
      await db.query(
        "UPDATE businesses SET require_shift = $1, updated_at = now() WHERE id = app_business()",
        [data.value],
      );
      await db.query(
        "INSERT INTO audit_logs (business_id, actor_id, action, entity, detail) VALUES (app_business(), $1, 'business.require_shift', 'business', $2::jsonb)",
        [userId, JSON.stringify({ value: data.value })],
      );
      return data.value;
    }),
  );

// ---- Business settings ---------------------------------------------------------------------------

export const saveBusinessSettings = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ...inBusiness,
      name: z.string().trim().min(1).max(120),
      phone: z.string().trim().max(40).nullable(),
      email: z.string().trim().max(160).nullable(),
      address: z.string().trim().max(300).nullable(),
      kraPin: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9]{6,15}$/, "Enter a valid KRA PIN, for example A123456789B")
        .nullable(),
      receiptFooter: z.string().trim().max(200).nullable(),
      vatRegistered: z.boolean(),
      vatRate: z.number().finite().min(0).max(100),
      pricesIncludeVat: z.boolean(),
      maxDiscountPct: z.number().finite().min(0).max(100),
    }),
  )
  .handler(({ data }) =>
    run(data.token, data.businessId, ["owner"], async (db, userId) => {
      await db.query(
        `UPDATE businesses SET name = $1, phone = $2, email = $3, address = $4, kra_pin = $5, receipt_footer = $6,
                vat_registered = $7, vat_rate = $8, prices_include_vat = $9, max_discount_pct = $10, updated_at = now() WHERE id = app_business()`,
        [
          data.name,
          data.phone,
          data.email,
          data.address,
          data.kraPin,
          data.receiptFooter,
          data.vatRegistered,
          data.vatRate,
          data.pricesIncludeVat,
          data.maxDiscountPct,
        ],
      );
      await db.query(
        "INSERT INTO audit_logs (business_id, actor_id, action, entity, detail) VALUES (app_business(), $1, 'business.settings', 'business', $2::jsonb)",
        [
          userId,
          JSON.stringify({
            vat_registered: data.vatRegistered,
            vat_rate: data.vatRate,
            prices_include_vat: data.pricesIncludeVat,
            max_discount_pct: data.maxDiscountPct,
          }),
        ],
      );
      return true as const;
    }),
  );
