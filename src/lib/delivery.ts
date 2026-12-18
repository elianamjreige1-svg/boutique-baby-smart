import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useDeliveryFees() {
  return useQuery({
    queryKey: ["delivery-fee"],
    queryFn: async () => {
      const { data, error } = await supabase.from("store_settings").select("delivery_fee, fast_delivery_fee").eq("id", 1).single();
      if (error) throw new Error("Could not load delivery fees");
      return { normal: Number(data.delivery_fee), fast: Number(data.fast_delivery_fee) };
    },
  });
}
