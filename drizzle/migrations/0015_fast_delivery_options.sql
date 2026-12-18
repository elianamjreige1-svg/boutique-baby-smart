ALTER TABLE public.store_settings ADD COLUMN fast_delivery_fee numeric NOT NULL DEFAULT 6.60 CHECK (fast_delivery_fee >= 0 AND fast_delivery_fee < 'Infinity'::numeric);
ALTER TABLE public.orders ADD COLUMN delivery_type text NOT NULL DEFAULT 'normal' CHECK (delivery_type IN ('normal', 'fast'));
ALTER TABLE public.orders ADD COLUMN delivery_fee numeric CHECK (delivery_fee >= 0 AND delivery_fee < 'Infinity'::numeric);
COMMENT ON COLUMN public.orders.delivery_fee IS 'Delivery fee charged at order placement; NULL for historical orders. Excluded from orders.total and accounting.';