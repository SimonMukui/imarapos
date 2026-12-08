-- 3b: Split payments, voids, cashier discount limits
-- - Split payments: already supported by payments table (multiple rows per sale)
-- - Voids: new void_sale function, sale_status already has 'voided'
-- - Cashier discount limits: max_discount_pct on businesses, enforced in complete_sale
-- - Refund method: allow specifying refund method (default cash for backwards compat)

-- Cashier discount limit setting (percentage, e.g., 10 = 10%)
ALTER TABLE businesses
  ADD COLUMN max_discount_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (max_discount_pct >= 0 AND max_discount_pct <= 100);

-- Updated refund_sale with method parameter (for split payment refunds)
CREATE OR REPLACE FUNCTION refund_sale(p_sale_id uuid, p_items jsonb, p_reason text, p_method payment_method DEFAULT 'cash') RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b uuid := app_business(); u uuid := app_user(); sale sales%ROWTYPE; it record; si sale_items%ROWTYPE; factor numeric; line_sum numeric; amt numeric(14,2) := 0; already numeric(14,2); credit_applied numeric(14,2) := 0; newbal numeric(14,2);
  paid_by_method numeric(14,2);
BEGIN
  IF b IS NULL OR u IS NULL OR app_role() IS NULL OR app_role() NOT IN ('owner','manager') THEN
    RAISE EXCEPTION 'You do not have permission to do that.';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Choose at least one item to return';
  END IF;
  SELECT * INTO sale FROM sales WHERE id = p_sale_id AND business_id = b FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF sale.status <> 'completed' THEN RAISE EXCEPTION 'Only completed sales can be refunded'; END IF;
  SELECT COALESCE(sum(line_total), 0) INTO line_sum FROM sale_items WHERE sale_id = sale.id AND business_id = b;
  factor := CASE WHEN line_sum = 0 THEN 0 ELSE sale.total / line_sum END;
  FOR it IN SELECT (e->>'sale_item_id')::uuid AS id, (e->>'quantity')::numeric AS qty FROM jsonb_array_elements(p_items) e LOOP
    IF it.qty IS NULL OR it.qty <= 0 THEN RAISE EXCEPTION 'Quantities must be greater than zero'; END IF;
    SELECT * INTO si FROM sale_items WHERE id = it.id AND sale_id = sale.id AND business_id = b FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item not found on this sale'; END IF;
    IF it.qty > si.quantity - si.returned_quantity THEN RAISE EXCEPTION 'You cannot return more than was sold'; END IF;
    amt := amt + round(si.line_total * it.qty / si.quantity * factor, 2);
    UPDATE sale_items SET returned_quantity = returned_quantity + it.qty WHERE id = si.id;
    UPDATE inventory SET quantity_on_hand = quantity_on_hand + it.qty, updated_at = now() WHERE business_id = b AND product_id = si.product_id;
    INSERT INTO stock_movements (business_id, product_id, quantity_delta, reason, note, reference_type, reference_id, created_by)
    VALUES (b, si.product_id, it.qty, 'return', NULLIF(trim(p_reason), ''), 'sale', sale.id, u);
  END LOOP;
  SELECT COALESCE(sum(amount), 0) INTO already FROM refunds WHERE sale_id = sale.id AND business_id = b;
  IF already + amt > sale.total THEN amt := sale.total - already; END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'There is nothing to refund on those items'; END IF;
  -- Credit refund handling (FIFO: refund credit first if there's credit outstanding)
  IF sale.customer_id IS NOT NULL AND sale.credit_outstanding > 0 THEN
    credit_applied := least(amt, sale.credit_outstanding);
    PERFORM 1 FROM credit_accounts WHERE business_id = b AND customer_id = sale.customer_id FOR UPDATE;
    UPDATE sales SET credit_outstanding = credit_outstanding - credit_applied WHERE id = sale.id;
    UPDATE credit_accounts SET balance = balance - credit_applied WHERE business_id = b AND customer_id = sale.customer_id RETURNING balance INTO newbal;
    INSERT INTO credit_transactions (business_id, customer_id, sale_id, kind, amount, balance_after, note, created_by)
    VALUES (b, sale.customer_id, sale.id, 'credit_note', -credit_applied, newbal, NULLIF(trim(p_reason), ''), u);
  END IF;
  -- Ensure we don't refund more via this method than was originally paid
  SELECT COALESCE(sum(amount), 0) INTO paid_by_method FROM payments WHERE sale_id = sale.id AND business_id = b AND method = p_method AND status = 'confirmed';
  SELECT COALESCE(sum(r.amount - r.credit_applied), 0) INTO already FROM refunds r WHERE r.sale_id = sale.id AND r.method = p_method;
  IF amt - credit_applied > paid_by_method - already THEN
    RAISE EXCEPTION 'Cannot refund more than was paid via %', p_method;
  END IF;
  INSERT INTO refunds (business_id, sale_id, amount, reason, created_by, method, credit_applied) VALUES (b, sale.id, amt, NULLIF(trim(p_reason), ''), u, p_method, credit_applied);
  IF NOT EXISTS (SELECT 1 FROM sale_items WHERE sale_id = sale.id AND business_id = b AND quantity > returned_quantity) THEN UPDATE sales SET status = 'refunded' WHERE id = sale.id; END IF;
  INSERT INTO audit_logs (business_id, actor_id, action, entity, entity_id, detail) VALUES (b, u, 'sale.refunded', 'sale', sale.id, jsonb_build_object('amount', amt, 'credit_applied', credit_applied, 'reason', p_reason, 'method', p_method));
  RETURN amt;
END $$;

-- Void sale function (owner/manager only, like refunds)
CREATE FUNCTION void_sale(p_sale_id uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b uuid := app_business(); u uuid := app_user(); sale sales%ROWTYPE; it record;
BEGIN
  IF b IS NULL OR u IS NULL OR app_role() IS NULL OR app_role() NOT IN ('owner','manager') THEN
    RAISE EXCEPTION 'You do not have permission to do that.';
  END IF;
  SELECT * INTO sale FROM sales WHERE id = p_sale_id AND business_id = b FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;
  IF sale.status NOT IN ('completed', 'pending_payment') THEN
    RAISE EXCEPTION 'Only completed or pending sales can be voided';
  END IF;
  -- Restore inventory for all non-returned items
  FOR it IN SELECT id, product_id, quantity, returned_quantity FROM sale_items WHERE sale_id = sale.id AND business_id = b LOOP
    IF it.quantity > it.returned_quantity THEN
      UPDATE inventory SET quantity_on_hand = quantity_on_hand + (it.quantity - it.returned_quantity), updated_at = now()
      WHERE business_id = b AND product_id = it.product_id;
      INSERT INTO stock_movements (business_id, product_id, quantity_delta, reason, note, reference_type, reference_id, created_by)
      VALUES (b, it.product_id, it.quantity - it.returned_quantity, 'return', NULLIF(trim(p_reason), ''), 'sale', sale.id, u);
    END IF;
  END LOOP;
  -- Reverse credit if any
  IF sale.credit_outstanding > 0 THEN
    UPDATE credit_accounts SET balance = balance - sale.credit_outstanding
    WHERE business_id = b AND customer_id = sale.customer_id;
    INSERT INTO credit_transactions (business_id, customer_id, sale_id, kind, amount, balance_after, method, created_by)
    SELECT b, sale.customer_id, sale.id, 'credit_note', -sale.credit_outstanding, balance - sale.credit_outstanding, 'credit', u
    FROM credit_accounts WHERE business_id = b AND customer_id = sale.customer_id;
  END IF;
  -- Mark payments as cancelled (don't delete - audit trail)
  UPDATE payments SET status = 'cancelled' WHERE sale_id = sale.id AND business_id = b AND status = 'confirmed';
  UPDATE sales SET status = 'voided', completed_at = now() WHERE id = sale.id;
  INSERT INTO audit_logs (business_id, actor_id, action, entity, entity_id, detail)
  VALUES (b, u, 'sale.voided', 'sale', sale.id, jsonb_build_object('reason', p_reason, 'total', sale.total, 'credit_reversed', sale.credit_outstanding));
END $$;

-- Updated complete_sale with VAT, credit, AND cashier discount limit enforcement
CREATE OR REPLACE FUNCTION complete_sale(
  p_client_uuid uuid, p_items jsonb, p_discount numeric,
  p_cash_tendered numeric, p_customer_id uuid, p_credit_amount numeric
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b uuid := app_business(); u uuid := app_user(); s_id uuid; existing uuid; branch uuid; it record; prod products%ROWTYPE; acct credit_accounts%ROWTYPE; biz businesses%ROWTYPE;
  gross numeric(14,2) := 0; line_disc numeric(14,2) := 0; line numeric(14,2); gross_line numeric(14,2); std_net numeric(14,2) := 0; v_net numeric(14,2); sale_disc numeric(14,2);
  v_tax numeric(14,2) := 0; v_total numeric(14,2); recno bigint; credit numeric(14,2) := COALESCE(p_credit_amount, 0); cash_due numeric(14,2); due date;
  role text := app_role(); max_disc numeric(5,2);
BEGIN
  IF b IS NULL OR u IS NULL OR role IS NULL THEN RAISE EXCEPTION 'You do not have permission to do that.'; END IF;
  IF p_client_uuid IS NOT NULL THEN
    SELECT id INTO existing FROM sales WHERE business_id = b AND client_uuid = p_client_uuid;
    IF FOUND THEN RETURN existing; END IF;
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Add at least one item to the sale';
  END IF;
  IF COALESCE(p_discount, 0) < 0 THEN RAISE EXCEPTION 'Discount cannot be negative'; END IF;
  IF credit < 0 THEN RAISE EXCEPTION 'The credit amount cannot be negative'; END IF;
  SELECT * INTO biz FROM businesses WHERE id = b;
  IF p_customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer_id AND business_id = b) THEN
    RAISE EXCEPTION 'Customer not found'; END IF;
  IF credit > 0 THEN
    IF p_customer_id IS NULL THEN RAISE EXCEPTION 'Choose a customer to sell on credit'; END IF;
    SELECT * INTO acct FROM credit_accounts WHERE business_id = b AND customer_id = p_customer_id FOR UPDATE;
    IF NOT FOUND OR acct.credit_limit <= 0 THEN RAISE EXCEPTION 'This customer does not have a credit account'; END IF;
    IF EXISTS (SELECT 1 FROM sales WHERE business_id = b AND customer_id = p_customer_id AND credit_outstanding > 0 AND due_date < current_date) THEN
      RAISE EXCEPTION 'This customer has overdue credit. Collect payment before selling more on credit';
    END IF;
    due := current_date + acct.terms_days;
  END IF;
  SELECT id INTO branch FROM branches WHERE business_id = b AND is_default LIMIT 1;
  INSERT INTO sales (business_id, branch_id, customer_id, salesperson_id, status, client_uuid)
  VALUES (b, branch, p_customer_id, u, 'draft', p_client_uuid) RETURNING id INTO s_id;
  FOR it IN SELECT (e->>'product_id')::uuid AS product_id, (e->>'quantity')::numeric AS qty, COALESCE((e->>'discount')::numeric, 0) AS disc
            FROM jsonb_array_elements(p_items) e ORDER BY 1 LOOP
    IF it.qty IS NULL OR it.qty <= 0 THEN RAISE EXCEPTION 'Quantities must be greater than zero'; END IF;
    IF it.disc < 0 THEN RAISE EXCEPTION 'Discount cannot be negative'; END IF;
    SELECT * INTO prod FROM products WHERE id = it.product_id AND business_id = b AND active;
    IF NOT FOUND THEN RAISE EXCEPTION 'A product in this sale is no longer available'; END IF;
    UPDATE inventory SET quantity_on_hand = quantity_on_hand - it.qty, updated_at = now()
    WHERE business_id = b AND product_id = prod.id AND quantity_on_hand >= it.qty;
    IF NOT FOUND THEN RAISE EXCEPTION 'Not enough stock for %', prod.name; END IF;
    gross_line := round(prod.selling_price * it.qty, 2);
    line := gross_line - it.disc;
    IF line < 0 THEN RAISE EXCEPTION 'The discount on % is larger than the line total', prod.name; END IF;
    INSERT INTO sale_items (business_id, sale_id, product_id, quantity, unit_price, unit_cost, discount, line_total, product_name, product_sku)
    VALUES (b, s_id, prod.id, it.qty, prod.selling_price, prod.cost_price, it.disc, line, prod.name, prod.sku);
    INSERT INTO stock_movements (business_id, product_id, quantity_delta, reason, reference_type, reference_id, created_by)
    VALUES (b, prod.id, -it.qty, 'sale', 'sale', s_id, u);
    gross := gross + gross_line; line_disc := line_disc + it.disc;
    IF prod.tax_class = 'standard' THEN std_net := std_net + line; END IF;
  END LOOP;
  v_net := gross - line_disc;
  sale_disc := COALESCE(p_discount, 0);
  -- Cashier discount limit enforcement
  IF role = 'cashier' THEN
    SELECT max_discount_pct INTO max_disc FROM businesses WHERE id = b;
    IF max_disc > 0 AND v_net > 0 AND (sale_disc / v_net * 100) > max_disc THEN
      RAISE EXCEPTION 'Discount exceeds the allowed limit of %%% for your role', max_disc;
    END IF;
  END IF;
  IF v_net - sale_disc < 0 THEN RAISE EXCEPTION 'The discount is larger than the sale total'; END IF;
  IF biz.vat_registered AND v_net > 0 THEN
    IF biz.prices_include_vat THEN
      v_tax := round(std_net * (v_net - sale_disc) * biz.vat_rate / (v_net * (100 + biz.vat_rate)), 2);
      v_total := v_net - sale_disc;
    ELSE
      v_tax := round(std_net * (v_net - sale_disc) * biz.vat_rate / (v_net * 100), 2);
      v_total := v_net - sale_disc + v_tax;
    END IF;
  ELSE
    v_total := v_net - sale_disc;
  END IF;
  IF credit > v_total THEN RAISE EXCEPTION 'The credit amount is more than the sale total'; END IF;
  IF credit > 0 AND acct.balance + credit > acct.credit_limit THEN
    RAISE EXCEPTION 'Credit limit exceeded. This customer can take up to KES % on credit', to_char(acct.credit_limit - acct.balance, 'FM999,999,990.00');
  END IF;
  cash_due := v_total - credit;
  -- Split payments: we only create the cash payment here if cash_due > 0.
  -- Additional payment methods (card, mpesa, bank_transfer) will be added via separate API calls.
  INSERT INTO receipt_counters (business_id, last_no) VALUES (b, 1)
  ON CONFLICT (business_id) DO UPDATE SET last_no = receipt_counters.last_no + 1 RETURNING last_no INTO recno;
  UPDATE sales SET subtotal = gross, discount_total = line_disc + sale_disc, tax_total = v_tax, total = v_total,
         vat_rate = CASE WHEN biz.vat_registered THEN biz.vat_rate END, vat_inclusive = CASE WHEN biz.vat_registered THEN biz.prices_include_vat END,
         receipt_no = 'R-' || lpad(recno::text, 6, '0'), status = 'completed', completed_at = now(),
         due_date = CASE WHEN credit > 0 THEN due END, credit_outstanding = credit WHERE id = s_id;
  IF cash_due > 0 THEN
    IF COALESCE(p_cash_tendered, 0) < cash_due THEN RAISE EXCEPTION 'Cash received is less than the amount due'; END IF;
    INSERT INTO payments (business_id, sale_id, customer_id, method, status, amount, tendered, change_given, paid_at, created_by)
    VALUES (b, s_id, p_customer_id, 'cash', 'confirmed', cash_due, p_cash_tendered, p_cash_tendered - cash_due, now(), u);
  END IF;
  IF credit > 0 THEN
    INSERT INTO payments (business_id, sale_id, customer_id, method, status, amount, paid_at, created_by)
    VALUES (b, s_id, p_customer_id, 'credit', 'confirmed', credit, now(), u);
    UPDATE credit_accounts SET balance = balance + credit WHERE id = acct.id;
    INSERT INTO credit_transactions (business_id, customer_id, sale_id, kind, amount, balance_after, method, created_by)
    VALUES (b, p_customer_id, s_id, 'sale', credit, acct.balance + credit, 'credit', u);
  END IF;
  INSERT INTO audit_logs (business_id, actor_id, action, entity, entity_id, detail)
  VALUES (b, u, 'sale.completed', 'sale', s_id, jsonb_build_object('total', v_total, 'tax', v_tax, 'discount', line_disc + sale_disc, 'credit', credit));
  RETURN s_id;
END $$;