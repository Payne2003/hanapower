import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { UUID_RE } from "@/lib/sales-ui";
import { getContractDetail } from "@/lib/contracts";
import { NoAccess } from "@/components/data-table";
import { PageHeader } from "@/components/ui/page-header";
import { ContractEditor } from "@/components/contracts/contract-editor";

export const metadata: Metadata = { title: "Soạn thảo hợp đồng" };
const TEXT = ["customer_legal_name", "customer_tax_code", "customer_address", "customer_rep_name", "customer_rep_title", "customer_authorized_by", "company_rep_title", "company_authorized_by", "scope_of_work", "acceptance_criteria", "payment_terms", "ip_terms", "termination_terms", "confidentiality_terms", "note", "internal_note", "delivery_days", "warranty_months", "revision_limit", "deposit_percent"];

export default async function ContractEditPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, ctx] = await Promise.all([params, requireContext()]);
  if (!UUID_RE.test(id)) notFound();
  if (!can(ctx, "crm.view")) return <NoAccess what="Hợp đồng" />;
  const d = await getContractDetail(id);
  if (!d) notFound();
  if (!d.can.edit) redirect(`/hop-dong/${id}`);
  const terms: Record<string, string | boolean> = {};
  for (const k of TEXT) { const v = d.c[k]; terms[k] = v === null || v === undefined ? "" : String(v); }
  terms.deposit_required = Boolean(d.c.deposit_required);
  terms.effective_date = d.row.effective_date ?? ""; terms.expiry_date = d.row.expiry_date ?? "";
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <Link href={`/hop-dong/${id}`} className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Hợp đồng {d.row.code}</Link>
      <PageHeader title={`Soạn thảo ${d.row.code}`} eyebrow="Contract 360" description="Chỉ sửa được trước khi gửi duyệt. Hợp đồng đã ký / có hiệu lực không sửa trực tiếp — dùng phụ lục." />
      <ContractEditor id={id} init={{ code: d.row.code, stamp: String(d.c.stamp), value: d.row.initial_value, costOk: d.cost_ok, terms,
        items: d.items.map((i) => ({ id: i.id, description: i.description, unit: str(i.unit), quantity: str(i.quantity), unit_price: str(i.unit_price), discount_percent: str(i.discount_percent), fee_percent: str(i.fee_percent), tax_percent: str(i.tax_percent), unit_cost: str(i.unit_cost ?? 0), scope_note: str(i.scope_note) })),
        payments: d.payment_lines.map((p) => ({ label: p.label, percent: str(p.percent), amount: str(p.amount), trigger: p.trigger, due_date: str(p.due_date), due_days: str(p.due_days), note: str(p.note) })) }} />
    </div>
  );
}
