import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui/page-header";
import { NoAccess } from "@/components/data-table";
import { ScoreSettingsForm } from "@/components/accounts/customer-forms";

export const metadata: Metadata = { title: "Cấu hình chấm điểm khách hàng" };

export default async function ScoreSettingsPage() {
  const ctx = await requireContext();
  if (!can(ctx, "crm.settings")) return <NoAccess what="Cấu hình chấm điểm khách hàng" />;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("account_score_settings").select("weights, thresholds, revenue_target, contract_target, stale_days").eq("org_id", ctx.org_id).maybeSingle();
  const s = data as { weights: Record<string, number>; thresholds: Record<string, number>; revenue_target: number; contract_target: number; stale_days: number } | null;
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <Link href="/tai-khoan" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Tài khoản khách hàng</Link>
      <PageHeader title="Cấu hình chấm điểm khách hàng" description="Điểm 0–100 tính từ dữ liệu thực tế: doanh thu, tần suất giao dịch, thanh toán đúng hạn, công nợ quá hạn, tương tác, giá trị hợp đồng, tái ký. Yếu tố chưa có dữ liệu không tính vào điểm; khách hàng chưa phát sinh giao dịch hiển thị “Chưa đủ dữ liệu”." />
      <div className="rounded-xl border bg-card p-5">
        <ScoreSettingsForm weights={s?.weights ?? { revenue: 20, frequency: 10, payment: 20, debt: 15, interaction: 15, contract: 10, renewal: 10 }}
          thresholds={s?.thresholds ?? { vip: 85, strategic: 75, high_potential: 65, normal: 45, needs_care: 30 }}
          revenueTarget={Number(s?.revenue_target ?? 500000000)} contractTarget={Number(s?.contract_target ?? 1000000000)} staleDays={Number(s?.stale_days ?? 30)} />
      </div>
      <p className="text-xs text-muted-foreground">Mức hài lòng của khách hàng hiện chưa có nguồn dữ liệu trong hệ thống nên chưa được đưa vào điểm.</p>
    </div>
  );
}
