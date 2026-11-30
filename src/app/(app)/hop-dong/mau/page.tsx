import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fmtDate } from "@/lib/sales-ui";
import { TEMPLATE_KIND } from "@/lib/contract-ui";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { RunButton } from "@/components/opportunities/run-button";
import { ClauseForm, TemplateForm } from "@/components/contracts/template-forms";
import { approveClauseAction, approveTemplateAction } from "@/app/(app)/hop-dong/actions";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Mẫu hợp đồng & điều khoản" };
const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset";
const ST: Record<string, [string, string]> = { draft: ["Nháp — chờ pháp chế", "bg-amber-50 text-amber-800 ring-amber-300"], approved: ["Đã phê duyệt", "bg-emerald-50 text-emerald-800 ring-emerald-300"], retired: ["Ngừng dùng", "bg-neutral-100 text-neutral-700 ring-neutral-300"] };

export default async function TemplatesPage() {
  const ctx = await requireContext();
  if (!can(ctx, "crm.view")) return <NoAccess what="Mẫu hợp đồng" />;
  const supabase = await createSupabaseServerClient();
  const [{ data: t }, { data: c }] = await Promise.all([
    supabase.from("contract_templates").select("id, kind, name, version, status, approved_at, created_at").order("created_at", { ascending: false }).limit(100),
    supabase.from("contract_clauses").select("id, code, title, version, status, approved_at, created_at").order("code").order("version", { ascending: false }).limit(200),
  ]);
  const legal = can(ctx, "contracts.legal"), write = can(ctx, "crm.manage") || can(ctx, "contracts.config") || legal;
  const tpl = (t ?? []) as { id: string; kind: string; name: string; version: number; status: string; approved_at: string | null; created_at: string }[];
  const cls = (c ?? []) as { id: string; code: string; title: string; version: number; status: string; approved_at: string | null }[];
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5" data-testid="templates-page">
      <Link href="/hop-dong" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Hợp đồng</Link>
      <PageHeader title="Mẫu hợp đồng & thư viện điều khoản" eyebrow="Contract 360 — CLM" description="Mẫu và điều khoản có phiên bản. Chỉ nội dung đã được pháp chế phê duyệt mới được áp dụng vào hợp đồng; hệ thống không tự soạn điều khoản pháp lý." />
      <section className="rounded-xl border bg-card p-4"><h2 className="text-sm font-semibold">Mẫu hợp đồng ({tpl.length})</h2>
        {tpl.length === 0 ? <div className="mt-3"><EmptyState title="Chưa có mẫu" /></div> : <ul className="mt-3 flex flex-col gap-2" data-testid="template-list">{tpl.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm" data-testid="template-item"><span className="font-medium">{x.name}</span><span className="text-xs text-muted-foreground">{TEMPLATE_KIND[x.kind] ?? x.kind} · v{x.version}</span><span className={cn(chip, ST[x.status]?.[1])}>{ST[x.status]?.[0]}</span>{x.approved_at ? <span className="text-xs text-muted-foreground">duyệt {fmtDate(x.approved_at)}</span> : null}
          <span className="ml-auto inline-flex gap-1.5">{legal && x.status === "draft" ? <RunButton run={approveTemplateAction.bind(null, x.id, false)} label="Phê duyệt (pháp chế)" testId="tpl-approve" /> : null}{legal && x.status === "approved" ? <RunButton run={approveTemplateAction.bind(null, x.id, true)} label="Ngừng dùng" confirm="Ngừng dùng mẫu này?" /> : null}</span></li>)}</ul>}
        {write ? <div className="mt-4 border-t pt-4"><TemplateForm /></div> : null}</section>
      <section className="rounded-xl border bg-card p-4"><h2 className="text-sm font-semibold">Thư viện điều khoản ({cls.length})</h2>
        {cls.length === 0 ? <div className="mt-3"><EmptyState title="Chưa có điều khoản" /></div> : <ul className="mt-3 flex flex-col gap-2" data-testid="clause-list">{cls.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm" data-testid="clause-item"><span className="font-mono text-xs">{x.code}</span><span className="font-medium">{x.title}</span><span className="text-xs text-muted-foreground">v{x.version}</span><span className={cn(chip, ST[x.status]?.[1])}>{ST[x.status]?.[0]}</span>
          <span className="ml-auto inline-flex gap-1.5">{legal && x.status === "draft" ? <RunButton run={approveClauseAction.bind(null, x.id, false)} label="Phê duyệt (pháp chế)" testId="cl-approve" /> : null}{legal && x.status === "approved" ? <RunButton run={approveClauseAction.bind(null, x.id, true)} label="Ngừng dùng" confirm="Ngừng dùng điều khoản này?" /> : null}</span></li>)}</ul>}
        {write ? <div className="mt-4 border-t pt-4"><ClauseForm /></div> : null}</section>
    </div>
  );
}
