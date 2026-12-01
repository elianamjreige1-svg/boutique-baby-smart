ALTER TABLE public.accounting_settings ADD COLUMN balance_adjustment numeric NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.accounting_settings.balance_adjustment IS 'Admin adjustment: balance = adjusted income - expenses + balance_adjustment.';

CREATE OR REPLACE FUNCTION public.set_balance_total(_total numeric) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE base_balance numeric;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
  IF _total IS NULL OR _total < -9999999999.99 OR _total > 9999999999.99 OR _total <> round(_total, 2) THEN RAISE EXCEPTION 'Invalid balance'; END IF;
  PERFORM pg_advisory_xact_lock(872634109);
  SELECT
    coalesce((SELECT sum(total) FROM public.orders WHERE status IN ('confirmed', 'shipped', 'picked-up')), 0)
    + coalesce((SELECT income_adjustment FROM public.accounting_settings WHERE id = 1), 0)
    - coalesce((SELECT sum(amount) FROM public.accounting_expenses), 0)
  INTO base_balance;
  INSERT INTO public.accounting_settings(id, balance_adjustment, updated_at) VALUES (1, _total - base_balance, now())
  ON CONFLICT (id) DO UPDATE SET balance_adjustment = EXCLUDED.balance_adjustment, updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.set_balance_total(numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_balance_total(numeric) TO authenticated, service_role;