CREATE FUNCTION public.get_total_stock_value()
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT COALESCE(SUM(GREATEST(p.stock, 0) * prices.original_price), 0)
    FROM public.products AS p
    JOIN public.product_original_prices AS prices ON prices.product_id = p.id
  );
END;
$$;

COMMENT ON FUNCTION public.get_total_stock_value() IS 'Admin-only aggregate of remaining stock quantities multiplied by confidential original prices; missing original prices contribute zero.';
REVOKE ALL ON FUNCTION public.get_total_stock_value() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_total_stock_value() TO authenticated;