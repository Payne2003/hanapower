"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { PAY_TRIGGER } from "@/lib/contract-ui";
import { saveContractAction } from "@/app/(app)/hop-dong/actions";

type Item = { id?: string; description: string; unit: string; quantity: string; unit_price: string; discount_percent: string; fee_percent: string; tax_percent: string; unit_cost: string; scope_note: string };
type Pay = { label: string; percent: string; amount: string; trigger: string; due_date: string; due_days: string; note: string };
type Init = { terms: Record<string, string | boolean>; items: Item[]; payments: Pay[]; stamp: string; value: number; costOk: boolean; code: string };
const TERMS: { k: string; label: string; area?: boolean; type?: string }[] = [
  { k: "customer_legal_name", label: "Tên pháp lý khách hàng" }, { k: "customer_tax_code", label: "Mã số thuế" }, { k: "customer_address", label: "Địa chỉ" }, { k: "customer_rep_name", label: "Người đại diện" }, { k: "customer_rep_title", label: "Chức vụ người đại diện" }, { k: "customer_authorized_by", label: "Được ủy quyền bởi" },
  { k: "company_rep_title", label: "Chức vụ đại diện công ty" }, { k: "company_authorized_by", label: "Công ty ủy quyền bởi" }, { k: "effective_date", label: "Ngày hiệu lực", type: "date" }, { k: "expiry_date", label: "Ngày hết hạn", type: "date" },
  { k: "delivery_days", label: "Thời gian thực hiện (ngày)" }, { k: "warranty_months", label: "Bảo hành (tháng)" }, { k: "revision_limit", label: "Số lần chỉnh sửa cam kết" },
];
const AREAS: [string, string][] = [["scope_of_work", "Phạm vi công việc"], ["acceptance_criteria", "Tiêu chí nghiệm thu"], ["payment_terms", "Điều khoản thanh toán"], ["ip_terms", "Sở hữu trí tuệ / bản quyền"], ["termination_terms", "Chấm dứt hợp đồng"], ["confidentiality_terms", "Bảo mật"], ["note", "Ghi chú / điều khoản bổ sung (in trên PDF)"]];
const blankItem = (): Item => ({ description: "", unit: "", quantity: "1", unit_price: "0", discount_percent: "0", fee_percent: "0", tax_percent: "0", unit_cost: "0", scope_note: "" });
const blankPay = (): Pay => ({ label: "", percent: "", amount: "", trigger: "on_acceptance", due_date: "", due_days: "", note: "" });
const n = (v: string) => (v.trim() === "" ? null : Number(v.replace(/,/g, "")));

