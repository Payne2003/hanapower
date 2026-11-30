import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowLeftRight } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadLookups } from "@/lib/entities";
import { CHANNELS, LEVELS, PRIORITY, UUID_RE, type ContactRow } from "@/lib/contact-ui";
import { formatDate, formatDateTime } from "@/lib/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Alert, EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { DupActions, MergeForm, RestoreMergeButton, type CmpField } from "@/components/contacts/merge-form";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Liên hệ trùng lặp" };
type SP = Record<string, string | undefined>;
const LEVEL: Record<string, { label: string; tone: string }> = { strong: { label: "Trùng mạnh", tone: "bg-red-50 text-red-700" }, likely: { label: "Có khả năng trùng", tone: "bg-amber-50 text-amber-700" }, verify: { label: "Cần kiểm tra", tone: "bg-sky-50 text-sky-700" } };
const IMPACT: Record<string, string> = { activities: "Tương tác", tasks: "Công việc / lịch hẹn", notes: "Ghi chú", opportunities: "Cơ hội (liên hệ chính)", committee: "Vai trò Buying Committee", committee_conflicts: "Vai trò trùng (chỉ giữ một)",
  documents: "Vai trò trên báo giá / hợp đồng / đơn hàng", projects: "Dự án tham gia", tickets: "Yêu cầu hỗ trợ", files: "Tài liệu / tệp", labels: "Nhãn", affiliations: "Lịch sử công tác", relationships: "Quan hệ trong sơ đồ", leads: "Lead đã chuyển đổi" };

