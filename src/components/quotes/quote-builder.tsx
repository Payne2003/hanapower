"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AlertTriangle, ArrowLeft, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/alert";
import { DUE_RULE } from "@/lib/quote-ui";
import { vnd } from "@/lib/sales-ui";
import { previewQuoteAction, saveQuoteDraftAction, type Preview } from "@/app/(app)/bao-gia/actions";

export type CatalogItem = { id: string; code: string | null; name: string; unit: string | null; price: number | null; min_price: number | null };
type Line = { key: string; id?: string; product_id: string | null; description: string; unit: string; quantity: string; unit_price: string; discount_percent: string; fee_percent: string; tax_percent: string; unit_cost: string; scope_note: string };
type Pay = { key: string; label: string; percent: string; due_rule: string; due_days: string };
type Init = { lines: Omit<Line, "key">[]; payments: Omit<Pay, "key">[]; terms: Record<string, string>; stamp: string };
let seq = 0; const k = () => `k${++seq}`;
const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(/,/g, "")));

/** Quote Builder toàn màn hình: danh mục (trái) · dòng báo giá + điều khoản (giữa) · tính giá / cảnh báo (phải). Mọi số tiền do backend tính (quote_price_preview); lưu nháp + tự động lưu + cảnh báo chưa lưu + khóa đồng thời. */
export function QuoteBuilder({ id, code, version, opportunityId, backHref, catalog, init, costOk, canDiscount, levels }: {
  id: string; code: string; version: number; opportunityId: string; backHref: string; catalog: CatalogItem[]; init: Init; costOk: boolean; canDiscount: boolean; levels: { level: number; label: string; reasons: string[] }[];
}) {
  const [lines, setLines] = useState<Line[]>(() => init.lines.map((l) => ({ ...l, key: k() })));
  const [pays, setPays] = useState<Pay[]>(() => init.payments.map((p) => ({ ...p, key: k() })));
  const [terms, setTerms] = useState<Record<string, string>>(init.terms);
  const [stamp, setStamp] = useState(init.stamp);
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState("");
  const [pv, setPv] = useState<Preview | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const auto = useRef<ReturnType<typeof setTimeout> | null>(null);

  const payload = useCallback(() => ({
    terms: { scope_of_work: terms.scope_of_work ?? "", acceptance_criteria: terms.acceptance_criteria ?? "", payment_terms: terms.payment_terms ?? "", delivery_days: terms.delivery_days ?? "", revision_limit: terms.revision_limit ?? "", special_payment: terms.special_payment === "on",
      expiry_date: terms.expiry_date ?? "", recipient_name: terms.recipient_name ?? "", billing_address: terms.billing_address ?? "", note: terms.note ?? "", ...(costOk ? { internal_note: terms.internal_note ?? "" } : {}) },
    lines: lines.map((l) => ({ id: l.id, product_id: l.product_id, description: l.description, unit: l.unit, quantity: num(l.quantity), unit_price: num(l.unit_price), discount_percent: num(l.discount_percent) ?? 0, fee_percent: num(l.fee_percent) ?? 0, tax_percent: num(l.tax_percent) ?? 0, ...(costOk ? { unit_cost: num(l.unit_cost) ?? 0 } : {}), scope_note: l.scope_note })),
    payments: pays.map((p) => ({ label: p.label, percent: num(p.percent), due_rule: p.due_rule, due_days: num(p.due_days) })), stamp,
  }), [terms, lines, pays, stamp, costOk]);

  const touch = () => setDirty(true);
  // xem trước giá do backend tính (debounce)
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const r = await previewQuoteAction(lines.map((l) => ({ product_id: l.product_id, quantity: num(l.quantity) ?? 0, unit_price: num(l.unit_price) ?? 0, discount_percent: num(l.discount_percent) ?? 0, fee_percent: num(l.fee_percent) ?? 0, tax_percent: num(l.tax_percent) ?? 0, unit_cost: num(l.unit_cost) ?? 0 })), opportunityId);
      if (r.ok && r.data) setPv(r.data);
    }, 350);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [lines, opportunityId]);

  const save = useCallback((silent = false) => start(async () => {
    const r = await saveQuoteDraftAction(id, payload());
    if (r.ok && r.data) { setStamp(r.data.stamp); setDirty(false); setSavedAt(new Date().toLocaleTimeString("vi-VN")); setMsg(silent ? null : { ok: true, text: "Đã lưu bản nháp." }); }
    else if (!r.ok) setMsg({ ok: false, text: r.error });
  }), [id, payload]);
  // tự động lưu 8 giây sau lần sửa cuối
  useEffect(() => { if (!dirty) return; if (auto.current) clearTimeout(auto.current); auto.current = setTimeout(() => save(true), 8000); return () => { if (auto.current) clearTimeout(auto.current); }; }, [dirty, lines, pays, terms, save]);
  useEffect(() => { const h = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } }; window.addEventListener("beforeunload", h); return () => window.removeEventListener("beforeunload", h); }, [dirty]);

  const addProduct = (p: CatalogItem) => { setLines((l) => [...l, { key: k(), product_id: p.id, description: p.name, unit: p.unit ?? "", quantity: "1", unit_price: p.price !== null ? String(p.price) : "", discount_percent: "0", fee_percent: "0", tax_percent: "0", unit_cost: "0", scope_note: "" }]); touch(); };
  const addManual = () => { setLines((l) => [...l, { key: k(), product_id: null, description: "", unit: "", quantity: "1", unit_price: "", discount_percent: "0", fee_percent: "0", tax_percent: "0", unit_cost: "0", scope_note: "" }]); touch(); };
  const upd = (key: string, f: keyof Line, v: string) => { setLines((l) => l.map((x) => (x.key === key ? { ...x, [f]: v } : x))); touch(); };
  const sumPct = pays.reduce((s, p) => s + (num(p.percent) ?? 0), 0);
  const filtered = useMemo(() => { const t = search.trim().toLowerCase(); return catalog.filter((c) => !t || c.name.toLowerCase().includes(t) || (c.code ?? "").toLowerCase().includes(t)).slice(0, 60); }, [catalog, search]);
  const cell = "h-8 w-full rounded-md border border-input bg-card px-2 text-sm tabular-nums";
  const T = (f: string) => terms[f] ?? "";
  const setT = (f: string, v: string) => { setTerms((t) => ({ ...t, [f]: v })); touch(); };

  return (
    <div className="flex min-h-[calc(100vh-6rem)] flex-col gap-3" data-testid="quote-builder">
      <div className="flex flex-wrap items-center gap-3 border-b pb-3">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground" onClick={(e) => { if (dirty && !window.confirm("Bạn có thay đổi chưa lưu. Rời trang?")) e.preventDefault(); }}><ArrowLeft className="size-4" aria-hidden />Quay lại</Link>
        <h1 className="text-lg font-semibold">Soạn thảo {code} <span className="text-sm font-normal text-muted-foreground">· phiên bản {version}</span></h1>
        <span className="text-xs text-muted-foreground" data-testid="save-state" role="status">{pending ? "Đang lưu…" : dirty ? "Có thay đổi chưa lưu (tự động lưu sau 8 giây)" : savedAt ? `Đã lưu lúc ${savedAt}` : "Chưa có thay đổi"}</span>
        <div className="ml-auto flex gap-2"><Button variant="outline" onClick={() => window.open(`/bao-gia/${id}/pdf`, "_blank")} data-testid="builder-preview">Xem trước PDF (bản đã lưu)</Button><Button onClick={() => save(false)} disabled={pending} data-testid="builder-save">Lưu bản nháp</Button></div>
      </div>
      {msg ? <Alert tone={msg.ok ? "success" : "error"} data-testid="builder-msg">{msg.text}</Alert> : null}
      <div className="grid flex-1 gap-4 lg:grid-cols-[18rem_minmax(0,1fr)_20rem]">
        <aside className="flex flex-col gap-2 rounded-xl border bg-card p-3" aria-label="Danh mục sản phẩm" data-testid="catalog">
          <h2 className="text-sm font-semibold">Danh mục sản phẩm / dịch vụ</h2>
          <label className="relative block"><span className="sr-only">Tìm sản phẩm</span><Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm tên / mã…" className="h-9 w-full rounded-lg border border-input bg-card pl-8 pr-2 text-sm" data-testid="catalog-search" /></label>
          <ul className="max-h-[60vh] overflow-auto divide-y">{filtered.map((p) => (
            <li key={p.id} className="flex items-start gap-2 py-2"><div className="min-w-0 flex-1 text-sm"><p className="truncate font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.code ? `${p.code} · ` : ""}{p.price !== null ? `${vnd(p.price)}${p.unit ? ` / ${p.unit}` : ""}` : "Chưa có giá trong bảng giá"}</p></div>
              <Button size="sm" variant="outline" onClick={() => addProduct(p)} aria-label={`Thêm ${p.name}`}><Plus />Thêm</Button></li>))}
            {filtered.length === 0 ? <li className="py-3 text-sm text-muted-foreground">Không có sản phẩm phù hợp.</li> : null}</ul>
          <Button variant="outline" size="sm" onClick={addManual} data-testid="add-manual"><Plus />Thêm dòng nhập tay</Button>
        </aside>

        <main className="flex min-w-0 flex-col gap-4">
          <section className="rounded-xl border bg-card p-3"><h2 className="mb-2 text-sm font-semibold">Dòng báo giá</h2>
            <div className="overflow-x-auto"><table className="w-full min-w-[880px] text-sm" data-testid="builder-lines"><thead><tr className="text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="px-1 py-1">Nội dung</th><th className="px-1">ĐVT</th><th className="px-1 text-right">SL</th><th className="px-1 text-right">Đơn giá</th><th className="px-1 text-right">CK %</th><th className="px-1 text-right">Phí %</th><th className="px-1 text-right">Thuế %</th>{costOk ? <th className="px-1 text-right">Giá vốn</th> : null}<th className="px-1 text-right">Thành tiền</th><th /></tr></thead>
              <tbody>{lines.map((l, i) => (
                <tr key={l.key} className="align-top" data-testid="builder-line">
                  <td className="min-w-48 px-1 py-1"><input value={l.description} onChange={(e) => upd(l.key, "description", e.target.value)} className={cell} aria-label={`Nội dung dòng ${i + 1}`} /><input value={l.scope_note} onChange={(e) => upd(l.key, "scope_note", e.target.value)} placeholder="Phạm vi / ghi chú dòng" className={`${cell} mt-1 text-xs`} aria-label={`Ghi chú dòng ${i + 1}`} /></td>
                  <td className="w-20 px-1 py-1"><input value={l.unit} onChange={(e) => upd(l.key, "unit", e.target.value)} className={cell} aria-label={`ĐVT dòng ${i + 1}`} /></td>
                  <td className="w-20 px-1 py-1"><input value={l.quantity} inputMode="decimal" onChange={(e) => upd(l.key, "quantity", e.target.value)} className={`${cell} text-right`} aria-label={`Số lượng dòng ${i + 1}`} /></td>
                  <td className="w-32 px-1 py-1"><input value={l.unit_price} inputMode="decimal" onChange={(e) => upd(l.key, "unit_price", e.target.value)} className={`${cell} text-right`} aria-label={`Đơn giá dòng ${i + 1}`} /></td>
                  <td className="w-16 px-1 py-1"><input value={l.discount_percent} inputMode="decimal" disabled={!canDiscount} title={canDiscount ? undefined : "Cần quyền thay đổi chiết khấu"} onChange={(e) => upd(l.key, "discount_percent", e.target.value)} className={`${cell} text-right`} aria-label={`Chiết khấu dòng ${i + 1}`} /></td>
                  <td className="w-16 px-1 py-1"><input value={l.fee_percent} inputMode="decimal" onChange={(e) => upd(l.key, "fee_percent", e.target.value)} className={`${cell} text-right`} aria-label={`Phí dòng ${i + 1}`} /></td>
                  <td className="w-16 px-1 py-1"><input value={l.tax_percent} inputMode="decimal" onChange={(e) => upd(l.key, "tax_percent", e.target.value)} className={`${cell} text-right`} aria-label={`Thuế dòng ${i + 1}`} /></td>
                  {costOk ? <td className="w-28 px-1 py-1"><input value={l.unit_cost} inputMode="decimal" onChange={(e) => upd(l.key, "unit_cost", e.target.value)} className={`${cell} text-right`} aria-label={`Giá vốn dòng ${i + 1}`} /></td> : null}
                  <td className="w-32 px-1 py-1 text-right tabular-nums" data-testid="builder-line-total">{pv?.lines[i] ? vnd(pv.lines[i]!.total) : "—"}{pv?.lines[i]?.below_min ? <span className="block text-xs text-red-700">Dưới giá tối thiểu</span> : null}</td>
                  <td className="px-1 py-1"><button type="button" aria-label={`Xóa dòng ${i + 1}`} onClick={() => { setLines((x) => x.filter((y) => y.key !== l.key)); touch(); }} className="grid size-8 place-items-center rounded hover:bg-muted"><Trash2 className="size-4" aria-hidden /></button></td></tr>))}</tbody></table></div>
            {lines.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Chọn sản phẩm ở danh mục bên trái hoặc thêm dòng nhập tay.</p> : null}
          </section>

          <section className="grid gap-3 rounded-xl border bg-card p-3 sm:grid-cols-2"><h2 className="text-sm font-semibold sm:col-span-2">Điều khoản thương mại</h2>
            <div className="sm:col-span-2"><Field label="Phạm vi công việc" htmlFor="b-scope"><Textarea id="b-scope" rows={3} value={T("scope_of_work")} onChange={(e) => setT("scope_of_work", e.target.value)} /></Field></div>
            <div className="sm:col-span-2"><Field label="Tiêu chí nghiệm thu" htmlFor="b-acc"><Textarea id="b-acc" rows={2} value={T("acceptance_criteria")} onChange={(e) => setT("acceptance_criteria", e.target.value)} /></Field></div>
            <Field label="Điều khoản thanh toán (văn bản)" htmlFor="b-pt"><Textarea id="b-pt" rows={2} value={T("payment_terms")} onChange={(e) => setT("payment_terms", e.target.value)} /></Field>
            <div className="grid gap-3"><Field label="Thời gian thực hiện (ngày)" htmlFor="b-dd"><Input id="b-dd" inputMode="numeric" value={T("delivery_days")} onChange={(e) => setT("delivery_days", e.target.value)} /></Field>
              <Field label="Ngày hết hạn báo giá" htmlFor="b-exp"><Input id="b-exp" type="date" value={T("expiry_date")} onChange={(e) => setT("expiry_date", e.target.value)} /></Field></div>
            <Field label="Số lần chỉnh sửa cam kết" htmlFor="b-rev"><Input id="b-rev" inputMode="numeric" value={T("revision_limit")} onChange={(e) => setT("revision_limit", e.target.value)} /></Field>
            <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" checked={T("special_payment") === "on"} onChange={(e) => setT("special_payment", e.target.checked ? "on" : "")} className="size-4 accent-[var(--primary)]" />Điều khoản thanh toán đặc biệt (cần cấp duyệt tài chính)</label>
            <Field label="Người nhận báo giá" htmlFor="b-rcp"><Input id="b-rcp" value={T("recipient_name")} onChange={(e) => setT("recipient_name", e.target.value)} /></Field>
            <Field label="Địa chỉ xuất hóa đơn" htmlFor="b-bill"><Input id="b-bill" value={T("billing_address")} onChange={(e) => setT("billing_address", e.target.value)} /></Field>
            <div className="sm:col-span-2"><Field label="Ghi chú gửi khách" htmlFor="b-note"><Textarea id="b-note" rows={2} value={T("note")} onChange={(e) => setT("note", e.target.value)} /></Field></div>
            {costOk ? <div className="sm:col-span-2"><Field label="Ghi chú nội bộ (không gửi khách)" htmlFor="b-int"><Textarea id="b-int" rows={2} value={T("internal_note")} onChange={(e) => setT("internal_note", e.target.value)} /></Field></div> : null}
          </section>

          <section className="rounded-xl border bg-card p-3" data-testid="builder-payments"><div className="mb-2 flex items-center gap-3"><h2 className="text-sm font-semibold">Lịch thanh toán</h2><span className={`text-xs ${pays.length && sumPct !== 100 ? "text-red-700" : "text-muted-foreground"}`} data-testid="pay-sum">{pays.length ? `Tổng ${sumPct}% ${sumPct === 100 ? "✓" : "(phải đúng 100%)"}` : "Chưa có đợt nào"}</span>
            <Button size="sm" variant="outline" className="ml-auto" onClick={() => { setPays((p) => [...p, { key: k(), label: `Đợt ${p.length + 1}`, percent: "", due_rule: "on_acceptance", due_days: "" }]); touch(); }} data-testid="add-pay"><Plus />Thêm đợt</Button></div>
            <ul className="flex flex-col gap-2">{pays.map((p, i) => (
              <li key={p.key} className="grid gap-2 sm:grid-cols-[1fr_6rem_12rem_6rem_2rem]" data-testid="builder-pay">
                <input value={p.label} onChange={(e) => { setPays((x) => x.map((y) => (y.key === p.key ? { ...y, label: e.target.value } : y))); touch(); }} className={cell} aria-label={`Tên đợt ${i + 1}`} />
                <input value={p.percent} inputMode="decimal" placeholder="%" onChange={(e) => { setPays((x) => x.map((y) => (y.key === p.key ? { ...y, percent: e.target.value } : y))); touch(); }} className={`${cell} text-right`} aria-label={`Tỷ lệ đợt ${i + 1}`} />
                <Select value={p.due_rule} onChange={(e) => { setPays((x) => x.map((y) => (y.key === p.key ? { ...y, due_rule: e.target.value } : y))); touch(); }} aria-label={`Điều kiện đợt ${i + 1}`}>{Object.entries(DUE_RULE).map(([kk, l]) => <option key={kk} value={kk}>{l}</option>)}</Select>
                <input value={p.due_days} inputMode="numeric" placeholder="ngày" onChange={(e) => { setPays((x) => x.map((y) => (y.key === p.key ? { ...y, due_days: e.target.value } : y))); touch(); }} className={`${cell} text-right`} aria-label={`Số ngày đợt ${i + 1}`} />
                <button type="button" aria-label={`Xóa đợt ${i + 1}`} onClick={() => { setPays((x) => x.filter((y) => y.key !== p.key)); touch(); }} className="grid size-8 place-items-center rounded hover:bg-muted"><Trash2 className="size-4" aria-hidden /></button></li>))}</ul>
          </section>
        </main>

        <aside className="flex flex-col gap-3 lg:sticky lg:top-4 lg:self-start" aria-label="Tính giá" data-testid="pricing-panel">
          <section className="rounded-xl border bg-card p-3"><h2 className="mb-2 text-sm font-semibold">Tính giá (backend)</h2>
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm"><dt className="text-muted-foreground">Tạm tính</dt><dd className="tabular-nums" data-testid="pv-gross">{pv ? vnd(pv.gross) : "—"}</dd><dt className="text-muted-foreground">Chiết khấu</dt><dd className="tabular-nums" data-testid="pv-discount">{pv ? vnd(pv.discount) : "—"}</dd>
              <dt className="text-muted-foreground">Trước thuế</dt><dd className="tabular-nums" data-testid="pv-subtotal">{pv ? vnd(pv.subtotal) : "—"}</dd><dt className="text-muted-foreground">Thuế</dt><dd className="tabular-nums" data-testid="pv-tax">{pv ? vnd(pv.tax) : "—"}</dd>
              <dt className="border-t pt-1 font-semibold">Tổng cộng</dt><dd className="border-t pt-1 text-lg font-semibold tabular-nums" data-testid="pv-total">{pv ? vnd(pv.total) : "—"}</dd></dl>
            {costOk ? <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-t pt-3 text-sm"><dt className="text-muted-foreground">Giá vốn</dt><dd className="tabular-nums" data-testid="pv-cost">{pv?.cost ? vnd(pv.cost) : "Chưa nhập"}</dd><dt className="text-muted-foreground">Lợi nhuận</dt><dd className="tabular-nums" data-testid="pv-profit">{pv?.profit !== null && pv?.profit !== undefined ? vnd(pv.profit) : "—"}</dd><dt className="text-muted-foreground">Biên</dt><dd className="tabular-nums" data-testid="pv-margin">{pv?.margin_pct !== null && pv?.margin_pct !== undefined ? `${pv.margin_pct}%` : "—"}</dd></dl> : null}
          </section>
          <section className="rounded-xl border bg-card p-3 text-sm" data-testid="warnings"><h2 className="mb-2 text-sm font-semibold">Cảnh báo</h2>
            <ul className="flex flex-col gap-1.5">{pv?.any_below_min ? <li className="flex gap-1.5 text-red-700"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />Có dòng giá thấp hơn mức tối thiểu của bảng giá — cần cấp duyệt cao hơn.</li> : null}
              {pays.length && sumPct !== 100 ? <li className="flex gap-1.5 text-amber-700"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />Lịch thanh toán chưa đủ 100%.</li> : null}
              {lines.length === 0 ? <li className="text-muted-foreground">Chưa có dòng nào.</li> : null}
              {dirty ? <li className="text-amber-700">Cấp phê duyệt dự kiến cập nhật sau khi lưu.</li> : levels.length ? levels.map((l) => <li key={l.level}><strong>Cấp {l.level}</strong> · {l.label}<span className="block text-xs text-muted-foreground">{l.reasons.join(" · ")}</span></li>) : null}</ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
