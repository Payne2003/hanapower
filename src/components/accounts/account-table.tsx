"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Download, RotateCcw, Archive, UserRoundCheck, Workflow } from "lucide-react";
import { Avatar } from "@/components/ui/page-header";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/dates";
import { COLUMNS, PRIORITY, SEGMENTS, STAGE, STAGES, TIER, TYPES, sizeLabel, vnd, type AccountRow, type ColKey } from "@/lib/account-ui";
import { bulkAccountsAction, type BulkResult } from "@/app/(app)/tai-khoan/actions";

export type Caps = { write: boolean; assign: boolean; archive: boolean; export: boolean };

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
const daysAgo = (iso: string | null, today: string) => (iso ? Math.max(0, Math.round((Date.parse(today) - Date.parse(iso.slice(0, 10))) / 86400000)) : null);

export function Cell({ k, r, today }: { k: ColKey; r: AccountRow; today: string }) {
  switch (k) {
    case "code": return <span className="font-mono text-xs text-muted-foreground">{r.code}</span>;
    case "short_name": return <>{r.short_name ?? "—"}</>;
    case "type": return <span className="whitespace-nowrap">{TYPES[r.type] ?? r.type}</span>;
    case "segment": return <>{r.segment ? SEGMENTS[r.segment] : "—"}</>;
    case "industry": return <span className="whitespace-nowrap">{r.industry_name ?? "—"}</span>;
    case "size": return <>{sizeLabel(r.employee_count)}</>;
    case "tax_code": return <span className="tabular-nums">{r.tax_code ?? "—"}</span>;
    case "phone": return <>{r.phone ?? "—"}</>;
    case "email": return <span className="break-all">{r.email ?? "—"}</span>;
    case "website": return <span className="break-all">{r.website ?? "—"}</span>;
    case "address": return <span className="line-clamp-2">{r.address ?? "—"}</span>;
    case "province": return <>{r.province ?? "—"}</>;
    case "contact": return <span className="whitespace-nowrap">{r.primary_contact_name ?? (r.contact_count ? "Chưa chọn chính" : "—")}</span>;
    case "owner": return r.owner_name ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Avatar name={r.owner_name} className="size-5 text-[9px]" />{r.owner_name}</span> : <span className={`${chip} bg-amber-50 text-amber-700`}>Chưa giao</span>;
    case "dept": return <span className="whitespace-nowrap">{r.owner_depts?.length ? r.owner_depts.join(", ") : "—"}</span>;
    case "stage": return <span className={cn(chip, STAGE[r.stage]?.tone)}>{STAGE[r.stage]?.label ?? r.stage}</span>;
    case "priority": return <span className={cn(chip, PRIORITY[r.priority]?.tone)}>{PRIORITY[r.priority]?.label ?? r.priority}</span>;
    case "score":
      return r.scored && r.score !== null
        ? <span className="inline-flex flex-col items-end gap-0.5"><span className="font-semibold tabular-nums">{r.score}</span><span className={cn(chip, TIER[r.tier ?? ""]?.tone)}>{TIER[r.tier ?? ""]?.label}</span></span>
        : <span className="text-xs text-muted-foreground" title="Chưa đủ dữ liệu giao dịch để chấm điểm">Chưa đủ dữ liệu</span>;
    case "contracts": return <span className="tabular-nums">{r.contract_count}</span>;
    case "value": return <span className="tabular-nums">{vnd(r.contract_value, true)}</span>;
    case "projects": return <span className="tabular-nums">{r.project_active}</span>;
    case "revenue": return <span className="tabular-nums">{r.revenue === null ? "—" : vnd(r.revenue, true)}</span>;
    case "debt":
      return r.debt === null ? <>—</> : (
        <span className="tabular-nums">{vnd(r.debt, true)}{r.debt_overdue ? <span className="block text-xs font-medium text-red-700">Quá hạn {vnd(r.debt_overdue, true)}</span> : null}</span>
      );
    case "interaction": {
      const d = daysAgo(r.last_interaction, today);
      return d === null ? <span className="text-xs text-amber-700">Chưa có</span> : <span className="whitespace-nowrap">{formatDate(r.last_interaction!.slice(0, 10))}<span className="block text-xs text-muted-foreground">{d === 0 ? "Hôm nay" : `${d} ngày trước`}</span></span>;
    }
    case "care": return r.next_care_date ? <span className={cn("whitespace-nowrap", r.next_care_date < today && "font-medium text-red-700")}>{formatDate(r.next_care_date)}{r.next_care_date < today ? <span className="block text-xs">Quá hạn</span> : null}</span> : <>—</>;
    case "created": return <span className="whitespace-nowrap">{formatDate(r.created_at.slice(0, 10))}</span>;
    case "updated": return <span className="whitespace-nowrap">{formatDate(r.updated_at.slice(0, 10))}</span>;
    default: return null;
  }
}

