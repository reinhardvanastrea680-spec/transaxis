import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Deleting an account or an organisation, in a way the database actually
 * allows.
 *
 * The admin platform can remove an account and, with it, the organisation it
 * owns. The first version of that action failed in two ways, and both were
 * silent:
 *
 *   1. It deleted the auth user first. That cascades to the profile row, but
 *      several tables point at the profile with a plain foreign key and no
 *      `on delete` clause — a dispatch's `assigned_to`, its `created_by`, an
 *      audit log's `actor_id`, a stock movement's `performed_by`. Postgres
 *      refuses the whole delete the moment one of those still points at the
 *      profile, so any account with history could not be deleted at all.
 *
 *   2. It deleted the organisation with `.eq("org_id", orgId)`. The
 *      `organizations` table has no `org_id` column — its key is `id`. So the
 *      request was rejected with "column organizations.org_id does not exist",
 *      the error was swallowed, and the organisation row survived.
 *
 *      The same was true of `dispatch_items`, which reaches the organisation
 *      through its dispatch rather than holding an `org_id` of its own.
 *
 * The order below is therefore not cosmetic. It is the only order Postgres
 * accepts:
 *
 *   - clear the references to the profile, so the profile can go;
 *   - remove the rows that block the rest — `dispatch_items` holds its
 *     product with `on delete restrict`, so it must go before the products;
 *   - remove the organisation, which cascades to everything else.
 *
 * Deleting the organisation row itself is the single statement that clears
 * the rest, because every organisation-scoped table cascades from it.
 */

/**
 * The columns that point at a profile and would block its deletion.
 *
 * These are the foreign keys declared without an `on delete` clause, so
 * Postgres refuses to delete the profile while any of them still names it.
 *
 * A column with `on delete set null` — `dispatches.confirmed_by` — is not
 * here: it does not block anything, and the database clears it itself.
 */
export const PROFILE_REFERENCES: ReadonlyArray<
  { table: string; column: string }
> = [
  { table: "dispatches", column: "assigned_to" },
  { table: "dispatches", column: "created_by" },
  { table: "audit_logs", column: "actor_id" },
  { table: "stock_movements", column: "performed_by" },
  { table: "dispatch_pods", column: "uploaded_by" },
];

/**
 * The tables that hold rows for an organisation.
 *
 * Two names are deliberately absent.
 *
 * `dispatch_items` belongs to a dispatch, and the dispatch cascades to it.
 * It is deleted with the dispatch instead.
 *
 * `product_stock` is a VIEW over `products` and `stock_movements`, not a
 * table. Postgres refuses to write to a view, so asking to delete it fails
 * with "cannot delete from view". It goes on its own when the products and
 * movements behind it are deleted.
 */
export const ORG_SCOPED_TABLES: ReadonlyArray<string> = [
  "dispatch_pods",
  "dispatches",
  "stock_movements",
  "products",
  "warehouses",
  "vehicles",
  "audit_logs",
];

/**
 * The tables that must be emptied before the organisation row can go.
 *
 * `dispatch_items` is the one that matters: it holds its product with
 * `on delete restrict`, so a product cannot be deleted while a line item
 * still points at it. Deleting the dispatches first removes the line items
 * with them.
 */
export const ORG_DELETE_ORDER: ReadonlyArray<string> = [
  "dispatch_items",
  "dispatch_pods",
  "dispatches",
  "stock_movements",
  "products",
  "warehouses",
  "vehicles",
  "audit_logs",
];

export type DeleteOutcome = {
  ok: boolean;
  /** What was removed, for the administrator to see. */
  cleared: string[];
  /** What could not be removed, if anything. */
  errors: string[];
};

/**
 * Removes an organisation and everything belonging to it.
 *
 * The organisation row is deleted last and on its own, because deleting it
 * cascades to the tables that still hold rows. Deleting the tables first is
 * belt and braces: it means a failure part-way through leaves the
 * organisation in a known state rather than an unknown one.
 */
export async function deleteOrganisationData(
  service: SupabaseClient,
  orgId: string,
): Promise<DeleteOutcome> {
  const cleared: string[] = [];
  const errors: string[] = [];

  // The line items have to go before the products, because they hold the
  // product with `on delete restrict`.
  const { data: dispatches } = await service
    .from("dispatches")
    .select("id")
    .eq("org_id", orgId);

  const dispatchIds = (dispatches ?? []).map((row) => row.id);

  for (const table of ORG_DELETE_ORDER) {
    if (table === "dispatch_items") {
      if (dispatchIds.length === 0) {
        cleared.push(table);
        continue;
      }
      // Line items are reached through their dispatch.
      const { error } = await service
        .from(table)
        .delete()
        .in("dispatch_id", dispatchIds);
      if (error) errors.push(`${table}: ${error.message}`);
      else cleared.push(table);
      continue;
    }

    const { error } = await service.from(table).delete().eq("org_id", orgId);
    if (error) errors.push(`${table}: ${error.message}`);
    else cleared.push(table);
  }

  // The organisation row itself. Its key is `id`, not `org_id`.
  const { error: orgError } = await service.from("organizations").delete().eq("id", orgId);
  if (orgError) errors.push(`organizations: ${orgError.message}`);
  else cleared.push("organizations");

  return { ok: errors.length === 0, cleared, errors };
}

/**
 * Clears the rows that point at a profile, so the profile can be deleted.
 *
 * The history is kept — a dispatch that happened is still a dispatch that
 * happened — but it no longer names somebody who no longer has an account.
 */
export async function clearProfileReferences(
  service: SupabaseClient,
  profileId: string,
): Promise<{ cleared: string[]; errors: string[] }> {
  const cleared: string[] = [];
  const errors: string[] = [];

  for (const { table, column } of PROFILE_REFERENCES) {
    const { error } = await service
      .from(table)
      .update({ [column]: null })
      .eq(column, profileId);
    if (error) errors.push(`${table}.${column}: ${error.message}`);
    else cleared.push(`${table}.${column}`);
  }

  return { cleared, errors };
}
