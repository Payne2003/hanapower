import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RULES, type Label } from "@/lib/contact-ui";
import { formatDateTime } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Alert } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { LabelManager, RuleForm, RunNowButton, ScoreSettingsForm } from "@/components/contacts/settings-forms";

export const metadata: Metadata = { title: "Cấu hình liên hệ" };
const Sec = ({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) => (
  <section className="rounded-xl border bg-card p-4" data-testid={testId}><h2 className="text-sm font-semibold">{title}</h2>{hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}<div className="mt-3">{children}</div></section>
);

export default async function ContactSettingsPage() {
  const ctx = await requireContext();
  const auto = can(ctx, "contacts.automation"), score = can(ctx, "crm.settings");
  if (!auto && !score) return <div className="mx-auto max-w-3xl"><PageHeader title="Cấu hình liên hệ" /><div className="mt-5"><NoAccess what="Cấu hình liên hệ" /></div></div>;
  const supabase = await createSupabaseServerClient();
  const [{ data: cfg }, { data: rules }, { data: runs }, { data: lb }, { data: imps }] = await Promise.all([
    supabase.from("contact_score_settings").select("weights, influence_weights, thresholds, stale_days, lost_days").maybeSingle(),
    supabase.from("automation_rules").select("kind, enabled, params, recipients"),
    auto ? supabase.from("automation_runs").select("id, rule_kind, entity_type, status, message, attempts, created_at").order("created_at", { ascending: false }).limit(40) : Promise.resolve({ data: [] }),
    supabase.from("contact_labels").select("id, name, color").order("name"),
    supabase.from("import_runs").select("id, kind, file_name, total, inserted, updated, skipped, errors, created_at").order("created_at", { ascending: false }).limit(15),
  ]);
  const byKind = new Map((rules ?? []).map((r) => [r.kind as string, r as { kind: string; enabled: boolean; params: Record<string, number>; recipients: string }]));
  const runList = (runs ?? []) as { id: number; rule_kind: string; entity_type: string; status: string; message: string | null; attempts: number; created_at: string }[];
  // Chưa cấu hình → hiện đúng giá trị mặc định mà CSDL đang áp dụng (không hiện số 0)
  const c = (cfg ?? { weights: { frequency: 25, recency: 20, response: 15, satisfaction: 10, project: 10, opportunity: 10, completeness: 10 }, influence_weights: { role: 60, influence: 40 }, thresholds: { inf_high: 70, eng_high: 60, eng_low: 30 }, stale_days: 30, lost_days: 90 }) as { weights: Record<string, number>; influence_weights: Record<string, number>; thresholds: Record<string, number>; stale_days: number; lost_days: number };
  const label = (k: string) => RULES.find((r) => r.kind === k)?.label ?? k;
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="contact-settings">
      <Link href="/lien-he" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Liên hệ</Link>
      <PageHeader title="Cấu hình liên hệ" eyebrow="Contact 360" description="Chấm điểm, tự động hóa, nhãn và lịch sử nhập dữ liệu." />
      <Sec title="Chấm điểm liên hệ" hint="Điểm ảnh hưởng và điểm tương tác tách biệt; thay đổi áp dụng ngay cho toàn bộ danh sách." testId="score-settings"><ScoreSettingsForm weights={c.weights} influenceWeights={c.influence_weights} thresholds={c.thresholds} staleDays={c.stale_days} lostDays={c.lost_days} canEdit={score} /></Sec>
      {auto ? (
        <>
          <Sec title="Quy tắc tự động hóa" hint="Chỉ tạo thông báo trong ứng dụng và công việc nhắc — hệ thống không tự gửi email / tin nhắn ra ngoài. Mỗi sự kiện chỉ thông báo một lần; lỗi được thử lại tối đa 3 lần." testId="automation-rules">
            <ul className="flex flex-col divide-y">{RULES.map((r) => { const cur = byKind.get(r.kind); return (
              <li key={r.kind} className="py-3"><p className="text-sm font-medium">{r.label}</p><p className="mb-2 text-xs text-muted-foreground">{r.hint}</p><RuleForm kind={r.kind} enabled={cur?.enabled ?? Boolean(r.event)} params={cur?.params ?? {}} recipients={cur?.recipients ?? "owner"} /></li>); })}</ul>
            <div className="mt-3"><RunNowButton /></div>
          </Sec>
          <Sec title="Nhật ký chạy tự động" testId="automation-log">
            {runList.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có lượt chạy nào.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="px-3 py-2">Thời gian</th><th className="px-3 py-2">Quy tắc</th><th className="px-3 py-2">Kết quả</th><th className="px-3 py-2">Lần thử</th><th className="px-3 py-2">Nội dung</th></tr></thead>
                <tbody className="divide-y">{runList.map((r) => <tr key={r.id}><td className="px-3 py-2 whitespace-nowrap">{formatDateTime(r.created_at)}</td><td className="px-3 py-2">{label(r.rule_kind)}</td><td className="px-3 py-2">{r.status === "ok" ? "Thành công" : r.status === "error" ? <span className="text-red-700">Lỗi</span> : "Bỏ qua"}</td><td className="px-3 py-2">{r.attempts}</td><td className="px-3 py-2 text-xs text-muted-foreground">{r.message ?? "—"}</td></tr>)}</tbody></table></div>)}
          </Sec>
        </>
      ) : <Alert tone="info">Bạn không có quyền cấu hình tự động hóa.</Alert>}
      <Sec title="Nhãn liên hệ" testId="labels"><LabelManager labels={(lb ?? []) as Label[]} /></Sec>
      <Sec title="Lịch sử nhập dữ liệu" hint="Nhập từ Excel / CSV tại “Nhập từ Excel” trên trang Liên hệ." testId="import-history">
        {(imps ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Chưa có lần nhập nào.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="px-3 py-2">Thời gian</th><th className="px-3 py-2">Loại</th><th className="px-3 py-2">Tệp</th><th className="px-3 py-2 text-right">Tổng</th><th className="px-3 py-2 text-right">Thêm mới</th><th className="px-3 py-2 text-right">Cập nhật</th><th className="px-3 py-2 text-right">Bỏ qua</th><th className="px-3 py-2 text-right">Lỗi</th></tr></thead>
            <tbody className="divide-y">{(imps ?? []).map((i) => <tr key={i.id as string}><td className="px-3 py-2 whitespace-nowrap">{formatDateTime(i.created_at as string)}</td><td className="px-3 py-2">{i.kind as string}</td><td className="px-3 py-2">{(i.file_name as string) ?? "—"}</td><td className="px-3 py-2 text-right tabular-nums">{i.total as number}</td><td className="px-3 py-2 text-right tabular-nums">{i.inserted as number}</td><td className="px-3 py-2 text-right tabular-nums">{i.updated as number}</td><td className="px-3 py-2 text-right tabular-nums">{i.skipped as number}</td><td className="px-3 py-2 text-right tabular-nums">{i.errors as number}</td></tr>)}</tbody></table></div>)}
      </Sec>
    </div>
  );
}
