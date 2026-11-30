import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CLASS, ROLES, STATUS } from "@/lib/contact-ui";
import { PageHeader } from "@/components/ui/page-header";
import { Alert } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";

export const metadata: Metadata = { title: "Báo cáo liên hệ" };
type SP = Record<string, string | undefined>;
type Row = { key: string; label: string; count: number };
type Report = {
  from: string; to: string; growth: { month: string; new: number }[]; by_company: Row[]; by_industry: Row[]; by_title: Row[]; by_source: Row[]; by_status: Row[];
  by_owner: (Row & { uncared: number; activities: number; outbound: number; responded: number; response_pct: number | null })[];
  completeness: { avg: number | null; under_60: number; buckets: { bucket: number; count: number }[] };
  interaction: { contacts_with: number; activities: number; response_pct: number | null; outbound: number }; uncared: number; lost_risk: number;
  committee_roles: { role: string; opps: number; contacts: number }[]; committee_coverage: { open_opps: number; covered: number; with_decision_maker: number };
  quality: { total: number; dup: number; dup_pct: number | null; no_email: number; no_phone: number; no_company: number; no_owner: number }; classes: { key: string; count: number }[];
};
const day = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

function Table({ title, rows, href, labelOf, testId }: { title: string; rows: Row[]; href?: (r: Row) => string | null; labelOf?: (r: Row) => string; testId: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className="rounded-xl border bg-card p-4" data-testid={testId}><h2 className="text-sm font-semibold">{title}</h2>
      {rows.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Chưa có dữ liệu.</p> : (
        <ul className="mt-2 flex flex-col gap-1.5 text-sm">{rows.map((r) => { const h = href?.(r); const label = labelOf ? labelOf(r) : r.label; return (
          <li key={`${r.key}-${r.label}`} className="flex items-center gap-2"><span className="w-44 shrink-0 truncate">{h ? <Link href={h} className="text-primary hover:underline">{label}</Link> : label}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full bg-primary/80" style={{ width: `${(r.count / max) * 100}%` }} /></span><span className="w-10 text-right tabular-nums">{r.count}</span></li>); })}</ul>)}
    </section>
  );
}
function Stat({ label, value, href }: { label: string; value: React.ReactNode; href?: string }) {
  const body = <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{value}</p></div>;
  return href ? <Link href={href} className="block hover:opacity-80">{body}</Link> : body;
}

export default async function ContactReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "crm.view")) return <NoAccess what="Báo cáo liên hệ" />;
  const supabase = await createSupabaseServerClient();
  const from = day(sp.tu), to = day(sp.den);
  const { data, error } = await supabase.rpc("contact_report", { p_from: from ?? null, p_to: to ?? null });
  const back = <Link href="/lien-he" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Liên hệ</Link>;
  if (error || !data) return <div className="mx-auto flex max-w-3xl flex-col gap-3">{back}<Alert tone="error">{error?.message ?? "Không tải được báo cáo."}</Alert></div>;
  const r = data as Report;
  const maxG = Math.max(1, ...r.growth.map((g) => g.new));
  const q = (o: Record<string, string>) => `/lien-he?${new URLSearchParams(o)}`;
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4" data-testid="contact-report">
      {back}
      <PageHeader title="Báo cáo liên hệ" eyebrow="Contact 360" description="Số liệu tính trực tiếp từ dữ liệu liên hệ trong phạm vi bạn được xem. Bấm vào một dòng để xem danh sách liên hệ tương ứng." />
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3 text-sm" data-testid="report-filter">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Từ ngày<input type="date" name="tu" defaultValue={r.from} className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Đến ngày<input type="date" name="den" defaultValue={r.to} className="h-9 rounded-lg border border-input bg-card px-2.5 text-sm" /></label>
        <button type="submit" className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="report-apply">Xem báo cáo</button>
        <span className="text-xs text-muted-foreground">Kỳ: {r.from} → {r.to}</span>
      </form>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="report-stats">
        <Stat label="Tổng liên hệ" value={r.quality.total} href="/lien-he?loc=" /><Stat label="Chưa được chăm sóc" value={r.uncared} href={q({ loc: "uncared" })} /><Stat label="Nguy cơ mất tương tác" value={r.lost_risk} href={q({ loc: "lost" })} />
        <Stat label="Nghi trùng" value={`${r.quality.dup}${r.quality.dup_pct !== null ? ` (${r.quality.dup_pct}%)` : ""}`} href={q({ loc: "duplicate" })} />
        <Stat label="Hồ sơ hoàn thiện (TB)" value={r.completeness.avg !== null ? `${r.completeness.avg}%` : "—"} /><Stat label="Hồ sơ dưới 60%" value={r.completeness.under_60} />
        <Stat label="Tương tác trong kỳ" value={r.interaction.activities} /><Stat label="Tỷ lệ phản hồi" value={r.interaction.response_pct !== null ? `${r.interaction.response_pct}%` : "Chưa có dữ liệu"} />
      </div>
      <section className="rounded-xl border bg-card p-4" data-testid="report-growth"><h2 className="text-sm font-semibold">Tăng trưởng liên hệ mới theo tháng</h2>
        <div className="mt-3 flex h-36 items-stretch gap-1" role="img" aria-label="Liên hệ mới theo tháng">{r.growth.map((g) => (
          <div key={g.month} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${g.month}: ${g.new}`}><div className="flex w-full flex-1 items-end"><div className="w-full rounded-t bg-primary/80" style={{ height: `${g.new > 0 ? Math.max(4, (g.new / maxG) * 100) : 0}%` }} data-count={g.new} /></div><span className="text-[10px] text-muted-foreground">{g.month.slice(5)}/{g.month.slice(2, 4)}</span></div>))}</div></section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Table title="Theo công ty (top 15)" rows={r.by_company} href={(x) => (x.key ? q({ cty: x.key }) : null)} testId="report-company" />
        <Table title="Theo ngành nghề" rows={r.by_industry} href={(x) => (x.key ? q({ nganh: x.key }) : null)} testId="report-industry" />
        <Table title="Theo chức danh (top 15)" rows={r.by_title} href={(x) => (x.key ? q({ cd: x.key }) : null)} testId="report-title" />
        <Table title="Theo nguồn" rows={r.by_source} href={(x) => (x.key ? q({ nguon: x.key }) : null)} testId="report-source" />
        <Table title="Theo trạng thái vòng đời" rows={r.by_status} labelOf={(x) => STATUS[x.key]?.label ?? x.key} href={(x) => q({ tt: x.key })} testId="report-status" />
        <Table title="Theo phân loại quan hệ" rows={r.classes.map((c) => ({ key: c.key, label: c.key, count: c.count }))} labelOf={(x) => CLASS[x.key]?.label ?? "Chưa đủ dữ liệu"} href={(x) => (CLASS[x.key] ? q({ hang: x.key }) : null)} testId="report-class" />
      </div>
      <section className="rounded-xl border bg-card p-4" data-testid="report-owner"><h2 className="text-sm font-semibold">Theo nhân viên phụ trách — chăm sóc và phản hồi</h2>
        <div className="mt-2 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="px-3 py-2">Nhân viên</th><th className="px-3 py-2 text-right">Liên hệ</th><th className="px-3 py-2 text-right">Lâu chưa chăm sóc</th><th className="px-3 py-2 text-right">Tương tác trong kỳ</th><th className="px-3 py-2 text-right">Liên hệ chủ động</th><th className="px-3 py-2 text-right">Tỷ lệ phản hồi</th></tr></thead>
          <tbody className="divide-y">{r.by_owner.map((o) => (
            <tr key={o.key}><td className="px-3 py-2"><Link href={q({ nguoi: o.key })} className="text-primary hover:underline">{o.label}</Link></td><td className="px-3 py-2 text-right tabular-nums">{o.count}</td><td className="px-3 py-2 text-right tabular-nums">{o.uncared}</td>
              <td className="px-3 py-2 text-right tabular-nums">{o.activities}</td><td className="px-3 py-2 text-right tabular-nums">{o.outbound}</td><td className="px-3 py-2 text-right tabular-nums">{o.response_pct !== null ? `${o.response_pct}%` : "—"}</td></tr>))}</tbody></table></div></section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border bg-card p-4" data-testid="report-committee"><h2 className="text-sm font-semibold">Cơ hội theo vai trò của liên hệ (Buying Committee)</h2>
          {r.committee_roles.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Chưa gán vai trò nào.</p> : <ul className="mt-2 text-sm">{r.committee_roles.map((x) => <li key={x.role} className="flex justify-between border-b border-dashed py-1"><Link href={q({ vt: x.role })} className="text-primary hover:underline">{ROLES[x.role]?.short ?? x.role}</Link><span className="tabular-nums">{x.opps} cơ hội · {x.contacts} người</span></li>)}</ul>}
          <p className="mt-3 text-sm">Độ phủ Buying Committee: <strong>{r.committee_coverage.covered}</strong>/{r.committee_coverage.open_opps} cơ hội đang mở có ít nhất 2 vai trò then chốt; <strong>{r.committee_coverage.with_decision_maker}</strong> có người ra quyết định.</p></section>
        <section className="rounded-xl border bg-card p-4" data-testid="report-quality"><h2 className="text-sm font-semibold">Chất lượng dữ liệu</h2>
          <ul className="mt-2 text-sm"><li className="flex justify-between border-b border-dashed py-1"><span>Không có email</span><span className="tabular-nums">{r.quality.no_email}</span></li><li className="flex justify-between border-b border-dashed py-1"><span>Không có điện thoại</span><span className="tabular-nums">{r.quality.no_phone}</span></li>
            <li className="flex justify-between border-b border-dashed py-1"><span>Chưa gắn công ty</span><span className="tabular-nums">{r.quality.no_company}</span></li><li className="flex justify-between border-b border-dashed py-1"><Link href={q({ nguoi: "none" })} className="text-primary hover:underline">Chưa giao người phụ trách</Link><span className="tabular-nums">{r.quality.no_owner}</span></li>
            <li className="flex justify-between py-1"><span>Tỷ lệ nghi trùng</span><span className="tabular-nums">{r.quality.dup_pct !== null ? `${r.quality.dup_pct}%` : "—"}</span></li></ul>
          <p className="mt-3 text-xs text-muted-foreground">Phân bố mức hoàn thiện: {r.completeness.buckets.map((b) => `${b.bucket}–${b.bucket + 19}%: ${b.count}`).join(" · ") || "—"}</p></section>
      </div>
    </div>
  );
}
