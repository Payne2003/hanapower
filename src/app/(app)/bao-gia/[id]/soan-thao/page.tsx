import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getQuoteDetail } from "@/lib/quotes";
import { UUID_RE } from "@/lib/sales-ui";
import { NoAccess } from "@/components/data-table";
import { QuoteBuilder, type CatalogItem } from "@/components/quotes/quote-builder";

export const metadata: Metadata = { title: "Soạn thảo báo giá" };

export default async function QuoteBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, ctx] = await Promise.all([params, requireContext()]);
  if (!UUID_RE.test(id)) notFound();
  if (!can(ctx, "crm.manage")) return <NoAccess what="Soạn thảo báo giá" />;
  const d = await getQuoteDetail(id);
  if (!d) notFound();
  if (!d.can.edit) redirect(`/bao-gia/${id}`); // chỉ bản nháp được sửa
  const supabase = await createSupabaseServerClient();
  const { data: opp } = await supabase.from("opportunities").select("price_book_id").eq("id", d.row.opportunity_id).maybeSingle();
  const [{ data: prods }, { data: pbp }, { data: units }] = await Promise.all([
    supabase.from("products").select("id, code, name, unit_id").eq("is_active", true).is("deleted_at", null).order("name").limit(500),
    supabase.from("price_book_products").select("product_id, unit_price, min_unit_price").eq("price_book_id", opp?.price_book_id ?? "00000000-0000-0000-0000-000000000000"),
    supabase.from("product_units").select("id, name"),
  ]);
  const price = new Map((pbp ?? []).map((p) => [p.product_id as string, p as { unit_price: number; min_unit_price: number | null }]));
  const unit = new Map((units ?? []).map((u) => [u.id as string, u.name as string]));
  const catalog: CatalogItem[] = (prods ?? []).map((p) => ({ id: p.id as string, code: p.code as string | null, name: p.name as string, unit: p.unit_id ? unit.get(p.unit_id as string) ?? null : null, price: price.get(p.id as string)?.unit_price ?? null, min_price: price.get(p.id as string)?.min_unit_price ?? null }));
  const q = d.q as Record<string, unknown>;
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return (
    <div className="mx-auto max-w-[110rem]">
      <QuoteBuilder id={id} code={d.row.code} version={d.row.version} opportunityId={d.row.opportunity_id} backHref={`/bao-gia?chon=${id}`} catalog={catalog} costOk={d.cost_ok} canDiscount={d.can.discount} levels={d.required_levels}
        init={{ stamp: String(q.stamp), lines: d.items.map((i) => ({ id: i.id, product_id: i.product_id, description: i.description, unit: s(i.unit), quantity: s(i.quantity), unit_price: s(i.unit_price), discount_percent: s(i.discount_percent), fee_percent: s(i.fee_percent), tax_percent: s(i.tax_percent), unit_cost: s(i.unit_cost ?? 0), scope_note: s(i.scope_note) })),
          payments: d.payment_lines.map((p) => ({ label: p.label, percent: s(p.percent), due_rule: p.due_rule, due_days: s(p.due_days) })),
          terms: { scope_of_work: s(q.scope_of_work), acceptance_criteria: s(q.acceptance_criteria), payment_terms: s(q.payment_terms), delivery_days: s(q.delivery_days), revision_limit: s(q.revision_limit), special_payment: q.special_payment ? "on" : "", expiry_date: s(q.expiry_date), recipient_name: s(q.recipient_name), billing_address: s(q.billing_address), note: s(q.note), internal_note: s(q.internal_note) } }} />
    </div>
  );
}