export function AccountTable({ rows, cols, moneyOk, archived, sortLinks, sort, dir, openHref, selectedId, people, caps, exportHref, today }: {
  rows: AccountRow[]; cols: ColKey[]; moneyOk: boolean; archived: boolean; sortLinks: Record<string, string>; sort: string; dir: "asc" | "desc";
  openHref: Record<string, string>; selectedId: string | null; people: [string, string][]; caps: Caps; exportHref: string; today: string;
}) {
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<BulkResult | null>(null);
  const [owner, setOwner] = useState("");
  const [stage, setStage] = useState("");
  const visible = COLUMNS.filter((c) => cols.includes(c.key) && c.key !== "name" && (moneyOk || !c.money));
  const ordered = cols.map((k) => visible.find((c) => c.key === k)).filter((c): c is (typeof visible)[number] => Boolean(c));
  const ids = [...sel];
  const allOn = rows.length > 0 && rows.every((r) => sel.has(r.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const run = (op: "assign" | "stage" | "archive" | "restore") => {
    let note: string | undefined;
    if (op === "stage" && stage === "churned") { const v = window.prompt("Lý do ngừng hợp tác?"); if (v === null) return; note = v; }
    if (op === "archive") { if (!window.confirm(`Lưu trữ ${ids.length} khách hàng đã chọn? Có thể khôi phục sau.`)) return; }
    start(async () => {
      const r = await bulkAccountsAction(op, ids, { owner, stage, note });
      setMsg(r);
      if (r.ok) { setSel(new Set()); router.refresh(); }
    });
  };
  const open = (id: string) => router.replace(openHref[id]!, { scroll: false });

  const th = "px-3 py-2.5 whitespace-nowrap";
  const stickyName = "sticky left-10 z-[1] bg-inherit";
  return (
    <div className="flex flex-col gap-3">
      {sel.size > 0 ? (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft px-3 py-2 text-sm shadow-sm" role="region" aria-label="Thao tác hàng loạt" data-testid="bulk-bar">
          <span className="font-medium" data-testid="bulk-count">Đã chọn {sel.size}</span>
          {!archived && caps.assign ? (
            <span className="inline-flex items-center gap-1.5">
              <select value={owner} onChange={(e) => setOwner(e.target.value)} className="select-chevron h-8 rounded-lg border border-input bg-card px-2 pr-7 text-xs" aria-label="Nhân viên phụ trách mới" data-testid="bulk-owner">
                <option value="">Giao cho…</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <Button size="sm" variant="outline" disabled={!owner || pending} onClick={() => run("assign")} data-testid="bulk-assign"><UserRoundCheck />Giao</Button>
            </span>
          ) : null}
          {!archived && caps.write ? (
            <span className="inline-flex items-center gap-1.5">
              <select value={stage} onChange={(e) => setStage(e.target.value)} className="select-chevron h-8 rounded-lg border border-input bg-card px-2 pr-7 text-xs" aria-label="Giai đoạn mới" data-testid="bulk-stage">
                <option value="">Đổi giai đoạn…</option>{STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              <Button size="sm" variant="outline" disabled={!stage || pending} onClick={() => run("stage")} data-testid="bulk-stage-apply"><Workflow />Áp dụng</Button>
            </span>
          ) : null}
          {caps.export ? <a className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input bg-card px-3 text-xs font-medium hover:bg-muted" href={`${exportHref}${exportHref.includes("?") ? "&" : "?"}ids=${ids.join(",")}`} data-testid="bulk-export"><Download className="size-4" aria-hidden />Xuất đã chọn</a> : null}
          {caps.archive && !archived ? <Button size="sm" variant="outline" disabled={pending} onClick={() => run("archive")} data-testid="bulk-archive"><Archive />Lưu trữ</Button> : null}
          {caps.archive && archived ? <Button size="sm" variant="outline" disabled={pending} onClick={() => run("restore")} data-testid="bulk-restore"><RotateCcw />Khôi phục</Button> : null}
          <button type="button" className="ml-auto text-xs underline" onClick={() => setSel(new Set())}>Bỏ chọn</button>
        </div>
      ) : null}
      {msg ? (
        <Alert tone={msg.ok ? (msg.skipped.length ? "warning" : "success") : "error"} data-testid="bulk-message">
          {msg.ok ? msg.message : msg.error}
          {msg.ok && msg.skipped.length ? <ul className="mt-1 list-disc pl-5 text-xs">{msg.skipped.slice(0, 8).map((s) => <li key={s.id}>{s.code ?? s.id}: {s.reason}</li>)}</ul> : null}
        </Alert>
      ) : null}
      <div className="relative overflow-x-auto rounded-xl border bg-card shadow-[var(--shadow-card)]" data-testid="list-account">
        <table className="w-full min-w-[900px] border-collapse text-sm" data-testid="account-table">
          <thead className="border-b bg-muted/50 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <tr>
              <th scope="col" className="sticky left-0 z-[2] w-10 bg-muted px-3 py-2.5"><input type="checkbox" aria-label="Chọn tất cả dòng trên trang" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))} className="size-4 accent-[var(--primary)]" data-testid="select-all" /></th>
              <th scope="col" className={cn(th, "sticky left-10 z-[2] min-w-[14rem] bg-muted")} aria-sort={sort === "name" ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                <Link href={sortLinks.name ?? "#"} className="inline-flex items-center gap-1 hover:text-foreground">Khách hàng{sort === "name" ? (dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />) : null}</Link>
              </th>
              {ordered.map((c) => (
                <th key={c.key} scope="col" className={cn(th, c.align === "right" && "text-right")} aria-sort={c.sort && sort === c.sort ? (dir === "asc" ? "ascending" : "descending") : "none"}>
                  {c.sort ? <Link href={sortLinks[c.sort] ?? "#"} className="inline-flex items-center gap-1 hover:text-foreground">{c.label}{sort === c.sort ? (dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />) : null}</Link> : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.id} id={`row-${r.id}`} data-testid="account-row" data-row-id={r.id} data-code={r.code} aria-selected={selectedId === r.id}
                className={cn("cursor-pointer bg-card hover:bg-muted/40", selectedId === r.id && "bg-primary-soft hover:bg-primary-soft")}
                onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button,input,select,label")) open(r.id); }}>
                <td className="sticky left-0 z-[1] w-10 bg-inherit px-3 py-3"><input type="checkbox" aria-label={`Chọn ${r.name}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} className="size-4 accent-[var(--primary)]" /></td>
                <td className={cn("min-w-[14rem] px-3 py-3", stickyName)}>
                  <div className="flex items-center gap-2.5">
                    <Avatar name={r.short_name || r.name} className="size-8 text-xs" />
                    <div className="min-w-0">
                      <Link href={openHref[r.id]!} replace scroll={false} data-testid="open-account" data-open className="block truncate font-semibold text-foreground hover:text-primary hover:underline">{r.name}</Link>
                      <span className="block truncate text-xs text-muted-foreground">{r.code}{r.industry_name ? ` · ${r.industry_name}` : ""}</span>
                    </div>
                  </div>
                </td>
                {ordered.map((c) => <td key={c.key} className={cn("px-3 py-3 align-middle", c.align === "right" && "text-right")}><Cell k={c.key} r={r} today={today} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
