import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { NoAccess } from "@/components/data-table";
import { SalesSettingsForm } from "@/components/quotes/settings-form";

export const metadata: Metadata = { title: "Cấu hình bán hàng" };
const DEFAULT = [{ level: 1, perm: "quotes.approve_l1", label: "Trưởng nhóm kinh doanh", always: true }, { level: 2, perm: "quotes.approve_l2", label: "Trưởng phòng kinh doanh / Quản lý sản xuất", discount_above: 20, margin_below: 15, total_above: 500000000, revisions_above: 2 },
  { level: 3, perm: "quotes.approve_finance", label: "Phòng tài chính", margin_below: 10, special_payment: true }, { level: 4, perm: "quotes.approve_exec", label: "Giám đốc / Ban giám đốc", total_above: 2000000000, discount_above: 35 }];

export default async function SalesSettingsPage() {
  const ctx = await requireContext();
  if (!can(ctx, "sales.config") && !can(ctx, "crm.settings")) return <div className="mx-auto max-w-3xl"><PageHeader title="Cấu hình bán hàng" /><div className="mt-5"><NoAccess what="Cấu hình bán hàng" /></div></div>;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("sales_settings").select("quote_approval, standard_free_revisions, quote_expiry_warn_days, contract_expiry_days, deposit_percent_default").maybeSingle();
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="sales-settings">
      <Link href="/bao-gia" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Báo giá</Link>
      <PageHeader title="Cấu hình bán hàng" eyebrow="Quotation 360" description="Chuỗi phê duyệt báo giá nhiều cấp, ngưỡng cảnh báo và mốc nhắc hợp đồng." />
      <section className="rounded-xl border bg-card p-4">
        <SalesSettingsForm levels={(data?.quote_approval as typeof DEFAULT | undefined) ?? DEFAULT} freeRevisions={data?.standard_free_revisions ?? 2} warnDays={data?.quote_expiry_warn_days ?? 7} deposit={Number(data?.deposit_percent_default ?? 30)} expiryDays={(data?.contract_expiry_days as number[] | undefined) ?? [7, 30, 60, 90]} canEdit={can(ctx, "sales.config")} />
      </section>
    </div>
  );
}
