ALTER TABLE public.orders ADD COLUMN revision integer NOT NULL DEFAULT 0;
CREATE FUNCTION public.bump_order_revision() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.revision := OLD.revision + 1; RETURN NEW; END $$;
CREATE TRIGGER orders_revision BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.bump_order_revision();

-- All order inventory changes lock products in the same order and commit together.
CREATE FUNCTION public.apply_order_stock(_old jsonb, _new jsonb) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE p record; d record; net integer; ss jsonb; available integer;
BEGIN
 IF auth.role() <> 'service_role' AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 FOR p IN SELECT * FROM public.products WHERE id IN (
   SELECT (x->>'product_id')::uuid FROM jsonb_array_elements(_old || _new) x WHERE x->>'product_id' IS NOT NULL
 ) ORDER BY id FOR UPDATE LOOP
   SELECT COALESCE(sum(q),0)::integer INTO net FROM (
     SELECT (x->>'quantity')::integer q FROM jsonb_array_elements(_new) x WHERE x->>'product_id'=p.id::text
     UNION ALL SELECT -(x->>'quantity')::integer FROM jsonb_array_elements(_old) x WHERE x->>'product_id'=p.id::text
   ) a;
   IF net > p.stock THEN RAISE EXCEPTION '%: only % items available', p.name, greatest(p.stock,0); END IF;
   ss := p.size_stock;
   FOR d IN SELECT size, sum(q)::integer AS delta FROM (
     SELECT x->>'size' size, (x->>'quantity')::integer q FROM jsonb_array_elements(_new) x WHERE x->>'product_id'=p.id::text
     UNION ALL SELECT x->>'size', -(x->>'quantity')::integer FROM jsonb_array_elements(_old) x WHERE x->>'product_id'=p.id::text
   ) a GROUP BY size LOOP
     IF d.delta > 0 THEN
       IF NOT p.active THEN RAISE EXCEPTION '% is no longer available', p.name; END IF;
       IF ss <> '{}'::jsonb AND (d.size IS NULL OR NOT (ss ? d.size) OR NOT d.size = ANY(p.sizes)) THEN
         RAISE EXCEPTION '%: select an available age range', p.name;
       END IF;
     END IF;
     IF d.size IS NOT NULL AND ss ? d.size THEN
       available := COALESCE((ss->>d.size)::integer,0);
       IF d.delta > available THEN RAISE EXCEPTION '% (%): only % items available', p.name, d.size, greatest(available,0); END IF;
       ss := jsonb_set(ss, ARRAY[d.size], to_jsonb(available-d.delta));
     END IF;
   END LOOP;
   UPDATE public.products SET stock = stock-net, size_stock=ss WHERE id=p.id;
 END LOOP;
END $$;

