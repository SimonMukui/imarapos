import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { authClient, authConfigured, getToken } from "@/auth";
import {
  adjustStock as adjustStockFn,
  createBusiness as createBusinessFn,
  createCategory as createCategoryFn,
  createProduct as createProductFn,
  acceptInvite as acceptInviteFn,
  createInvite as createInviteFn,
  createSupplier as createSupplierFn,
  loadTeam as loadTeamFn,
  previewInvite,
  revokeInvite as revokeInviteFn,
  updateMember as updateMemberFn,
  type PendingInvite,
  type TeamMember,
  deleteSupplier as deleteSupplierFn,
  updateProduct as updateProductFn,
  updateSupplier as updateSupplierFn,
  createExpense as createExpenseFn,
  createPurchaseOrder as createPurchaseOrderFn,
  addCashMovement as addCashMovementFn,
  saveBusinessSettings as saveBusinessSettingsFn,
  type BusinessSettings,
  closeShift as closeShiftFn,
  createSale as createSaleFn,
  getShift as getShiftFn,
  getShiftState as getShiftStateFn,
  openShift as openShiftFn,
  setRequireShift as setRequireShiftFn,
  type ShiftBreakdown,
  type ShiftDetail,
  type ShiftRow,
  getPurchaseOrder as getPurchaseOrderFn,
  listPurchaseOrders as listPurchaseOrdersFn,
  receivePurchaseOrder as receivePurchaseOrderFn,
  setPurchaseOrderStatus as setPurchaseOrderStatusFn,
  updatePurchaseOrder as updatePurchaseOrderFn,
  type PurchaseOrderDetail as PurchaseOrderDetailData,
  type PurchaseOrderRow,
  deleteExpense as deleteExpenseFn,
  getReport as getReportFn,
  getStockInsights as getStockInsightsFn,
  listExpenses as listExpensesFn,
  type ExpenseRow,
  type ReportData,
  type StockRow,
  customerStatement as customerStatementFn,
  deleteCustomer as deleteCustomerFn,
  listCustomers as listCustomersFn,
  recordCreditPayment as recordCreditPaymentFn,
  saveCustomer as saveCustomerFn,
  setCreditTerms as setCreditTermsFn,
  type CreditSummary,
  type CustomerRow,
  type CustomerSale,
  type StatementEntry,
  getReceipt as getReceiptFn,
  listBusinesses,
  listSales as listSalesFn,
  loadBusinessData as loadBusinessDataFn,
  refundSale as refundSaleFn,
  voidSale as voidSaleFn,
  addSalePayment as addSalePaymentFn,
  type Receipt,
  type Result,
  type SaleListRow,
} from "@/api/functions";
import type { CartLine } from "@/lib/cart";
import { suggestedLines } from "@/lib/po";
import { NO_VAT, type TaxClass, type VatSettings } from "@/lib/tax";
import { analyseStock } from "@/lib/stock-insights";
import { todayInNairobi, type Granularity, type SeriesPoint } from "@/lib/report";
import { CustomerDetail } from "@/components/pos/CustomerDetail";
import { Customers } from "@/components/pos/Customers";
import { CustomerForm, ExpenseForm } from "@/components/pos/Forms";
import { Expenses } from "@/components/pos/Expenses";
import { PurchaseOrderDetail } from "@/components/pos/PurchaseOrderDetail";
import { PurchaseOrderForm, type PoPayload } from "@/components/pos/PurchaseOrderForm";
import { PurchaseOrders } from "@/components/pos/PurchaseOrders";
import { Reports } from "@/components/pos/Reports";
import { ShiftReport } from "@/components/pos/ShiftReport";
import { Settings, type SettingsValues } from "@/components/pos/Settings";
import { Shifts } from "@/components/pos/Shifts";
import { POS, type SaleRequest } from "@/components/pos/POS";
import { ReceiptDialog } from "@/components/pos/ReceiptDialog";
import { Sales } from "@/components/pos/Sales";
import { isValidNewProduct, isValidStockAdjustment } from "@/lib/pos-rules";
import { toast } from "sonner";
import { LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell } from "@/components/pos/AppShell";
import { AuthScreen } from "@/components/pos/AuthScreen";
import { Dashboard } from "@/components/pos/Dashboard";
import {
  BusinessForm,
  CategoryForm,
  InviteForm,
  InviteLinkDialog,
  JoinInviteDialog,
  ProductForm,
  StockForm,
  SupplierForm,
} from "@/components/pos/Forms";
import { Inventory } from "@/components/pos/Inventory";
import { Suppliers } from "@/components/pos/Suppliers";
import { Team } from "@/components/pos/Team";
import type {
  AuthMode,
  Business,
  Category,
  Page,
  Product,
  Role,
  Supplier,
} from "@/components/pos/types";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "KiooPOS — Business dashboard" },
      { name: "description", content: "Sales, stock, and business operations in one clear view." },
      { property: "og:title", content: "KiooPOS — Business dashboard" },
      {
        property: "og:description",
        content: "Sales, stock, and business operations in one clear view.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const [user, setUser] = useState<{ id: string; email?: string | undefined } | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [activeBusiness, setActiveBusiness] = useState<Business | null>(null);
  const [profileName, setProfileName] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [salesCount, setSalesCount] = useState(0);
  const [revenue, setRevenue] = useState(0);
  const [customersCount, setCustomersCount] = useState(0);
  const [creditOutstanding, setCreditOutstanding] = useState(0);
  const [creditOverdue, setCreditOverdue] = useState(0);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [creditSummary, setCreditSummary] = useState<CreditSummary | null>(null);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customerForm, setCustomerForm] = useState<CustomerRow | "new" | null>(null);
  const [customerDetail, setCustomerDetail] = useState<{
    customer: CustomerRow;
    entries: StatementEntry[];
    sales: CustomerSale[];
  } | null>(null);
  const [posCustomerId, setPosCustomerId] = useState<string | null>(null);
  const [report, setReport] = useState<ReportData | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [stockRows, setStockRows] = useState<StockRow[] | null>(null);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [expensesLoading, setExpensesLoading] = useState(false);
  const [expenseForm, setExpenseForm] = useState(false);
  const [trend, setTrend] = useState<SeriesPoint[]>([]);
  const [requireShift, setRequireShift] = useState(false);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [openShiftInfo, setOpenShiftInfo] = useState<{ id: string; opened_at: string } | null>(
    null,
  );
  const [shiftState, setShiftState] = useState<{
    open: ShiftRow | null;
    breakdown: ShiftBreakdown | null;
    shifts: ShiftRow[];
  } | null>(null);
  const [shiftsLoading, setShiftsLoading] = useState(false);
  const [shiftDetail, setShiftDetail] = useState<ShiftDetail | null>(null);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderRow[]>([]);
  const [poLoading, setPoLoading] = useState(false);
  const [poDetail, setPoDetail] = useState<PurchaseOrderDetailData | null>(null);
  const [poForm, setPoForm] = useState<
    "new" | (PoPayload & { id: string; poNumber: string }) | null
  >(null);
  const expensesRange = useRef<{ from: string; to: string } | null>(null);
  const [activePage, setActivePage] = useState<Page>("dashboard");
  const [sales, setSales] = useState<SaleListRow[]>([]);
  const [salesLoading, setSalesLoading] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showBusinessForm, setShowBusinessForm] = useState(false);
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierForm, setSupplierForm] = useState<Supplier | "new" | null>(null);
  const [role, setRole] = useState<Role>("cashier");
  const [team, setTeam] = useState<{
    members: TeamMember[];
    invites: PendingInvite[];
    me: string;
  } | null>(null);
  const [teamLoading, setTeamLoading] = useState(false);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [inviteLink, setInviteLink] = useState<{ link: string; email: string } | null>(null);
  const [pendingInvite, setPendingInvite] = useState<string | null>(null);
  const [joinInvite, setJoinInvite] = useState<{
    business_name: string;
    role: string;
    email: string;
  } | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [showStockForm, setShowStockForm] = useState<Product | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>("signin");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [needsEmailConfirmation, setNeedsEmailConfirmation] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const session = authClient.useSession();
  useEffect(() => {
    if (session.isPending) return;
    const current = session.data?.user;
    setUser(current ? { id: current.id, email: current.email } : null);
    setProfileName(current?.name ?? "");
    setAuthChecked(true);
  }, [session.isPending, session.data?.user?.id, session.data?.user?.name]);

  useEffect(() => {
    if (user) {
      void loadBusinesses();
    } else {
      setBusinesses([]);
      setActiveBusiness(null);
      setProducts([]);
      setSuppliers([]);
    }
  }, [user?.id]);

  useEffect(() => {
    if (activeBusiness) void loadBusinessData(activeBusiness);
  }, [activeBusiness?.id]);

  useEffect(() => {
    // Invite and password-reset links arrive as query parameters; keep them, then clean the URL.
    const params = new URLSearchParams(window.location.search);
    const invite = params.get("invite");
    const reset = params.get("token");
    try {
      if (invite) sessionStorage.setItem("kioopos_invite", invite);
      setPendingInvite(sessionStorage.getItem("kioopos_invite"));
    } catch {
      setPendingInvite(invite);
    }
    if (reset) {
      setResetToken(reset);
      setAuthMode("reset");
    }
    if (params.get("error"))
      toast.error("That reset link is invalid or has expired. Request a new one.");
    if (invite || reset || params.get("error"))
      window.history.replaceState({}, "", window.location.pathname);
  }, []);

  useEffect(() => {
    if (!user || !pendingInvite) return;
    void (async () => {
      const preview = await api((token) =>
        previewInvite({ data: { token, inviteToken: pendingInvite } }),
      );
      if (preview) setJoinInvite(preview);
      else clearInvite();
    })();
  }, [user?.id, pendingInvite]);

  useEffect(() => {
    if (activePage === "team" && activeBusiness && (role === "owner" || role === "manager"))
      void loadTeamData(activeBusiness);
  }, [activePage, activeBusiness?.id, role]);

  useEffect(() => {
    setReport(null);
    setStockRows(null);
    setShiftState(null);
    setPurchaseOrders([]);
    setExpenses([]);
    expensesRange.current = null;
  }, [activeBusiness?.id]);

  useEffect(() => {
    if (activePage === "purchases" && activeBusiness && (role === "owner" || role === "manager")) {
      void loadPurchaseOrders(activeBusiness);
      if (!stockRows) void loadStock();
    }
  }, [activePage, activeBusiness?.id, role]);

  useEffect(() => {
    if (activePage === "shifts" && activeBusiness) void loadShiftState(activeBusiness);
  }, [activePage, activeBusiness?.id]);

  useEffect(() => {
    if ((activePage === "customers" || activePage === "pos") && activeBusiness)
      void loadCustomers(activeBusiness);
  }, [activePage, activeBusiness?.id]);

  useEffect(() => {
    if (activePage === "sales" && activeBusiness) void loadSales(activeBusiness);
  }, [activePage, activeBusiness?.id]);

  /** Calls a server function with the current session token; shows the error toast and returns null on failure. */
  async function api<T>(call: (token: string) => Promise<Result<T>>): Promise<T | null> {
    const token = await getToken();
    if (!token) {
      toast.error("Your session has expired. Please sign in again.");
      return null;
    }
    const result = await call(token);
    if (!result.ok) {
      toast.error(result.error);
      return null;
    }
    return result.data;
  }

  async function loadBusinesses(selectId?: string) {
    setLoadError(false);
    const rows = await api((token) => listBusinesses({ data: { token } }));
    if (!rows) {
      setLoadError(true);
      return;
    }
    setBusinesses(rows);
    setActiveBusiness(
      (current) =>
        rows.find((business) => business.id === (selectId ?? current?.id)) ?? rows[0] ?? null,
    );
    if (!rows.length && !hasPendingInvite()) setShowBusinessForm(true);
  }

  async function loadBusinessData(business: Business) {
    setLoading(true);
    const result = await api((token) =>
      loadBusinessDataFn({ data: { token, businessId: business.id } }),
    );
    if (result) {
      const categoriesById = new Map(result.categories.map((row) => [row.id, row.name]));
      setProducts(
        result.products.map((row) => ({
          id: row.id,
          name: row.name,
          sku: row.sku,
          barcode: row.barcode,
          category_id: row.category_id,
          supplier_id: row.supplier_id,
          tax_class: row.tax_class,
          cost_price: row.cost_price,
          selling_price: row.selling_price,
          low_stock_threshold: row.low_stock_threshold,
          active: row.active,
          inventory:
            row.quantity_on_hand === null ? null : { quantity_on_hand: row.quantity_on_hand },
          category: row.category_id
            ? (categoriesById.get(row.category_id) ?? "Uncategorised")
            : "Uncategorised",
        })),
      );
      setCategories(result.categories);
      setSuppliers(result.suppliers);
      setRole(result.role);
      setSalesCount(result.salesCount);
      setRevenue(result.revenue);
      setCustomersCount(result.customersCount);
      setCreditOutstanding(result.creditOutstanding);
      setCreditOverdue(result.creditOverdue);
      setTrend(result.trend);
      setRequireShift(result.requireShift);
      setSettings(result.settings);
      setOpenShiftInfo(result.openShift);
    }
    setLoading(false);
  }

  async function handleAuthSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    console.log("Auth form submitted — mode:", authMode, "email:", authEmail);
    console.log("[signup] fired", { email: authEmail });
    if (!authConfigured) {
      toast.error(
        "Sign-in is not configured: VITE_NEON_AUTH_URL was missing at build time. Add it in Vercel, then redeploy.",
      );
      return;
    }
    setAuthBusy(true);
    setNeedsEmailConfirmation(false);
    setResetSent(false);
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(
        () =>
          reject(
            new Error(
              "The sign-in service did not respond. Check the auth URL and trusted domains.",
            ),
          ),
        20000,
      ),
    );
    try {
      if (authMode === "forgot") {
        const { error } = await Promise.race([
          authClient.requestPasswordReset({
            email: authEmail,
            redirectTo: `${window.location.origin}/`,
          }),
          timeout,
        ]);
        if (error) toast.error(error.message ?? "Could not send the reset link.");
        else setResetSent(true);
        return;
      }
      if (authMode === "reset") {
        const { error } = await Promise.race([
          authClient.resetPassword({ newPassword: authPassword, token: resetToken ?? "" }),
          timeout,
        ]);
        if (error) {
          toast.error(error.message ?? "That reset link is invalid or has expired.");
        } else {
          toast.success("Password updated. Sign in with your new password.");
          setResetToken(null);
          setAuthPassword("");
          setAuthMode("signin");
        }
        return;
      }
      const request =
        authMode === "signup"
          ? authClient.signUp.email({
              email: authEmail,
              password: authPassword,
              name: authName.trim(),
            })
          : authClient.signIn.email({ email: authEmail, password: authPassword });
      const { data, error } = await Promise.race([request, timeout]);
      if (error) {
        console.error("Auth request error:", error.message ?? "unknown error");
        toast.error(error.message ?? "Could not complete that request.");
      } else if (authMode === "signup" && !(data as { token?: string | null } | null)?.token) {
        console.log("Signup initiated, no token — checking email confirmation");
        const signedIn = await authClient.signIn.email({
          email: authEmail,
          password: authPassword,
        });
        if (signedIn.error) {
          console.error("Signin after signup error:", signedIn.error.message ?? "unknown");
          setNeedsEmailConfirmation(true);
        } else {
          console.log("Signup succeeded — account ready");
          toast.success("Your account is ready.");
        }
      } else {
        console.log("Auth success —", authMode === "signup" ? "account ready" : "welcome back");
        toast.success(authMode === "signup" ? "Your account is ready." : "Welcome back.");
      }
    } catch (error) {
      console.error("Auth request failed", error);
      toast.error(error instanceof Error ? error.message : "Could not reach the sign-in service.");
    } finally {
      setAuthBusy(false);
    }
  }

  /** Runs a save once at a time, so a double-click can never submit twice. */
  async function guarded(task: () => Promise<void>) {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await task();
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
  const optional = (form: FormData, key: string) => text(form, key) || null;

  async function createBusiness(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const name = text(new FormData(event.currentTarget), "businessName");
    if (!name) return;
    await guarded(async () => {
      const business = await api((token) => createBusinessFn({ data: { token, name } }));
      if (!business) return;
      setBusinesses((current) => [...current, business]);
      setActiveBusiness(business);
      setShowBusinessForm(false);
      toast.success("Business created.");
    });
  }

  function readProduct(form: FormData) {
    return {
      name: text(form, "name"),
      sku: text(form, "sku"),
      barcode: text(form, "barcode"),
      category_id: text(form, "categoryId") || null,
      supplier_id: text(form, "supplierId") || null,
      tax_class: (text(form, "taxClass") || "standard") as TaxClass,
      cost_price: Number(form.get("costPrice")),
      selling_price: Number(form.get("sellingPrice")),
      low_stock_threshold: Number(form.get("threshold")),
      initial_stock: Number(form.get("initialStock") ?? 0),
    };
  }

  async function createProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeBusiness) return;
    const product = readProduct(new FormData(event.currentTarget));
    if (!isValidNewProduct(product)) {
      toast.error("Check the product details and enter zero or higher for prices and stock.");
      return;
    }
    await guarded(async () => {
      const id = await api((token) =>
        createProductFn({
          data: {
            token,
            businessId: activeBusiness.id,
            name: product.name,
            sku: product.sku,
            barcode: product.barcode || null,
            categoryId: product.category_id,
            supplierId: product.supplier_id,
            taxClass: product.tax_class,
            costPrice: product.cost_price,
            sellingPrice: product.selling_price,
            lowStockThreshold: product.low_stock_threshold,
            initialStock: product.initial_stock,
          },
        }),
      );
      if (!id) return;
      setShowProductForm(false);
      toast.success("Product added to inventory.");
      await loadBusinessData(activeBusiness);
    });
  }

  async function updateProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeBusiness || !editingProduct) return;
    const form = new FormData(event.currentTarget);
    const product = { ...readProduct(form), initial_stock: 0 };
    if (!isValidNewProduct(product)) {
      toast.error("Check the product details and enter zero or higher for prices.");
      return;
    }
    const target = editingProduct;
    await guarded(async () => {
      const done = await api((token) =>
        updateProductFn({
          data: {
            token,
            businessId: activeBusiness.id,
            productId: target.id,
            name: product.name,
            sku: product.sku,
            barcode: product.barcode || null,
            categoryId: product.category_id,
            supplierId: product.supplier_id,
            taxClass: product.tax_class,
            costPrice: product.cost_price,
            sellingPrice: product.selling_price,
            lowStockThreshold: product.low_stock_threshold,
            active: form.get("active") === "on",
          },
        }),
      );
      if (!done) return;
      setEditingProduct(null);
      toast.success("Product updated.");
      await loadBusinessData(activeBusiness);
    });
  }

  async function adjustStock(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeBusiness || !showStockForm) return;
    const form = new FormData(event.currentTarget);
    const delta = Number(form.get("quantity"));
    const current = showStockForm.inventory?.quantity_on_hand ?? 0;
    if (!isValidStockAdjustment(current, delta)) {
      toast.error("That adjustment would leave stock below zero.");
      return;
    }
    const note = text(form, "reason") || "Manual adjustment";
    const target = showStockForm;
    await guarded(async () => {
      const quantity = await api((token) =>
        adjustStockFn({
          data: { token, businessId: activeBusiness.id, productId: target.id, delta, note },
        }),
      );
      if (quantity === null) return;
      setShowStockForm(null);
      toast.success("Stock updated.");
      await loadBusinessData(activeBusiness);
    });
  }

  async function createCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeBusiness) return;
    const formElement = event.currentTarget;
    const name = text(new FormData(formElement), "categoryName");
    if (!name) return;
    await guarded(async () => {
      const category = await api((token) =>
        createCategoryFn({ data: { token, businessId: activeBusiness.id, name } }),
      );
      if (!category) return;
      setCategories((current) =>
        [...current, category].sort((a, b) => a.name.localeCompare(b.name)),
      );
      formElement.reset();
      toast.success("Category added.");
    });
  }

  async function saveSupplier(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeBusiness || !supplierForm) return;
    const form = new FormData(event.currentTarget);
    const fields = {
      name: text(form, "name"),
      phone: optional(form, "phone"),
      email: optional(form, "email"),
      address: optional(form, "address"),
      notes: optional(form, "notes"),
    };
    if (!fields.name) return;
    const existing = supplierForm === "new" ? null : supplierForm;
    await guarded(async () => {
      const done = existing
        ? await api((token) =>
            updateSupplierFn({
              data: { token, businessId: activeBusiness.id, supplierId: existing.id, ...fields },
            }),
          )
        : await api((token) =>
            createSupplierFn({ data: { token, businessId: activeBusiness.id, ...fields } }),
          );
      if (!done) return;
      setSupplierForm(null);
      toast.success(existing ? "Supplier updated." : "Supplier added.");
      await loadBusinessData(activeBusiness);
    });
  }

  async function removeSupplier(supplier: Supplier) {
    if (!activeBusiness || !window.confirm(`Delete ${supplier.name}? This cannot be undone.`))
      return;
    await guarded(async () => {
      const done = await api((token) =>
        deleteSupplierFn({
          data: { token, businessId: activeBusiness.id, supplierId: supplier.id },
        }),
      );
      if (!done) return;
      toast.success("Supplier deleted.");
      await loadBusinessData(activeBusiness);
    });
  }

  function hasPendingInvite() {
    try {
      return Boolean(sessionStorage.getItem("kioopos_invite"));
    } catch {
      return false;
    }
  }

  function clearInvite() {
    try {
      sessionStorage.removeItem("kioopos_invite");
    } catch {
      /* storage unavailable */
    }
    setPendingInvite(null);
    setJoinInvite(null);
  }

  async function acceptInviteNow() {
    const inviteToken = pendingInvite;
    if (!inviteToken) return;
    await guarded(async () => {
      const businessId = await api((token) => acceptInviteFn({ data: { token, inviteToken } }));
      clearInvite();
      if (!businessId) return;
      setShowBusinessForm(false);
      toast.success("You’ve joined the business.");
      await loadBusinesses(businessId);
    });
  }

  async function loadTeamData(business: Business) {
    setTeamLoading(true);
    const result = await api((token) => loadTeamFn({ data: { token, businessId: business.id } }));
    if (result) setTeam(result);
    setTeamLoading(false);
  }

  async function sendInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeBusiness) return;
    const form = new FormData(event.currentTarget);
    const email = text(form, "email").toLowerCase();
    const inviteRole = text(form, "role") === "manager" ? "manager" : "cashier";
    await guarded(async () => {
      const secret = await api((token) =>
        createInviteFn({ data: { token, businessId: activeBusiness.id, email, role: inviteRole } }),
      );
      if (!secret) return;
      setShowInviteForm(false);
      setInviteLink({ link: `${window.location.origin}/?invite=${secret}`, email });
      await loadTeamData(activeBusiness);
    });
  }

  async function revokeInvite(invite: PendingInvite) {
    if (!activeBusiness || !window.confirm(`Revoke the invite for ${invite.email}?`)) return;
    await guarded(async () => {
      const done = await api((token) =>
        revokeInviteFn({ data: { token, businessId: activeBusiness.id, inviteId: invite.id } }),
      );
      if (done) await loadTeamData(activeBusiness);
    });
  }

  async function changeMember(member: TeamMember, nextRole: Role, active: boolean) {
    if (!activeBusiness) return;
    await guarded(async () => {
      const done = await api((token) =>
        updateMemberFn({
          data: {
            token,
            businessId: activeBusiness.id,
            userId: member.user_id,
            role: nextRole,
            active,
          },
        }),
      );
      if (done) toast.success("Team updated.");
      await loadTeamData(activeBusiness);
    });
  }

  function toggleMember(member: TeamMember) {
    if (
      member.active &&
      !window.confirm(
        `Deactivate ${member.name || member.email}? They will lose access to this business.`,
      )
    )
      return;
    void changeMember(member, member.role, !member.active);
  }

  async function loadSales(business: Business) {
    setSalesLoading(true);
    const rows = await api((token) => listSalesFn({ data: { token, businessId: business.id } }));
    if (rows) setSales(rows);
    setSalesLoading(false);
  }

  async function openReceipt(saleId: string) {
    if (!activeBusiness) return;
    const found = await api((token) =>
      getReceiptFn({ data: { token, businessId: activeBusiness.id, saleId } }),
    );
    if (found) setReceipt(found);
  }

  /** Records a sale (cash, credit or both). Returns true when it was saved; the cart is only cleared then, so a failure can be retried safely. */
  async function completeSale(sale: SaleRequest) {
    if (!activeBusiness) return false;
    let saved = false;
    await guarded(async () => {
      const saleId = await api((token) =>
        createSaleFn({
          data: {
            token,
            businessId: activeBusiness.id,
            clientUuid: sale.clientUuid,
            items: sale.lines.map((line) => ({
              productId: line.productId,
              quantity: line.quantity,
            })),
            discount: sale.discount,
            cashTendered: sale.cashTendered,
            customerId: sale.customerId,
            creditAmount: sale.creditAmount,
            payments: sale.payments,
          },
        }),
      );
      if (!saleId) return;
      saved = true;
      await loadBusinessData(activeBusiness);
      await loadCustomers(activeBusiness);
      await openReceipt(saleId);
    });
    return saved;
  }

  async function refundReceipt(items: { saleItemId: string; quantity: number }[], reason: string) {
    if (!activeBusiness || !receipt) return;
    const saleId = receipt.sale.id;
    await guarded(async () => {
      const amount = await api((token) =>
        refundSaleFn({ data: { token, businessId: activeBusiness.id, saleId, items, reason } }),
      );
      if (amount === null) return;
      toast.success(`Refund recorded: KES ${amount.toLocaleString("en-KE")}`);
      await loadBusinessData(activeBusiness);
      await loadSales(activeBusiness);
      await loadCustomers(activeBusiness);
      if (customerDetail) await openCustomer(customerDetail.customer.id);
      await openReceipt(saleId);
    });
  }

  async function voidSaleAction(saleId: string, reason: string) {
    if (!activeBusiness) return;
    await guarded(async () => {
      await api((token) =>
        voidSaleFn({ data: { token, businessId: activeBusiness.id, saleId, reason } }),
      );
      toast.success("Sale voided.");
      await loadBusinessData(activeBusiness);
      await loadSales(activeBusiness);
      await loadCustomers(activeBusiness);
      setReceipt(null);
    });
  }

  async function loadCustomers(business: Business) {
    setCustomersLoading(true);
    const result = await api((token) =>
      listCustomersFn({ data: { token, businessId: business.id } }),
    );
    if (result) {
      setCustomers(result.customers);
      setCreditSummary(result.summary);
    }
    setCustomersLoading(false);
  }

  async function openCustomer(id: string) {
    if (!activeBusiness) return;
    const result = await api((token) =>
      customerStatementFn({ data: { token, businessId: activeBusiness.id, customerId: id } }),
    );
    if (result) setCustomerDetail(result);
  }

  async function saveCustomer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeBusiness || !customerForm) return;
    const form = new FormData(event.currentTarget);
    const fields = {
      name: text(form, "name"),
      phone: optional(form, "phone"),
      email: optional(form, "email"),
      address: optional(form, "address"),
      town: optional(form, "town"),
      notes: optional(form, "notes"),
    };
    if (!fields.name) return;
    const existing = customerForm === "new" ? null : customerForm;
    await guarded(async () => {
      const id = await api((token) =>
        saveCustomerFn({
          data: {
            token,
            businessId: activeBusiness.id,
            customerId: existing?.id ?? null,
            ...fields,
          },
        }),
      );
      if (!id) return;
      setCustomerForm(null);
      toast.success(existing ? "Customer updated." : "Customer added.");
      await loadCustomers(activeBusiness);
      if (!existing && activePage === "pos") setPosCustomerId(id);
      if (existing && customerDetail) await openCustomer(existing.id);
    });
  }

  async function removeCustomer(customer: CustomerRow) {
    if (!activeBusiness || !window.confirm(`Delete ${customer.name}? This cannot be undone.`))
      return;
    await guarded(async () => {
      const done = await api((token) =>
        deleteCustomerFn({
          data: { token, businessId: activeBusiness.id, customerId: customer.id },
        }),
      );
      if (!done) return;
      setCustomerDetail(null);
      toast.success("Customer deleted.");
      await loadCustomers(activeBusiness);
    });
  }

  async function saveCreditTerms(customerId: string, creditLimit: number, termsDays: number) {
    if (!activeBusiness) return false;
    let saved = false;
    await guarded(async () => {
      const done = await api((token) =>
        setCreditTermsFn({
          data: { token, businessId: activeBusiness.id, customerId, creditLimit, termsDays },
        }),
      );
      if (!done) return;
      saved = true;
      toast.success("Credit terms saved.");
      await loadCustomers(activeBusiness);
      await openCustomer(customerId);
    });
    return saved;
  }

  async function payCredit(
    customerId: string,
    amount: number,
    reference: string | null,
    clientUuid: string,
  ) {
    if (!activeBusiness) return false;
    let saved = false;
    await guarded(async () => {
      const balance = await api((token) =>
        recordCreditPaymentFn({
          data: { token, businessId: activeBusiness.id, customerId, amount, reference, clientUuid },
        }),
      );
      if (balance === null) return;
      saved = true;
      toast.success(`Payment recorded. Balance now KES ${balance.toLocaleString("en-KE")}.`);
      await loadCustomers(activeBusiness);
      await loadBusinessData(activeBusiness);
      await openCustomer(customerId);
    });
    return saved;
  }

  async function loadReport(from: string, to: string, granularity: Granularity) {
    if (!activeBusiness) return;
    setReportLoading(true);
    const result = await api((token) =>
      getReportFn({ data: { token, businessId: activeBusiness.id, from, to, granularity } }),
    );
    if (result) setReport(result);
    setReportLoading(false);
  }

  async function loadStock() {
    if (!activeBusiness) return;
    const rows = await api((token) =>
      getStockInsightsFn({ data: { token, businessId: activeBusiness.id } }),
    );
    if (rows) setStockRows(rows);
  }

  async function loadExpenses(from: string, to: string) {
    if (!activeBusiness) return;
    expensesRange.current = { from, to };
    setExpensesLoading(true);
    const rows = await api((token) =>
      listExpensesFn({ data: { token, businessId: activeBusiness.id, from, to } }),
    );
    if (rows) setExpenses(rows);
    setExpensesLoading(false);
  }

  async function saveExpense(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeBusiness) return;
    const form = new FormData(event.currentTarget);
    const amount = Number(form.get("amount"));
    const category = text(form, "category");
    const spentOn = text(form, "spentOn");
    if (!category || !(amount > 0) || !spentOn) return;
    await guarded(async () => {
      const id = await api((token) =>
        createExpenseFn({
          data: {
            token,
            businessId: activeBusiness.id,
            category,
            amount,
            spentOn,
            description: optional(form, "description"),
          },
        }),
      );
      if (!id) return;
      setExpenseForm(false);
      toast.success("Expense recorded.");
      if (expensesRange.current)
        await loadExpenses(expensesRange.current.from, expensesRange.current.to);
    });
  }

  async function removeExpense(expense: ExpenseRow) {
    if (!activeBusiness || !window.confirm(`Delete this ${expense.category} expense?`)) return;
    await guarded(async () => {
      const done = await api((token) =>
        deleteExpenseFn({ data: { token, businessId: activeBusiness.id, expenseId: expense.id } }),
      );
      if (!done) return;
      toast.success("Expense deleted.");
      if (expensesRange.current)
        await loadExpenses(expensesRange.current.from, expensesRange.current.to);
    });
  }

  async function loadPurchaseOrders(business: Business) {
    setPoLoading(true);
    const rows = await api((token) =>
      listPurchaseOrdersFn({ data: { token, businessId: business.id } }),
    );
    if (rows) setPurchaseOrders(rows);
    setPoLoading(false);
  }

  async function openPurchaseOrder(poId: string) {
    if (!activeBusiness) return;
    const found = await api((token) =>
      getPurchaseOrderFn({ data: { token, businessId: activeBusiness.id, poId } }),
    );
    if (found) setPoDetail(found);
  }

  async function savePurchaseOrder(payload: PoPayload, markOrdered: boolean) {
    if (!activeBusiness || !poForm) return;
    const editing = poForm === "new" ? null : poForm;
    await guarded(async () => {
      const result = editing
        ? await api((token) =>
            updatePurchaseOrderFn({
              data: { token, businessId: activeBusiness.id, poId: editing.id, ...payload },
            }),
          )
        : await api((token) =>
            createPurchaseOrderFn({
              data: { token, businessId: activeBusiness.id, ...payload, markOrdered },
            }),
          );
      if (!result) return;
      setPoForm(null);
      toast.success(
        editing
          ? "Order updated."
          : markOrdered
            ? "Order created and marked as ordered."
            : "Draft order saved.",
      );
      await loadPurchaseOrders(activeBusiness);
      if (editing) await openPurchaseOrder(editing.id);
    });
  }

  async function changePoStatus(status: "ordered" | "cancelled") {
    if (!activeBusiness || !poDetail) return;
    if (status === "cancelled" && !window.confirm(`Cancel ${poDetail.order.po_number}?`)) return;
    const poId = poDetail.order.id;
    await guarded(async () => {
      const done = await api((token) =>
        setPurchaseOrderStatusFn({ data: { token, businessId: activeBusiness.id, poId, status } }),
      );
      if (!done) return;
      toast.success(status === "ordered" ? "Marked as ordered." : "Order cancelled.");
      await loadPurchaseOrders(activeBusiness);
      if (status === "cancelled") setPoDetail(null);
      else await openPurchaseOrder(poId);
    });
  }

  async function receivePo(items: { itemId: string; quantity: number }[], note: string | null) {
    if (!activeBusiness || !poDetail) return;
    const poId = poDetail.order.id;
    await guarded(async () => {
      const status = await api((token) =>
        receivePurchaseOrderFn({
          data: { token, businessId: activeBusiness.id, poId, items, note },
        }),
      );
      if (!status) return;
      toast.success(
        status === "received"
          ? "Order fully received. Stock updated."
          : "Stock added. The rest is still on order.",
      );
      setStockRows(null);
      await loadBusinessData(activeBusiness);
      await loadPurchaseOrders(activeBusiness);
      await openPurchaseOrder(poId);
    });
  }

  async function loadShiftState(business: Business) {
    setShiftsLoading(true);
    const result = await api((token) =>
      getShiftStateFn({ data: { token, businessId: business.id } }),
    );
    if (result) {
      setShiftState({ open: result.open, breakdown: result.breakdown, shifts: result.shifts });
      setRequireShift(result.requireShift);
      setOpenShiftInfo(
        result.open ? { id: result.open.id, opened_at: result.open.opened_at } : null,
      );
    }
    setShiftsLoading(false);
  }

  async function startShift(openingFloat: number) {
    if (!activeBusiness) return;
    await guarded(async () => {
      const id = await api((token) =>
        openShiftFn({ data: { token, businessId: activeBusiness.id, openingFloat } }),
      );
      if (!id) return;
      toast.success("Shift opened.");
      await loadShiftState(activeBusiness);
    });
  }

  async function cashMovement(kind: "pay_in" | "pay_out", amount: number, reason: string | null) {
    if (!activeBusiness) return false;
    let saved = false;
    await guarded(async () => {
      const expected = await api((token) =>
        addCashMovementFn({ data: { token, businessId: activeBusiness.id, kind, amount, reason } }),
      );
      if (expected === null) return;
      saved = true;
      toast.success(kind === "pay_in" ? "Cash added to the drawer." : "Cash taken out recorded.");
      await loadShiftState(activeBusiness);
    });
    return saved;
  }

  async function endShift(shiftId: string, counted: number, notes: string | null) {
    if (!activeBusiness) return false;
    let saved = false;
    await guarded(async () => {
      const variance = await api((token) =>
        closeShiftFn({ data: { token, businessId: activeBusiness.id, shiftId, counted, notes } }),
      );
      if (variance === null) return;
      saved = true;
      toast.success(
        Math.abs(variance) < 0.005
          ? "Shift closed. The drawer balances."
          : `Shift closed. ${variance > 0 ? "Over" : "Short"} by KES ${Math.abs(variance).toLocaleString("en-KE")}.`,
      );
      await loadShiftState(activeBusiness);
      await viewShift(shiftId);
    });
    return saved;
  }

  async function toggleRequireShift(value: boolean) {
    if (!activeBusiness) return;
    await guarded(async () => {
      const done = await api((token) =>
        setRequireShiftFn({ data: { token, businessId: activeBusiness.id, value } }),
      );
      if (done === null) return;
      setRequireShift(value);
      toast.success(value ? "A shift is now required to sell." : "Shifts are optional again.");
    });
  }

  async function viewShift(shiftId: string) {
    if (!activeBusiness) return;
    const found = await api((token) =>
      getShiftFn({ data: { token, businessId: activeBusiness.id, shiftId } }),
    );
    if (found) setShiftDetail(found);
  }

  async function saveSettings(values: SettingsValues) {
    if (!activeBusiness) return;
    await guarded(async () => {
      const done = await api((token) =>
        saveBusinessSettingsFn({ data: { token, businessId: activeBusiness.id, ...values } }),
      );
      if (!done) return;
      toast.success("Settings saved.");
      setBusinesses((current) =>
        current.map((b) => (b.id === activeBusiness.id ? { ...b, name: values.name } : b)),
      );
      setActiveBusiness((current) => (current ? { ...current, name: values.name } : current));
      await loadBusinessData({ ...activeBusiness, name: values.name });
    });
  }

  async function signOut() {
    await authClient.signOut();
    setUser(null);
  }

  if (!authChecked)
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <LoaderCircle className="size-7 animate-spin text-muted-foreground" aria-label="Loading" />
      </div>
    );
  if (!user || resetToken)
    return (
      <AuthScreen
        mode={authMode}
        setMode={setAuthMode}
        email={authEmail}
        setEmail={setAuthEmail}
        password={authPassword}
        setPassword={setAuthPassword}
        name={authName}
        setName={setAuthName}
        busy={authBusy}
        confirmation={needsEmailConfirmation ? "verify" : resetSent ? "reset" : null}
        invite={
          pendingInvite
            ? "You’ve been invited to join a business. Sign in or create an account with the email address the invite was sent to."
            : null
        }
        onForgot={() => {
          setAuthPassword("");
          setAuthMode("forgot");
        }}
        onBack={() => {
          setNeedsEmailConfirmation(false);
          setResetSent(false);
          setResetToken(null);
          setAuthMode("signin");
        }}
        onSubmit={handleAuthSubmit}
      />
    );

  const canManage = role === "owner" || role === "manager";
  const insights = analyseStock(stockRows ?? []);
  const vat: VatSettings = settings
    ? {
        registered: settings.vat_registered,
        rate: settings.vat_rate,
        inclusive: settings.prices_include_vat,
      }
    : NO_VAT;
  const activeProducts = products.filter((product) => product.active);

  return (
    <AppShell
      page={activePage}
      onNavigate={setActivePage}
      businesses={businesses}
      active={activeBusiness}
      onSwitch={(id) => setActiveBusiness(businesses.find((b) => b.id === id) ?? null)}
      onNewBusiness={() => setShowBusinessForm(true)}
      userName={profileName}
      userEmail={user.email ?? ""}
      onSignOut={signOut}
      canManage={canManage}
      isOwner={role === "owner"}
    >
      {!activeBusiness ? (
        loadError ? (
          <div className="mx-auto max-w-md rounded-2xl border bg-card p-8 text-center shadow-sm">
            <h2 className="text-lg font-semibold">We couldn’t load your workspace</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              You’re signed in, but the server could not verify your session or reach the database.
              The message above has the detail.
            </p>
            <div className="mt-6 flex justify-center gap-2">
              <Button onClick={() => void loadBusinesses()}>Try again</Button>
              <Button variant="outline" onClick={signOut}>
                Sign out
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex justify-center py-24">
            <LoaderCircle
              className="size-7 animate-spin text-muted-foreground"
              aria-label="Loading"
            />
          </div>
        )
      ) : activePage === "dashboard" ? (
        <Dashboard
          name={activeBusiness.name}
          products={activeProducts}
          revenue={revenue}
          salesCount={salesCount}
          customersCount={customersCount}
          creditOutstanding={creditOutstanding}
          creditOverdue={creditOverdue}
          trend={trend}
          categoriesCount={categories.length}
          loading={loading}
          canManage={canManage}
          onAddProduct={() => setShowProductForm(true)}
          onOpenInventory={() => setActivePage("inventory")}
        />
      ) : activePage === "pos" ? (
        <POS
          products={activeProducts}
          customers={customers}
          customerId={posCustomerId}
          onCustomerChange={setPosCustomerId}
          onQuickAddCustomer={() => setCustomerForm("new")}
          requireShift={requireShift}
          vat={vat}
          openShift={openShiftInfo}
          onOpenShifts={() => setActivePage("shifts")}
          loading={loading}
          saving={saving}
          onComplete={completeSale}
        />
      ) : activePage === "settings" && role === "owner" && settings ? (
        <Settings
          key={activeBusiness.id}
          settings={settings}
          requireShift={requireShift}
          saving={saving}
          onSave={(values) => void saveSettings(values)}
          onToggleRequire={(value) => void toggleRequireShift(value)}
        />
      ) : activePage === "shifts" ? (
        <Shifts
          open={shiftState?.open ?? null}
          breakdown={shiftState?.breakdown ?? null}
          shifts={shiftState?.shifts ?? []}
          requireShift={requireShift}
          canManage={canManage}
          userId={user.id}
          loading={shiftsLoading && !shiftState}
          saving={saving}
          onOpenShift={(amount) => void startShift(amount)}
          onMovement={cashMovement}
          onCloseShift={endShift}
          onView={(id) => void viewShift(id)}
        />
      ) : activePage === "purchases" && canManage ? (
        <PurchaseOrders
          orders={purchaseOrders}
          loading={poLoading}
          needsRestock={insights.filter((r) => r.reorder).length}
          onNew={() => setPoForm("new")}
          onOpen={(order) => void openPurchaseOrder(order.id)}
        />
      ) : activePage === "reports" && canManage ? (
        <Reports
          key={activeBusiness.id}
          report={report}
          stock={stockRows}
          loading={reportLoading}
          onLoadReport={(from, to, granularity) => void loadReport(from, to, granularity)}
          onLoadStock={() => void loadStock()}
        />
      ) : activePage === "expenses" && canManage ? (
        <Expenses
          key={activeBusiness.id}
          expenses={expenses}
          loading={expensesLoading}
          onLoad={(from, to) => void loadExpenses(from, to)}
          onAdd={() => setExpenseForm(true)}
          onDelete={(expense) => void removeExpense(expense)}
        />
      ) : activePage === "customers" ? (
        <Customers
          customers={customers}
          summary={creditSummary}
          loading={customersLoading}
          onAdd={() => setCustomerForm("new")}
          onOpen={(customer) => void openCustomer(customer.id)}
        />
      ) : activePage === "sales" ? (
        <Sales
          sales={sales}
          loading={salesLoading}
          ownOnly={role === "cashier"}
          onOpen={(id) => void openReceipt(id)}
        />
      ) : activePage === "team" && canManage ? (
        <Team
          members={team?.members ?? []}
          invites={team?.invites ?? []}
          me={team?.me ?? ""}
          loading={teamLoading && !team}
          isOwner={role === "owner"}
          onInvite={() => setShowInviteForm(true)}
          onRevoke={revokeInvite}
          onChangeRole={(member, next) => void changeMember(member, next, member.active)}
          onToggleActive={toggleMember}
        />
      ) : activePage === "suppliers" ? (
        <Suppliers
          suppliers={suppliers}
          loading={loading}
          canManage={canManage}
          onAdd={() => setSupplierForm("new")}
          onEdit={setSupplierForm}
          onDelete={removeSupplier}
        />
      ) : (
        <Inventory
          products={products}
          categories={categories}
          loading={loading}
          canManage={canManage}
          onAddProduct={() => setShowProductForm(true)}
          onAddCategory={() => setShowCategoryForm(true)}
          onAdjust={setShowStockForm}
          onEdit={setEditingProduct}
        />
      )}
      {showBusinessForm && (
        <BusinessForm
          saving={saving}
          onSubmit={createBusiness}
          onCancel={() => setShowBusinessForm(false)}
          canCancel={businesses.length > 0}
        />
      )}
      {showCategoryForm && (
        <CategoryForm
          categories={categories}
          saving={saving}
          onSubmit={createCategory}
          onClose={() => setShowCategoryForm(false)}
        />
      )}
      {showProductForm && (
        <ProductForm
          vatRegistered={vat.registered}
          categories={categories}
          suppliers={suppliers}
          saving={saving}
          onSubmit={createProduct}
          onClose={() => setShowProductForm(false)}
        />
      )}
      {editingProduct && (
        <ProductForm
          vatRegistered={vat.registered}
          product={editingProduct}
          categories={categories}
          suppliers={suppliers}
          saving={saving}
          onSubmit={updateProduct}
          onClose={() => setEditingProduct(null)}
        />
      )}
      {receipt && (
        <ReceiptDialog
          receipt={receipt}
          canRefund={canManage}
          canVoid={canManage}
          saving={saving}
          onRefund={refundReceipt}
          onVoid={voidSaleAction}
          onClose={() => setReceipt(null)}
        />
      )}
      {showStockForm && (
        <StockForm
          product={showStockForm}
          saving={saving}
          onSubmit={adjustStock}
          onClose={() => setShowStockForm(null)}
        />
      )}
      {showInviteForm && (
        <InviteForm
          saving={saving}
          onSubmit={sendInvite}
          onClose={() => setShowInviteForm(false)}
        />
      )}
      {inviteLink && (
        <InviteLinkDialog
          link={inviteLink.link}
          email={inviteLink.email}
          onClose={() => setInviteLink(null)}
        />
      )}
      {joinInvite && (
        <JoinInviteDialog
          business={joinInvite.business_name}
          role={joinInvite.role}
          saving={saving}
          onAccept={() => void acceptInviteNow()}
          onDecline={clearInvite}
        />
      )}
      {customerDetail && activeBusiness && (
        <CustomerDetail
          business={activeBusiness.name}
          customer={customerDetail.customer}
          entries={customerDetail.entries}
          sales={customerDetail.sales}
          canManage={canManage}
          saving={saving}
          onClose={() => setCustomerDetail(null)}
          onEdit={() => setCustomerForm(customerDetail.customer)}
          onDelete={() => void removeCustomer(customerDetail.customer)}
          onOpenSale={(id) => {
            setCustomerDetail(null);
            void openReceipt(id);
          }}
          onSaveTerms={(limit, days) => saveCreditTerms(customerDetail.customer.id, limit, days)}
          onPay={(amount, reference, clientUuid) =>
            payCredit(customerDetail.customer.id, amount, reference, clientUuid)
          }
        />
      )}
      {customerForm && (
        <CustomerForm
          customer={customerForm === "new" ? null : customerForm}
          saving={saving}
          onSubmit={saveCustomer}
          onClose={() => setCustomerForm(null)}
        />
      )}
      {shiftDetail && <ShiftReport detail={shiftDetail} onClose={() => setShiftDetail(null)} />}
      {poDetail && !poForm && (
        <PurchaseOrderDetail
          detail={poDetail}
          saving={saving}
          onClose={() => setPoDetail(null)}
          onEdit={() =>
            setPoForm({
              id: poDetail.order.id,
              poNumber: poDetail.order.po_number,
              supplierId: poDetail.order.supplier_id,
              items: poDetail.items.map((i) => ({
                productId: i.product_id,
                quantity: i.quantity,
                unitCost: i.unit_cost,
              })),
              expectedDate: poDetail.order.expected_date,
              notes: poDetail.order.notes,
            })
          }
          onStatus={(status) => void changePoStatus(status)}
          onReceive={(items, note) => void receivePo(items, note)}
        />
      )}
      {poForm && (
        <PurchaseOrderForm
          suppliers={suppliers}
          products={products}
          suggestionsFor={(supplierId) => suggestedLines(supplierId, insights)}
          initial={poForm === "new" ? null : poForm}
          saving={saving}
          onSubmit={(payload, markOrdered) => void savePurchaseOrder(payload, markOrdered)}
          onClose={() => setPoForm(null)}
        />
      )}
      {expenseForm && (
        <ExpenseForm
          today={todayInNairobi()}
          saving={saving}
          onSubmit={saveExpense}
          onClose={() => setExpenseForm(false)}
        />
      )}
      {supplierForm && (
        <SupplierForm
          supplier={supplierForm === "new" ? null : supplierForm}
          saving={saving}
          onSubmit={saveSupplier}
          onClose={() => setSupplierForm(null)}
        />
      )}
    </AppShell>
  );
}
