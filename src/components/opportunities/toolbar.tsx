"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Bookmark, Columns3, GripVertical, Search, SlidersHorizontal, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { COLUMNS, DEFAULT_COLS, KPIS, type ColKey } from "@/lib/opp-ui";
import { deleteViewAction, saveViewAction, setPrefAction } from "@/app/(app)/co-hoi/actions";

const pop = "absolute right-0 z-30 mt-2 w-80 max-w-[90vw] rounded-xl border bg-card p-3 text-sm shadow-[var(--shadow-pop)]";
const trigger = "inline-flex h-10 cursor-pointer list-none items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted [&::-webkit-details-marker]:hidden";

/** Ô tìm kiếm phía máy chủ (không phân biệt dấu): gõ xong 350ms mới tìm, giữ các bộ lọc khác, về trang 1. */
export function SearchBox({ defaultValue }: { defaultValue: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [v, setV] = useState(defaultValue);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => {
      const p = new URLSearchParams(sp.toString());
      if (v.trim()) p.set("q", v.trim()); else p.delete("q");
      p.delete("trang"); p.delete("chon"); p.delete("tab");
      router.replace(`${path}${p.toString() ? `?${p}` : "?loc="}`, { scroll: false });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  return (
    <label className="relative block min-w-[16rem] flex-1">
      <span className="sr-only">Tìm theo tên cơ hội, mã, khách hàng, người liên hệ, sản phẩm (có hoặc không dấu)</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input type="search" value={v} onChange={(e) => setV(e.target.value)} placeholder="Tìm tên cơ hội, mã, khách hàng, sản phẩm (có/không dấu)…" data-testid="opp-search"
        className="h-10 w-full rounded-lg border border-input bg-card pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    </label>
  );
}

/** Chọn cột + thứ tự (mũi tên hoặc kéo-thả); "Lưu làm mặc định" ghi vào cấu hình riêng của người dùng. */
export function ColumnPicker({ cols, costOk }: { cols: ColKey[]; costOk: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [list, setList] = useState<ColKey[]>(cols);
  const [msg, setMsg] = useState<string | null>(null);
  const [drag, setDrag] = useState<ColKey | null>(null);
  const [pending, start] = useTransition();
  const avail = COLUMNS.filter((c) => c.key !== "name" && (costOk || !c.cost));
  const on = (k: ColKey) => list.includes(k);
  const toggle = (k: ColKey) => setList((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]));
  const move = (k: ColKey, d: -1 | 1) => setList((l) => { const i = l.indexOf(k), j = i + d; if (i < 0 || j < 0 || j >= l.length) return l; const n = [...l]; [n[i], n[j]] = [n[j]!, n[i]!]; return n; });
  const drop = (target: ColKey) => setList((l) => {
    if (!drag || drag === target) return l;
    const n = l.filter((x) => x !== drag); const i = n.indexOf(target);
    n.splice(i + (l.indexOf(drag) < l.indexOf(target) ? 1 : 0), 0, drag);
    return n;
  });
  const apply = () => { const p = new URLSearchParams(sp.toString()); p.set("cot", list.join(",")); router.replace(`${path}?${p}`, { scroll: false }); };
  const saveDefault = () => start(async () => { const r = await setPrefAction("opp.columns", list); setMsg(r.ok ? "Đã lưu làm mặc định cho riêng bạn." : r.error); if (r.ok) router.refresh(); });
  return (
    <details className="relative" data-testid="column-picker">
      <summary className={trigger}><Columns3 className="size-4" aria-hidden />Cột hiển thị</summary>
      <div className={pop}>
        <p className="mb-2 text-xs text-muted-foreground">Cột Cơ hội luôn hiện và được ghim bên trái. Kéo-thả hoặc dùng mũi tên để đổi thứ tự; kéo mép tiêu đề trên bảng để đổi độ rộng.</p>
        <ul className="max-h-72 overflow-auto pr-1">
          {list.map((k, i) => { const c = COLUMNS.find((x) => x.key === k); return c && avail.includes(c) ? (
            <li key={k} draggable onDragStart={() => setDrag(k)} onDragOver={(e) => e.preventDefault()} onDrop={() => { drop(k); setDrag(null); }} className="flex items-center gap-2 rounded py-1 hover:bg-muted/50" data-testid={`col-item-${k}`}>
              <GripVertical className="size-4 shrink-0 cursor-grab text-muted-foreground" aria-hidden />
              <input id={`col-${k}`} type="checkbox" checked onChange={() => toggle(k)} className="size-4 accent-[var(--primary)]" />
              <label htmlFor={`col-${k}`} className="flex-1">{c.label}</label>
              <button type="button" aria-label={`Đưa cột ${c.label} lên`} disabled={i === 0} onClick={() => move(k, -1)} className="grid size-6 place-items-center rounded hover:bg-muted disabled:opacity-30"><ArrowUp className="size-3.5" aria-hidden /></button>
              <button type="button" aria-label={`Đưa cột ${c.label} xuống`} disabled={i === list.length - 1} onClick={() => move(k, 1)} className="grid size-6 place-items-center rounded hover:bg-muted disabled:opacity-30"><ArrowDown className="size-3.5" aria-hidden /></button>
            </li>) : null; })}
          {avail.filter((c) => !on(c.key)).map((c) => (
            <li key={c.key} className="flex items-center gap-2 py-1 pl-6 text-muted-foreground">
              <input id={`col-${c.key}`} type="checkbox" checked={false} onChange={() => toggle(c.key)} className="size-4 accent-[var(--primary)]" /><label htmlFor={`col-${c.key}`}>{c.label}</label>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={apply} data-testid="columns-apply">Áp dụng</Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={saveDefault} data-testid="columns-save">Lưu làm mặc định</Button>
          <Button size="sm" variant="ghost" onClick={() => setList(DEFAULT_COLS)}>Mặc định hệ thống</Button>
        </div>
        {msg ? <p className="mt-2 text-xs text-muted-foreground" role="status">{msg}</p> : null}
      </div>
    </details>
  );
}

/** Chọn KPI hiển thị đầu trang (lưu riêng cho từng người dùng). */
export function KpiPicker({ shown }: { shown: string[] }) {
  const router = useRouter();
  const [list, setList] = useState<string[]>(shown);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const toggle = (k: string) => setList((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]));
  const save = () => start(async () => { const r = await setPrefAction("opp.kpis", list); setMsg(r.ok ? "Đã lưu." : r.error); if (r.ok) router.refresh(); });
  return (
    <details className="relative" data-testid="kpi-picker">
      <summary className={trigger}><SlidersHorizontal className="size-4" aria-hidden />Chỉ số</summary>
      <div className={pop}>
        <p className="mb-2 text-xs text-muted-foreground">Chọn chỉ số hiển thị. Bấm vào một chỉ số để lọc danh sách tương ứng.</p>
        <ul className="max-h-72 overflow-auto">{KPIS.map((k) => (
          <li key={k.key}><label className="flex items-center gap-2 py-1"><input type="checkbox" checked={list.includes(k.key)} onChange={() => toggle(k.key)} className="size-4 accent-[var(--primary)]" />{k.label}</label></li>
        ))}</ul>
        <div className="mt-3 flex items-center gap-2"><Button size="sm" disabled={pending || list.length === 0} onClick={save} data-testid="kpi-save">Lưu</Button>{msg ? <span className="text-xs text-muted-foreground" role="status">{msg}</span> : null}</div>
      </div>
    </details>
  );
}

function SaveViewForm({ params, canShare }: { params: string; canShare: boolean }) {
  const [state, action] = useActionState(saveViewAction, null);
  return (
    <form action={action} className="flex flex-col gap-2" data-testid="save-view-form">
      <input type="hidden" name="params" value={params} />
      <Input name="name" placeholder="Tên góc nhìn" required maxLength={60} aria-label="Tên góc nhìn" />
      {canShare ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="shared" className="size-4 accent-[var(--primary)]" />Dùng chung cho cả doanh nghiệp</label> : null}
      <FormMessage state={state} />
      <SubmitButton pendingText="Đang lưu…">Lưu góc nhìn hiện tại</SubmitButton>
    </form>
  );
}

export function ViewsMenu({ views, params, canShare, defaultView }: {
  views: { id: string; name: string; params: string; shared: boolean; mine: boolean }[]; params: string; canShare: boolean; defaultView: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const clean = params.replace(/^\?/, "").replace(/(^|&)(trang|chon|tab)=[^&]*/g, "").replace(/^&/, "");
  const setDefault = () => start(async () => { const r = await setPrefAction("opp.default_view", clean || null); setMsg(r.ok ? "Đã đặt làm chế độ xem mặc định của bạn." : r.error); if (r.ok) router.refresh(); });
  return (
    <details className="relative" data-testid="views-menu">
      <summary className={trigger}><Bookmark className="size-4" aria-hidden />Góc nhìn</summary>
      <div className={pop}>
        {views.length ? (
          <ul className="mb-3 max-h-48 overflow-auto" data-testid="saved-views">{views.map((v) => (
            <li key={v.id} className="flex items-center gap-1 py-1">
              <Link href={`/co-hoi${v.params ? `?${v.params}` : "?loc="}`} className="flex-1 truncate hover:text-primary hover:underline" data-testid="saved-view-link">{v.name}{v.shared ? <span className="ml-1 text-xs text-muted-foreground">· dùng chung</span> : null}</Link>
              {v.mine ? <button type="button" aria-label={`Xóa góc nhìn ${v.name}`} className="grid size-6 place-items-center rounded hover:bg-muted" onClick={() => start(async () => { await deleteViewAction(v.id); router.refresh(); })}><Trash2 className="size-3.5" aria-hidden /></button> : null}
            </li>))}</ul>
        ) : <p className="mb-3 text-xs text-muted-foreground">Chưa có góc nhìn nào được lưu.</p>}
        <SaveViewForm params={clean} canShare={canShare} />
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
          <Button size="sm" variant="outline" disabled={pending} onClick={setDefault} data-testid="set-default-view"><Star />Đặt bộ lọc hiện tại làm mặc định</Button>
          {defaultView ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { await setPrefAction("opp.default_view", null); setMsg("Đã bỏ chế độ xem mặc định."); router.refresh(); })}>Bỏ mặc định</Button> : null}
        </div>
        {msg ? <Alert tone="info" className="mt-2 px-2 py-1 text-xs">{msg}</Alert> : null}
      </div>
    </details>
  );
}