export default async function DupPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "contacts.merge")) return <div className="mx-auto max-w-3xl"><PageHeader title="Liên hệ trùng lặp" /><div className="mt-5"><NoAccess what="Xử lý liên hệ trùng lặp" /></div></div>;
  const supabase = await createSupabaseServerClient();
  const a = sp.a && UUID_RE.test(sp.a) ? sp.a : null, b = sp.b && UUID_RE.test(sp.b) ? sp.b : null;
  const back = <Link href="/lien-he" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Liên hệ</Link>;

  if (a && b) {
    const [{ data: prev, error }, L] = await Promise.all([supabase.rpc("contact_merge_preview", { p_keep: a, p_remove: b }), loadLookups(["accounts", "people", "lead_sources"])]);
    if (error || !prev) return <div className="mx-auto flex max-w-4xl flex-col gap-3">{back}<Alert tone="error">{error?.message ?? "Không so sánh được hai liên hệ."}</Alert></div>;
    const p = prev as { move: Record<string, number>; keep: Record<string, unknown>; remove: Record<string, unknown>; phones: string[]; emails: string[] };
    const name = (k: "accounts" | "people" | "lead_sources", v: unknown) => (v ? L[k]?.find(([x]) => x === v)?.[1] ?? "—" : "");
    const str = (o: Record<string, unknown>, k: string): string => {
      const v = o[k]; if (v === null || v === undefined || v === "") return "";
      if (k === "account_id") return name("accounts", v); if (k === "owner_id") return name("people", v); if (k === "source_id") return name("lead_sources", v);
      if (k === "management_level") return LEVELS[String(v)] ?? String(v); if (k === "preferred_channel") return CHANNELS[String(v)] ?? String(v); if (k === "priority") return PRIORITY[String(v)]?.label ?? String(v);
      if (k === "next_care_date" || k === "date_of_birth") return formatDate(String(v)); return String(v);
    };
    const defs: [string, string][] = [["account_id", "Công ty"], ["job_title", "Chức danh"], ["department", "Phòng ban"], ["management_level", "Cấp quản lý"], ["salutation", "Danh xưng"], ["nickname", "Tên gọi"], ["preferred_channel", "Kênh ưu tiên"],
      ["work_address", "Địa chỉ làm việc"], ["province", "Khu vực"], ["source_id", "Nguồn"], ["owner_id", "Phụ trách"], ["priority", "Ưu tiên"], ["next_care_date", "Chăm sóc tiếp"], ["note", "Ghi chú"], ...(can(ctx, "contacts.view_pii") ? [["date_of_birth", "Ngày sinh"] as [string, string]] : [])];
    const full = (o: Record<string, unknown>) => `${String(o.last_name ?? "")} ${String(o.first_name ?? "")}`.trim();
    const fields: CmpField[] = [{ key: "_name", label: "Họ tên", a: full(p.keep), b: full(p.remove) }, ...defs.map(([k, l]) => ({ key: k, label: l, a: str(p.keep, k), b: str(p.remove, k) }))].filter((f) => f.key !== "_name");
    const impact = Object.entries(p.move).map(([k, n]): [string, number] => [IMPACT[k] ?? k, Number(n)]);
    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="dup-compare">
        {back}
        <PageHeader title="So sánh và gộp liên hệ" description="Chọn hồ sơ giữ lại và giá trị từng trường. Hệ thống không bao giờ tự gộp." />
        <div className="grid gap-3 sm:grid-cols-2">
          {[["A — giữ lại", p.keep, a], ["B — bị gộp", p.remove, b]].map(([t, o, id]) => (
            <div key={id as string} className="rounded-xl border bg-card p-3 text-sm"><p className="text-xs font-semibold uppercase text-muted-foreground">{t as string}</p>
              <p className="font-medium"><Link href={`/lien-he/${id as string}`} target="_blank" className="text-primary hover:underline">{String((o as Record<string, unknown>).code)} · {full(o as Record<string, unknown>)}</Link></p>
              <p className="text-xs text-muted-foreground">Điện thoại: {((o as Record<string, unknown>).phones as string[]).join(", ") || "—"}</p><p className="text-xs text-muted-foreground">Email: {((o as Record<string, unknown>).emails as string[]).join(", ") || "—"}</p></div>))}
        </div>
        <div className="flex flex-wrap items-center gap-3"><Link href={`/lien-he/trung-lap?a=${b}&b=${a}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted" data-testid="swap-primary"><ArrowLeftRight className="size-4" aria-hidden />Đổi hồ sơ giữ lại</Link><DupActions a={a} b={b} /></div>
        <p className="text-xs text-muted-foreground">Sau khi gộp, điện thoại: {p.phones.join(", ") || "—"} · email: {p.emails.join(", ") || "—"}</p>
        <MergeForm keep={a} remove={b} fields={fields} impact={impact} />
      </div>
    );
  }

  const level = sp.muc && ["strong", "likely", "verify"].includes(sp.muc) ? sp.muc : null;
  const [{ data: dup, error }, { data: merges }] = await Promise.all([supabase.rpc("contact_dup_list", { p_level: level, p_limit: 50, p_offset: 0 }), supabase.rpc("contact_merge_list", { p_limit: 30 })]);
  const d0 = (dup ?? { total: 0, counts: {}, pairs: [] }) as { total: number; counts: Record<string, number> | null; pairs: { a: ContactRow; b: ContactRow; level: string; reasons: string[]; score: number }[] };
  const d = { ...d0, counts: d0.counts ?? {} };
  const ms = (merges ?? []) as { id: string; at: string; by: string | null; kept_id: string; kept: string; merged_id: string; merged: string; restored_at: string | null }[];
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="dup-page">
      {back}
      <PageHeader title="Liên hệ trùng lặp" eyebrow="Chất lượng dữ liệu" description="Phát hiện theo email, số điện thoại (đã chuẩn hóa) và họ tên có / không dấu. Mỗi cặp cần người có quyền xem xét — không tự động gộp." />
      {error ? <Alert tone="error">{error.message}</Alert> : null}
      <nav className="flex flex-wrap gap-1.5" aria-label="Mức độ trùng">
        {[["", "Tất cả", Object.values(d.counts).reduce((s, n) => s + n, 0)], ["strong", "Trùng mạnh", d.counts.strong], ["likely", "Có khả năng trùng", d.counts.likely], ["verify", "Cần kiểm tra", d.counts.verify]].map(([k, l, n]) => (
          <Link key={k as string} href={`/lien-he/trung-lap${k ? `?muc=${k}` : ""}`} aria-current={(level ?? "") === k ? "true" : undefined} className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium hover:bg-muted", (level ?? "") === k ? "border-primary bg-primary-soft text-primary" : "bg-card")}>{l as string}<span className="tabular-nums text-muted-foreground">{(n as number) ?? 0}</span></Link>))}
      </nav>
      {d.pairs.length === 0 ? <EmptyState title="Không có cặp nghi trùng nào cần xử lý" /> : (
        <ul className="flex flex-col gap-3" data-testid="dup-list">{d.pairs.map((p) => (
          <li key={`${p.a.id}-${p.b.id}`} className="rounded-xl border bg-card p-3 text-sm" data-testid="dup-pair">
            <div className="flex flex-wrap items-center gap-2"><span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", LEVEL[p.level]?.tone)}>{LEVEL[p.level]?.label} · {p.score}</span><span className="text-xs text-muted-foreground">{p.reasons.join(" · ")}</span></div>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">{[p.a, p.b].map((c) => (
              <div key={c.id}><p className="font-medium"><Link href={`/lien-he/${c.id}`} target="_blank" className="text-primary hover:underline">{c.code} · {c.full_name}</Link></p>
                <p className="text-xs text-muted-foreground">{[c.job_title, c.account_name].filter(Boolean).join(" · ") || "—"}</p><p className="text-xs text-muted-foreground">{[c.phone, c.email].filter(Boolean).join(" · ") || "—"}</p></div>))}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2"><Link href={`/lien-he/trung-lap?a=${p.a.id}&b=${p.b.id}`} className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary-hover" data-testid="dup-compare-link">So sánh & gộp</Link><DupActions a={p.a.id} b={p.b.id} /></div>
          </li>))}</ul>)}
      <section className="rounded-xl border bg-card p-4" data-testid="merge-history"><h2 className="text-sm font-semibold">Lịch sử gộp</h2>
        {ms.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Chưa có lần gộp nào.</p> : (
          <ul className="mt-2 divide-y text-sm">{ms.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-testid="merge-item"><span className="text-xs text-muted-foreground">{formatDateTime(m.at)} · {m.by ?? "—"}</span>
              <span className="flex-1">Gộp <strong>{m.merged}</strong> vào <Link href={`/lien-he/${m.kept_id}`} className="text-primary hover:underline">{m.kept}</Link></span>
              {m.restored_at ? <span className="text-xs text-muted-foreground">Đã khôi phục {formatDateTime(m.restored_at)}</span> : <RestoreMergeButton id={m.id} />}</li>))}</ul>)}</section>
    </div>
  );
}
