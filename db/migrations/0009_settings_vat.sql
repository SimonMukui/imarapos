-- Business settings (contact, KRA PIN, receipt footer) and VAT: registration, rate, inclusive/exclusive pricing, per-product tax class.
ALTER TABLE businesses
  ADD COLUMN phone text, ADD COLUMN email text, ADD COLUMN address text, ADD COLUMN kra_pin text, ADD COLUMN receipt_footer text,
  ADD COLUMN vat_registered boolean NOT NULL DEFAULT false,
  ADD COLUMN vat_rate numeric(5,2) NOT NULL DEFAULT 16 CHECK (vat_rate >= 0 AND vat_rate <= 100),
  ADD COLUMN prices_include_vat boolean NOT NULL DEFAULT true;
ALTER TABLE products ADD COLUMN tax_class text NOT NULL DEFAULT 'standard' CHECK (tax_class IN ('standard', 'zero_rated', 'exempt'));
ALTER TABLE sales ADD COLUMN vat_rate numeric(5,2), ADD COLUMN vat_inclusive boolean;

-- Same as 0006's complete_sale, now VAT-aware. VAT applies to standard-rated lines only, after sale-level discount is spread across lines.
CREATE OR REPLACE FUNCTION complete_sale(p_client_uuid uuid, p_items jsonb, p_discount numeric, p_cash_tendered numeric, p_customer_id uuid, p_credit_amount numeric) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b uuid := app_business(); u uuid := app_user(); s_id uuid; existing uuid; branch uuid; it record; prod products%ROWTYPE; acct credit_accounts%ROWTYPE; biz businesses%ROWTYPE;
  gross numeric(14,2) := 0; line_disc numeric(14,2) := 0; line numeric(14,2); gross_line numeric(14,2); std_net numeric(14,2) := 0; v_net numeric(14,2); sale_disc numeric(14,2);
  v_tax numeric(14,2) := 0; v_total numeric(14,2); recno bigint; credit numeric(14,2) := COALESCE(p_credit_amount, 0); cash_due numeric(14,2); due date;
BEGIN
  IF b IS NULL OR u IS NULL OR app_role() IS NULL THEN RAISE EXCEPTION 'You do not have permission to do that.'; END IF;
  IF p_client_uuid IS NOT NULL THEN
    SELECT id INTO existing FROM sales WHERE business_id = b AND client_uuid = p_client_uuid;
    IF FOUND THEN RETURN existing; END IF;
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'Add at least one item to the sale'; END IF;
  IF COALESCE(p_discount, 0) < 0 THEN RAISE EXCEPTION 'Discount cannot be negative'; END IF;
  IF credit < 0 THEN RAISE EXCEPTION 'The credit amount cannot be negative'; END IF;
  SELECT * INTO biz FROM businesses WHERE id = b;
  IF p_customer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM customers WHERE id = p_customer_id AND business_id = b) THEN RAISE EXCEPTION 'Customer not found'; END IF;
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
  INSERT INTO sales (business_id, branch_id, customer_id, salesperson_id, status, client_uuid) VALUES (b, branch, p_customer_id, u, 'draft', p_client_uuid) RETURNING id INTO s_id;
  FOR it IN SELECT (e->>'product_id')::uuid AS product_id, (e->>'quantity')::numeric AS qty, COALESCE((e->>'discount')::numeric, 0) AS disc FROM jsonb_array_elements(p_items) e ORDER BY 1 LOOP
    IF it.qty IS NULL OR it.qty <= 0 THEN RAISE EXCEPTION 'Quantities must be greater than zero'; END IF;
    IF it.disc < 0 THEN RAISE EXCEPTION 'Discount cannot be negative'; END IF;
    SELECT * INTO prod FROM products WHERE id = it.product_id AND business_id = b AND active;
    IF NOT FOUND THEN RAISE EXCEPTION 'A product in this sale is no longer available'; END IF;
    UPDATE inventory SET quantity_on_hand = quantity_on_hand - it.qty, updated_at = now() WHERE business_id = b AND product_id = prod.id AND quantity_on_hand >= it.qty;
    IF NOT FOUND THEN RAISE EXCEPTION 'Not enough stock for %', prod.name; END IF;
    gross_line := round(prod.selling_price * it.qty, 2);
    line := gross_line - it.disc;
    IF line < 0 THEN RAISE EXCEPTION 'The discount on % is larger than the line total', prod.name; END IF;
    INSERT INTO sale_items (business_id, sale_id, product_id, quantity, unit_price, unit_cost, discount, line_total, product_name, product_sku)
    VALUES (b, s_id, prod.id, it.qty, prod.selling_price, prod.cost_price, it.disc, line, prod.name, prod.sku);
    INSERT INTO stock_movements (business_id, product_id, quantity_delta, reason, reference_type, reference_id, created_by) VALUES (b, prod.id, -it.qty, 'sale', 'sale', s_id, u);
    gross := gross + gross_line; line_disc := line_disc + it.disc;
    IF prod.tax_class = 'standard' THEN std_net := std_net + line; END IF;
  END LOOP;
  v_net := gross - line_disc;
  sale_disc := COALESCE(p_discount, 0);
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
  IF cash_due > 0 AND COALESCE(p_cash_tendered, 0) < cash_due THEN RAISE EXCEPTION 'Cash received is less than the amount due'; END IF;
  INSERT INTO receipt_counters (business_id, last_no) VALUES (b, 1) ON CONFLICT (business_id) DO UPDATE SET last_no = receipt_counters.last_no + 1 RETURNING last_no INTO recno;
  UPDATE sales SET subtotal = gross, discount_total = line_disc + sale_disc, tax_total = v_tax, total = v_total,
         vat_rate = CASE WHEN biz.vat_registered THEN biz.vat_rate END, vat_inclusive = CASE WHEN biz.vat_registered THEN biz.prices_include_vat END,
         receipt_no = 'R-' || lpad(recno::text, 6, '0'), status = 'completed', completed_at = now(),
         due_date = CASE WHEN credit > 0 THEN due END, credit_outstanding = credit WHERE id = s_id;
  IF cash_due > 0 THEN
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
  INSERT INTO audit_logs (business_id, actor_id, action, entity, entity_id, detail) VALUES (b, u, 'sale.completed', 'sale', s_id, jsonb_build_object('total', v_total, 'tax', v_tax, 'discount', line_disc + sale_disc, 'credit', credit));
  RETURN s_id;
END $$;
