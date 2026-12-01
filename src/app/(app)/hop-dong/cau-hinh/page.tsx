import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { NoAccess } from "@/components/data-table";
import { ContractSettingsForm } from "@/components/contracts/settings-form";

export const metadata: Metadata = { title: "Cấu hình hợp đồng" };
const DEFAULT = [{ level: 1, step: "business", perm: "contracts.approve", label: "Kinh doanh", always: true }, { level: 2, step: "production", perm: "orders.manage", label: "Quản lý sản xuất", always: true }, { level: 3, step: "legal", perm: "contracts.legal", label: "Pháp chế", always: true },
  { level: 4, step: "finance", perm: "contracts.approve_finance", label: "Tài chính", total_above: 200000000, changed_terms: true }, { level: 5, step: "executive", perm: "contracts.approve_exec", label: "Giám đốc / Ban giám đốc", total_above: 1000000000 }];

export default async function ContractSettingsPage() {
  const ctx = await requireContext();
  if (!can(ctx, "sales.config") && !can(ctx, "contracts.config")) return <div className="mx-auto max-w-3xl"><PageHeader title="Cấu hình hợp đồng" /><div className="mt-5"><NoAccess what="Cấu hình hợp đồng" /></div></div>;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("sales_settings").select("contract_approval, strict_contract_activation").maybeSingle();
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="contract-settings">
      <Link href="/hop-dong" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Hợp đồng</Link>
      <PageHeader title="Cấu hình hợp đồng" eyebrow="Contract 360" description="Chuỗi phê duyệt hợp đồng nhiều bước và chế độ kích hoạt. Mốc nhắc hết hạn nằm ở Cấu hình bán hàng." />
      <section className="rounded-xl border bg-card p-4"><ContractSettingsForm steps={(data?.contract_approval as typeof DEFAULT | undefined) ?? DEFAULT} strict={Boolean(data?.strict_contract_activation)} canEdit={can(ctx, "sales.config")} /></section>
      <p className="text-sm"><Link href="/bao-gia/cau-hinh" className="text-primary hover:underline">Cấu hình phê duyệt báo giá & mốc nhắc hết hạn →</Link></p>
    </div>
  );
}
