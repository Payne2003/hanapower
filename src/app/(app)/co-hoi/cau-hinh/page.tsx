import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadLookups } from "@/lib/entities";
import { COMMISSION_STATUS, OPP_RULES } from "@/lib/opp-ui";
import { formatDateTime } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Alert } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { AddStageForm, CommissionRuleForm, OppRuleForm, OppSettingsForm, PipelineForm, RunOppNowButton, StageEditor } from "@/components/opportunities/settings-forms";
import { Disclosure } from "@/components/disclosure";

export const metadata: Metadata = { title: "Cấu hình cơ hội" };
const Sec = ({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) => (
  <section className="rounded-xl border bg-card p-4" data-testid={testId}><h2 className="text-sm font-semibold">{title}</h2>{hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}<div className="mt-3">{children}</div></section>
);

export default async function OpportunitySettingsPage() {
  const ctx = await requireContext();
  const cfgOk = can(ctx, "opportunities.pipeline_config"), auto = can(ctx, "opportunities.automation"), targets = can(ctx, "opportunities.targets");
  if (!cfgOk && !auto && !targets) return <div className="mx-auto max-w-3xl"><PageHeader title="Cấu hình cơ hội" /><div className="mt-5"><NoAccess what="Cấu hình cơ hội" /></div></div>;
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["product_categories"]);
  const [{ data: cfg }, { data: pipes }, { data: stages }, { data: rules }, { data: runs }, { data: crules }] = await Promise.all([
    supabase.from("opportunity_settings").select("health_weights, health_thresholds, stale_days, near_close_days, discount_levels, min_margin_pct, big_deal_value").maybeSingle(),
    supabase.from("sales_pipelines").select("id, name, kind, is_active, description").order("created_at"),
    supabase.from("pipeline_stages").select("id, pipeline_id, name, kind, color, position, default_probability, expected_days, forecast_category, required_fields, checklist, entry_perm, requires_approval, expects_quote, playbook, is_active, automation, base_stage").order("position"),
    supabase.from("automation_rules").select("kind, enabled, params, recipients").like("kind", "opp\\_%"),
    auto ? supabase.from("automation_runs").select("id, rule_kind, entity_type, status, message, attempts, created_at").like("rule_kind", "opp\\_%").neq("rule_kind", "opp_tick").order("created_at", { ascending: false }).limit(40) : Promise.resolve({ data: [] }),
    can(ctx, "opportunities.view_commission") ? supabase.from("commission_rules").select("id, name, kind, params, pay_condition, is_active").order("created_at") : Promise.resolve({ data: [] }),
  ]);
  const c = cfg ?? { health_weights: { activity: 20, stage_age: 10, close_date: 10, next_step: 8, decision_maker: 10, budget: 8, need: 5, checklist: 8, quote: 6, response: 5, slip: 4, competitor: 2, approval: 2, finance: 2 },
    health_thresholds: { healthy: 80, progressing: 60, watch: 40, risk: 20 }, stale_days: 14, near_close_days: 7, discount_levels: [{ above: 10, level: 1 }, { above: 25, level: 2 }], min_margin_pct: 15, big_deal_value: 500000000 };
  const byKind = new Map((rules ?? []).map((r) => [r.kind as string, r as { kind: string; enabled: boolean; params: Record<string, number>; recipients: string }]));
  const runList = (runs ?? []) as { id: number; rule_kind: string; entity_type: string; status: string; message: string | null; attempts: number; created_at: string }[];
  type St = Parameters<typeof StageEditor>[0]["s"] & { pipeline_id: string };
  const all = (stages ?? []) as St[];
  const pl = (pipes ?? []) as { id: string; name: string; kind: string; is_active: boolean; description: string | null }[];
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="opportunity-settings">
      <Link href="/co-hoi" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Cơ hội</Link>
      <PageHeader title="Cấu hình cơ hội" eyebrow="Sales Pipeline 360" description="Quy trình bán hàng và giai đoạn, điểm sức khỏe, phê duyệt chiết khấu, tự động hóa và hoa hồng." />

      <Sec title="Cấu hình chung" hint="Điểm sức khỏe, ngưỡng cảnh báo, chiết khấu cần phê duyệt và biên lợi nhuận tối thiểu. Áp dụng ngay cho toàn bộ cơ hội." testId="general-settings">
        <OppSettingsForm weights={c.health_weights as Record<string, number>} thresholds={c.health_thresholds as Record<string, number>} levels={c.discount_levels as { above: number; level: number }[]} staleDays={c.stale_days} nearDays={c.near_close_days} minMargin={Number(c.min_margin_pct)} bigDeal={Number(c.big_deal_value)} canEdit={cfgOk} />
      </Sec>

      <Sec title="Quy trình bán hàng và giai đoạn" hint="Mỗi quy trình có các giai đoạn riêng. Giai đoạn Thắng / Thua / Tạm hoãn là cố định; các giai đoạn đang mở có thể đổi tên, điều kiện, checklist và Playbook. Đổi cấu hình chỉ ảnh hưởng thao tác chuyển giai đoạn về sau." testId="pipelines">
        {pl.map((p) => (
          <div key={p.id} className="mb-4 rounded-lg border p-3" data-testid="pipeline-block"><p className="text-sm font-semibold">{p.name}{!p.is_active ? " (ngưng dùng)" : ""}</p>{p.description ? <p className="text-xs text-muted-foreground">{p.description}</p> : null}
            <div className="mt-2 flex flex-col gap-2">{all.filter((s) => s.pipeline_id === p.id).sort((a, b) => a.position - b.position).map((s) => (
              <Disclosure key={s.id} summary={`${s.position}. ${s.name}${s.kind !== "open" ? ` — ${s.kind === "won" ? "Thắng" : s.kind === "lost" ? "Thua" : "Tạm hoãn"}` : ""} · ${Number(s.default_probability)}%`}><div className="p-3"><StageEditor s={s} canEdit={cfgOk} /></div></Disclosure>))}</div>
            {cfgOk ? <div className="mt-3"><AddStageForm pipeline={p.id} /></div> : null}</div>))}
        {cfgOk ? <div className="mt-2"><p className="mb-2 text-sm font-medium">Thêm quy trình bán hàng</p><PipelineForm pipelines={pl.map((p) => ({ id: p.id, name: p.name }))} /></div> : <Alert tone="info">Bạn không có quyền cấu hình quy trình.</Alert>}
      </Sec>

      {auto ? (
        <>
          <Sec title="Quy tắc tự động hóa" hint="Chỉ tạo thông báo trong ứng dụng, công việc nhắc / bàn giao và snapshot — hệ thống không tự gửi email, tin nhắn hay ký hợp đồng ra ngoài. Mỗi sự kiện chỉ xử lý một lần (idempotent); lỗi được ghi nhật ký." testId="automation-rules">
            <ul className="flex flex-col divide-y">{OPP_RULES.map((r) => { const cur = byKind.get(r.kind); return (
              <li key={r.kind} className="py-3"><p className="text-sm font-medium">{r.label}</p><p className="mb-2 text-xs text-muted-foreground">{r.hint}</p><OppRuleForm kind={r.kind} enabled={cur?.enabled ?? false} params={cur?.params ?? {}} recipients={cur?.recipients ?? "owner"} /></li>); })}</ul>
            <div className="mt-3"><RunOppNowButton /></div>
          </Sec>
          <Sec title="Nhật ký chạy tự động" testId="automation-log">
            {runList.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có lượt chạy nào.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="px-3 py-2">Thời gian</th><th className="px-3 py-2">Quy tắc</th><th className="px-3 py-2">Kết quả</th><th className="px-3 py-2">Thử</th><th className="px-3 py-2">Ghi chú</th></tr></thead>
                <tbody className="divide-y">{runList.map((r) => <tr key={r.id}><td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.created_at)}</td><td className="px-3 py-2">{OPP_RULES.find((x) => x.kind === r.rule_kind)?.label ?? r.rule_kind}</td><td className="px-3 py-2">{r.status === "ok" ? "Thành công" : r.status}</td><td className="px-3 py-2">{r.attempts}</td><td className="px-3 py-2 text-muted-foreground">{r.message ?? "—"}</td></tr>)}</tbody></table></div>)}
          </Sec>
        </>
      ) : <Alert tone="info">Bạn không có quyền cấu hình tự động hóa.</Alert>}

      {can(ctx, "opportunities.view_commission") ? (
        <Sec title="Quy tắc hoa hồng" hint="Hoa hồng được tính theo quy tắc, tách ba mức: dự kiến → đủ điều kiện → đã chi. Hệ thống không tự tạo bảng lương hay bút toán kế toán." testId="commission-rules">
          {(crules ?? []).length === 0 ? <p className="mb-3 text-sm text-muted-foreground">Chưa có quy tắc nào.</p> : <ul className="mb-3 divide-y text-sm">{(crules ?? []).map((r) => <li key={r.id as string} className="py-1.5"><span className="font-medium">{r.name as string}</span> · {({ rate: "Tỷ lệ", tiered: "Bậc thang", product: "Theo nhóm sản phẩm", profit: "Theo lợi nhuận" } as Record<string, string>)[r.kind as string]} · điều kiện chi: {({ won: "khi thắng", contract_active: "khi hợp đồng có hiệu lực", payment_received: "khi đã thu tiền" } as Record<string, string>)[r.pay_condition as string]}{r.is_active ? "" : " (tắt)"}<span className="block text-xs text-muted-foreground">{JSON.stringify(r.params)}</span></li>)}</ul>}
          {cfgOk ? <CommissionRuleForm categories={L.product_categories ?? []} /> : null}
          <p className="mt-2 text-xs text-muted-foreground">Trạng thái hoa hồng: {Object.values(COMMISSION_STATUS).map((s) => s.label).join(" → ")}. Duyệt / ghi nhận đã chi ở tab Tài chính của từng cơ hội.</p>
        </Sec>
      ) : null}
    </div>
  );
}