export function ContractEditor({ id, init }: { id: string; init: Init }) {
  const router = useRouter();
  const [terms, setTerms] = useState(init.terms); const [items, setItems] = useState(init.items); const [pays, setPays] = useState(init.payments);
  const [stamp, setStamp] = useState(init.stamp); const [value, setValue] = useState(init.value);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [dirty, setDirty] = useState(false); const [pending, start] = useTransition(); const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } setDirty(true); }, [terms, items, pays]);
  useEffect(() => { const h = (e: BeforeUnloadEvent) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } }; window.addEventListener("beforeunload", h); return () => window.removeEventListener("beforeunload", h); }, [dirty]);
  const setT = (k: string, v: string | boolean) => setTerms((t) => ({ ...t, [k]: v }));
  const save = () => start(async () => {
    const payloadTerms: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(terms)) payloadTerms[k] = typeof v === "boolean" ? v : String(v).trim() === "" ? null : String(v).trim();
    for (const k of ["delivery_days", "warranty_months", "revision_limit", "deposit_percent"]) if (typeof payloadTerms[k] === "string") payloadTerms[k] = Number(payloadTerms[k]);
    const r = await saveContractAction(id, {
      terms: payloadTerms, stamp,
      items: items.map((i) => ({ id: i.id, description: i.description, unit: i.unit || null, quantity: n(i.quantity), unit_price: n(i.unit_price), discount_percent: n(i.discount_percent) ?? 0, fee_percent: n(i.fee_percent) ?? 0, tax_percent: n(i.tax_percent) ?? 0, unit_cost: init.costOk ? n(i.unit_cost) ?? 0 : undefined, scope_note: i.scope_note || null })),
      payments: pays.map((p) => ({ label: p.label, percent: n(p.percent), amount: n(p.amount), trigger: p.trigger, due_date: p.due_date || null, due_days: n(p.due_days), note: p.note || null })),
    });
    if (r.ok && r.data) { setStamp(r.data.stamp); setValue(Number(r.data.value)); setDirty(false); setMsg({ ok: true, text: "Đã lưu hợp đồng." }); router.refresh(); } else if (!r.ok) setMsg({ ok: false, text: r.error });
  });
  return (
    <div className="flex flex-col gap-5" data-testid="contract-editor">
      <section className="rounded-xl border bg-card p-4"><h3 className="text-sm font-semibold">Thông tin pháp lý & thời hạn</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">{TERMS.map((t) => <Field key={t.k} label={t.label} htmlFor={`t-${t.k}`}><Input id={`t-${t.k}`} name={t.k} type={t.type ?? "text"} value={String(terms[t.k] ?? "")} onChange={(e) => setT(t.k, e.target.value)} /></Field>)}
          <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" checked={Boolean(terms.deposit_required)} onChange={(e) => setT("deposit_required", e.target.checked)} className="size-4 accent-[var(--primary)]" data-testid="deposit-required" />Yêu cầu đặt cọc trước khi kích hoạt</label>
          <Field label="Đặt cọc (%)" htmlFor="t-deposit_percent"><Input id="t-deposit_percent" inputMode="decimal" value={String(terms.deposit_percent ?? "")} onChange={(e) => setT("deposit_percent", e.target.value)} /></Field></div></section>
      <section className="rounded-xl border bg-card p-4"><h3 className="text-sm font-semibold">Điều khoản</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">{AREAS.map(([k, l]) => <Field key={k} label={l} htmlFor={`a-${k}`}><Textarea id={`a-${k}`} rows={3} value={String(terms[k] ?? "")} onChange={(e) => setT(k, e.target.value)} /></Field>)}
          {init.costOk ? <Field label="Ghi chú nội bộ (không in)" htmlFor="a-internal_note"><Textarea id="a-internal_note" rows={3} value={String(terms.internal_note ?? "")} onChange={(e) => setT("internal_note", e.target.value)} /></Field> : null}</div></section>
      <section className="rounded-xl border bg-card p-4"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Sản phẩm & dịch vụ</h3><Button type="button" variant="outline" size="sm" onClick={() => setItems((l) => [...l, blankItem()])} data-testid="add-item"><Plus className="size-4" aria-hidden />Thêm dòng</Button></div>
        <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[56rem] text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="px-1 py-1">Nội dung *</th><th className="px-1">ĐVT</th><th className="px-1">SL *</th><th className="px-1">Đơn giá *</th><th className="px-1">CK %</th><th className="px-1">Phí %</th><th className="px-1">Thuế %</th>{init.costOk ? <th className="px-1">Giá vốn</th> : null}<th /></tr></thead>
          <tbody>{items.map((it, i) => { const set = (k: keyof Item, v: string) => setItems((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
            return <tr key={i} data-testid="item-edit-row">
              <td className="px-1 py-1"><Input aria-label="Nội dung" value={it.description} onChange={(e) => set("description", e.target.value)} /></td><td className="w-20 px-1"><Input aria-label="Đơn vị" value={it.unit} onChange={(e) => set("unit", e.target.value)} /></td>
              <td className="w-24 px-1"><Input aria-label="Số lượng" inputMode="decimal" value={it.quantity} onChange={(e) => set("quantity", e.target.value)} /></td><td className="w-36 px-1"><Input aria-label="Đơn giá" inputMode="decimal" value={it.unit_price} onChange={(e) => set("unit_price", e.target.value)} /></td>
              <td className="w-20 px-1"><Input aria-label="Chiết khấu" inputMode="decimal" value={it.discount_percent} onChange={(e) => set("discount_percent", e.target.value)} /></td><td className="w-20 px-1"><Input aria-label="Phí" inputMode="decimal" value={it.fee_percent} onChange={(e) => set("fee_percent", e.target.value)} /></td>
              <td className="w-20 px-1"><Input aria-label="Thuế" inputMode="decimal" value={it.tax_percent} onChange={(e) => set("tax_percent", e.target.value)} /></td>{init.costOk ? <td className="w-32 px-1"><Input aria-label="Giá vốn" inputMode="decimal" value={it.unit_cost} onChange={(e) => set("unit_cost", e.target.value)} /></td> : null}
              <td className="px-1"><button type="button" aria-label="Xóa dòng" className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-red-700" onClick={() => setItems((l) => l.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button></td></tr>; })}</tbody></table></div>
        <p className="mt-2 text-xs text-muted-foreground">Giá trị hợp đồng do máy chủ tính (công thức dùng chung với báo giá) sau khi lưu. Giá trị hiện tại: <strong className="text-foreground" data-testid="editor-value">{new Intl.NumberFormat("vi-VN").format(value)} ₫</strong></p></section>
      <section className="rounded-xl border bg-card p-4"><div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Lịch thanh toán</h3><Button type="button" variant="outline" size="sm" onClick={() => setPays((l) => [...l, blankPay()])} data-testid="add-payment"><Plus className="size-4" aria-hidden />Thêm đợt</Button></div>
        <div className="mt-3 flex flex-col gap-2">{pays.map((p, i) => { const set = (k: keyof Pay, v: string) => setPays((l) => l.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
          return <div key={i} className="grid items-end gap-2 sm:grid-cols-7" data-testid="payment-edit-row"><div className="sm:col-span-2"><Field label="Tên đợt" htmlFor={`pl-${i}`}><Input id={`pl-${i}`} value={p.label} onChange={(e) => set("label", e.target.value)} /></Field></div>
            <Field label="Tỷ lệ %" htmlFor={`pp-${i}`}><Input id={`pp-${i}`} inputMode="decimal" value={p.percent} onChange={(e) => set("percent", e.target.value)} /></Field><Field label="Số tiền (để trống = theo %)" htmlFor={`pa-${i}`}><Input id={`pa-${i}`} inputMode="decimal" value={p.amount} onChange={(e) => set("amount", e.target.value)} /></Field>
            <Field label="Điều kiện" htmlFor={`pt-${i}`}><Select id={`pt-${i}`} value={p.trigger} onChange={(e) => set("trigger", e.target.value)}>{Object.entries(PAY_TRIGGER).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <Field label="Hạn" htmlFor={`pd-${i}`}><Input id={`pd-${i}`} type="date" value={p.due_date} onChange={(e) => set("due_date", e.target.value)} /></Field>
            <button type="button" aria-label="Xóa đợt" className="mb-1 w-fit rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-red-700" onClick={() => setPays((l) => l.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button></div>; })}
          {pays.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có lịch thanh toán. Tổng các đợt phải khớp giá trị hợp đồng trước khi gửi duyệt.</p> : null}</div></section>
      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 border-t bg-background/95 px-1 py-3 backdrop-blur">
        <Button type="button" onClick={save} disabled={pending} data-testid="save-contract">{pending ? "Đang lưu…" : "Lưu hợp đồng"}</Button>
        {dirty ? <span className="text-xs text-amber-700" data-testid="dirty">Có thay đổi chưa lưu</span> : null}
        {msg ? <span className={msg.ok ? "text-sm text-emerald-700" : "text-sm text-red-700"} role={msg.ok ? "status" : "alert"} data-testid="editor-msg">{msg.text}</span> : null}
        <a href={`/hop-dong/${id}`} className="ml-auto text-sm text-primary hover:underline">Quay lại hợp đồng {init.code}</a>
      </div>
    </div>
  );
}