CREATE FUNCTION public.edit_admin_order(_order_id uuid, _revision integer, _order jsonb, _items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE o public.orders; p public.products; previous public.order_items; x jsonb; line jsonb; lines jsonb := '[]'; old_lines jsonb; fee numeric; v_total numeric; dtype text; new_status text;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=_order_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order no longer exists'; END IF;
 IF o.revision <> _revision THEN RAISE EXCEPTION 'This order changed. Close the editor and reopen it before saving.'; END IF;
 IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Keep at least one product in the order'; END IF;
 v_total := (_order->>'total')::numeric; dtype := _order->>'delivery_type'; new_status := _order->>'status';
 IF v_total IS NULL OR v_total < 0 OR v_total > 9999999999.99 OR v_total <> round(v_total,2) THEN RAISE EXCEPTION 'Enter a valid order total'; END IF;
 IF dtype NOT IN ('normal','fast') OR new_status NOT IN ('pending','confirmed','shipped','picked-up') THEN RAISE EXCEPTION 'Invalid delivery or status'; END IF;
 SELECT COALESCE(jsonb_agg(to_jsonb(i)),'[]') INTO old_lines FROM public.order_items i WHERE order_id=o.id;
 -- Lock inventory before reading prices. apply_order_stock takes the same locks.
 PERFORM id FROM public.products WHERE id IN (
   SELECT (v->>'product_id')::uuid FROM jsonb_array_elements(old_lines || _items) v WHERE v->>'product_id' IS NOT NULL
 ) ORDER BY id FOR UPDATE;
 FOR x IN SELECT value FROM jsonb_array_elements(_items) LOOP
   IF (x->>'quantity')::integer NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Quantity must be between 1 and 50'; END IF;
   IF x->>'id' IS NOT NULL THEN
     SELECT * INTO previous FROM public.order_items WHERE id=(x->>'id')::uuid AND order_id=o.id;
     IF NOT FOUND THEN RAISE EXCEPTION 'Order item no longer exists'; END IF;
     IF EXISTS (SELECT 1 FROM jsonb_array_elements(lines) l WHERE l->>'id'=x->>'id') THEN RAISE EXCEPTION 'Duplicate order item'; END IF;
     IF previous.product_id IS DISTINCT FROM (x->>'product_id')::uuid THEN RAISE EXCEPTION 'Remove the old product before adding a replacement'; END IF;
     IF previous.product_id IS NULL AND ((x->>'quantity')::integer > previous.quantity OR (x->>'size') IS DISTINCT FROM previous.size) THEN RAISE EXCEPTION 'A deleted product can only be reduced or removed'; END IF;
     line := jsonb_build_object('id',previous.id,'product_id',previous.product_id,'product_name',previous.product_name,'price',previous.price,'size',x->>'size','quantity',(x->>'quantity')::integer);
   ELSE
     SELECT * INTO p FROM public.products WHERE id=(x->>'product_id')::uuid;
     IF NOT FOUND OR NOT p.active THEN RAISE EXCEPTION 'A product is no longer available'; END IF;
     line := jsonb_build_object('id',gen_random_uuid(),'product_id',p.id,'product_name',p.name,'price',COALESCE(p.sale_price,p.price),'size',x->>'size','quantity',(x->>'quantity')::integer);
   END IF;
   lines := lines || jsonb_build_array(line);
 END LOOP;
 PERFORM public.apply_order_stock(old_lines,lines);
 IF v_total >= 100 THEN fee := 0;
 ELSIF dtype=o.delivery_type AND o.delivery_fee > 0 THEN fee := o.delivery_fee;
 ELSE SELECT CASE WHEN dtype='fast' THEN fast_delivery_fee ELSE delivery_fee END INTO fee FROM public.store_settings WHERE id=1; END IF;
 IF fee IS NULL THEN RAISE EXCEPTION 'Could not check delivery fees'; END IF;
 DELETE FROM public.order_items WHERE order_id=o.id;
 INSERT INTO public.order_items (id,order_id,product_id,product_name,size,price,quantity)
 SELECT (l->>'id')::uuid,o.id,(l->>'product_id')::uuid,l->>'product_name',l->>'size',(l->>'price')::numeric,(l->>'quantity')::integer FROM jsonb_array_elements(lines) l;
 UPDATE public.orders SET customer_name=trim(_order->>'customer_name'), phone=trim(_order->>'phone'), address=trim(_order->>'address'), city=trim(_order->>'city'), notes=COALESCE(_order->>'notes',''), total=v_total, delivery_type=dtype, delivery_fee=fee, status=new_status,
 confirmed_at=CASE WHEN new_status IN ('confirmed','shipped') THEN COALESCE(o.confirmed_at,now()) ELSE o.confirmed_at END,
 shipped_at=CASE WHEN new_status='shipped' THEN COALESCE(o.shipped_at,now()) ELSE o.shipped_at END,
 picked_up_at=CASE WHEN new_status='picked-up' THEN COALESCE(o.picked_up_at,now()) ELSE o.picked_up_at END
 WHERE id=o.id;
 RETURN jsonb_build_object('id',o.id,'total',v_total,'deliveryFee',fee);
END $$;

CREATE FUNCTION public.remove_admin_order(_order_id uuid, _revision integer, _restore_stock boolean) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE o public.orders; lines jsonb;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Admin access required'; END IF;
 SELECT * INTO o FROM public.orders WHERE id=_order_id FOR UPDATE;
 IF NOT FOUND OR o.revision <> _revision THEN RAISE EXCEPTION 'This order changed. Refresh before removing it.'; END IF;
 IF _restore_stock AND o.status IN ('shipped','picked-up') THEN RAISE EXCEPTION 'Shipped or picked-up orders cannot be cancelled.'; END IF;
 IF NOT _restore_stock AND o.status NOT IN ('shipped','picked-up') THEN RAISE EXCEPTION 'Cancel this order to restore stock.'; END IF;
 IF _restore_stock THEN
 SELECT COALESCE(jsonb_agg(to_jsonb(i)),'[]') INTO lines FROM public.order_items i WHERE order_id=o.id;
 PERFORM public.apply_order_stock(lines,'[]');
 END IF;
 DELETE FROM public.orders WHERE id=o.id;
END $$;

CREATE FUNCTION public.place_stock_order(_order jsonb, _items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE p public.products; x jsonb; lines jsonb := '[]'; total numeric := 0; fee numeric; oid uuid; dtype text;
BEGIN
 IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'Server access required'; END IF;
 PERFORM id FROM public.products WHERE id IN (SELECT (v->>'productId')::uuid FROM jsonb_array_elements(_items) v) ORDER BY id FOR UPDATE;
 FOR x IN SELECT value FROM jsonb_array_elements(_items) LOOP
   SELECT * INTO p FROM public.products WHERE id=(x->>'productId')::uuid;
   IF NOT FOUND OR NOT p.active THEN RAISE EXCEPTION 'A product in your cart is no longer available'; END IF;
   lines := lines || jsonb_build_array(jsonb_build_object('product_id',p.id,'product_name',p.name,'size',x->>'size','price',COALESCE(p.sale_price,p.price),'quantity',(x->>'quantity')::integer));
   total := total + COALESCE(p.sale_price,p.price)*(x->>'quantity')::integer;
 END LOOP;
 dtype := COALESCE(_order->>'delivery_type','normal');
 SELECT CASE WHEN total>=100 THEN 0 WHEN dtype='fast' THEN fast_delivery_fee ELSE delivery_fee END INTO fee FROM public.store_settings WHERE id=1;
 IF fee IS NULL THEN RAISE EXCEPTION 'Could not check delivery fees, please try again'; END IF;
 IF _order->>'expected_delivery_fee' IS NOT NULL AND (_order->>'expected_delivery_fee')::numeric <> fee THEN RAISE EXCEPTION 'Delivery fees have changed. Please review your updated total before placing your order.'; END IF;
 PERFORM public.apply_order_stock('[]',lines);
 INSERT INTO public.orders(customer_name,phone,address,city,notes,total,delivery_type,delivery_fee,payment_method)
 VALUES (_order->>'customer_name',_order->>'phone',_order->>'address',_order->>'city',COALESCE(_order->>'notes',''),total,dtype,fee,'cash_on_delivery') RETURNING id INTO oid;
 INSERT INTO public.order_items(order_id,product_id,product_name,size,price,quantity)
 SELECT oid,(l->>'product_id')::uuid,l->>'product_name',l->>'size',(l->>'price')::numeric,(l->>'quantity')::integer FROM jsonb_array_elements(lines) l;
 RETURN jsonb_build_object('id',oid,'total',total,'deliveryFee',fee,'totalToPay',total+fee);
END $$;

REVOKE ALL ON FUNCTION public.apply_order_stock(jsonb,jsonb), public.edit_admin_order(uuid,integer,jsonb,jsonb), public.remove_admin_order(uuid,integer,boolean), public.place_stock_order(jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_order_stock(jsonb,jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.edit_admin_order(uuid,integer,jsonb,jsonb), public.remove_admin_order(uuid,integer,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.place_stock_order(jsonb,jsonb) TO service_role;

CREATE FUNCTION public.touch_order_items_revision() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 UPDATE public.orders SET revision=revision WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.order_id ELSE NEW.order_id END;
 RETURN NULL;
END $$;
CREATE TRIGGER order_items_revision AFTER INSERT OR UPDATE OR DELETE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.touch_order_items_revision();
