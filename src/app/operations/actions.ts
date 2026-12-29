"use server";

import { revalidatePath } from "next/cache";
import { createClient as createServiceClient } from "@supabase/supabase-js";

import { currentActor } from "@/lib/agent-tools";
import { can } from "@/lib/permissions";
import { supabaseUrl } from "@/lib/supabase/server-keys";

function serviceClient() {
  const url = supabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createServiceClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function receivePurchaseOrder(args: {
  receiptId: string;
  purchaseOrderId: string;
  quantity: number;
}): Promise<{ ok: boolean; reason: string; quantityReceived?: number }> {
  const actor = await currentActor();
  if (!actor || actor.kind !== "user" || !actor.orgId) {
    return { ok: false, reason: "Sign in with an organisation account to record a receipt." };
  }
  if (!can(actor.role, "inventory.manage")) {
    return { ok: false, reason: "Your role may not receive stock." };
  }
  if (!Number.isInteger(args.quantity) || args.quantity <= 0 || args.quantity > 2_147_483_647) {
    return { ok: false, reason: "Receipt quantity must be a positive whole number." };
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuid.test(args.receiptId) || !uuid.test(args.purchaseOrderId)) {
    return { ok: false, reason: "The purchase order or receipt id is invalid." };
  }

  const service = serviceClient();
  if (!service) return { ok: false, reason: "The server is not configured." };

  const { data, error } = await service.rpc("receive_purchase_order", {
    p_receipt_id: args.receiptId,
    p_purchase_order_id: args.purchaseOrderId,
    p_org_id: actor.orgId,
    p_received_by: actor.userId,
    p_quantity: args.quantity,
  });
  if (error) return { ok: false, reason: error.message };

  const result = data as { quantity_received?: number; duplicate?: boolean } | null;
  revalidatePath("/operations");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  revalidatePath("/reports");

  return {
    ok: true,
    quantityReceived: result?.quantity_received,
    reason: result?.duplicate
      ? "This receipt was already recorded; stock was not added a second time."
      : `${args.quantity} received unit(s) recorded. On-hand stock has been updated from the stock-movement ledger.`,
  };
}
