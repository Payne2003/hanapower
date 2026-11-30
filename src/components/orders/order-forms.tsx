"use client";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { DELIVERY_METHOD, PRIORITY, WBS_KIND } from "@/lib/order-ui";
import type { ActionResult } from "@/lib/types";
import { acceptItemAction, addRevisionAction, assignItemAction, createOrderAction, deliveryAction, holdOrderAction, linkVideoAction, qcAddAction, qcFailAction, rejectDeliveryAction, resolveRevisionAction, saveOrderAction, saveResourceAction, saveWbsAction, setItemsAction } from "@/app/(app)/don-hang/actions";

type Opt = [string, string];
type Act = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;
/** Biểu mẫu chung: gửi server action, hiện thông báo, xóa biểu mẫu khi thành công. */
function AF({ action, children, label, variant, tid, cols = "sm:grid-cols-3", pending = "Đang lưu…" }: { action: Act; children: React.ReactNode; label: string; variant?: "default" | "outline" | "destructive"; tid: string; cols?: string; pending?: string }) {
  const [state, run] = useActionState(action, null); const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={run} className={`grid gap-3 ${cols}`} data-testid={tid}>{children}
      <div className="col-span-full"><FormMessage state={state} /><SubmitButton variant={variant} pendingText={pending}>{label}</SubmitButton></div>
    </form>
  );
}
const H = ({ n, v }: { n: string; v: string }) => <input type="hidden" name={n} value={v} />;
const F = ({ l, id, children }: { l: string; id: string; children: React.ReactNode }) => <Field label={l} htmlFor={id}>{children}</Field>;

/** Tạo đơn từ hợp đồng: chọn dòng và số lượng (mặc định = phần còn lại); khóa yêu cầu giúp bấm lại không tạo trùng. */
export function CreateOrderForm({ contract, lines }: { contract: string; lines: { id: string; label: string; remaining: number }[] }) {
  const [state, run] = useActionState(createOrderAction, null); const key = useId().replace(/:/g, "") + contract.slice(0, 8);
  const [k] = useState(() => `ui-${key}-${Math.random().toString(36).slice(2, 10)}`);
  return (
    <form action={run} className="flex flex-col gap-3" data-testid="create-order-form"><H n="contract" v={contract} /><H n="key" v={k} />
      <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="px-3 py-2">Dòng hợp đồng</th><th className="px-3 py-2 text-right">Còn có thể phân bổ</th><th className="w-40 px-3 py-2">Phân bổ vào đơn này</th></tr></thead>
        <tbody className="divide-y">{lines.map((l) => <tr key={l.id}><td className="px-3 py-2">{l.label}</td><td className="px-3 py-2 text-right tabular-nums">{l.remaining}</td>
          <td className="px-3 py-1"><Input aria-label={`Số lượng — ${l.label}`} name={`qty_${l.id}`} inputMode="decimal" defaultValue={l.remaining > 0 ? String(l.remaining) : ""} disabled={l.remaining <= 0} /></td></tr>)}</tbody></table></div>
      <div className="grid gap-3 sm:grid-cols-3"><F l="Hạn giao *" id="co-due"><Input id="co-due" name="due" type="date" /></F><div className="sm:col-span-2"><F l="Ghi chú" id="co-note"><Input id="co-note" name="note" /></F></div></div>
      <FormMessage state={state} /><div><SubmitButton pendingText="Đang tạo…">Tạo đơn hàng</SubmitButton></div>
      <p className="text-xs text-muted-foreground">Tổng số lượng phân bổ của các đơn không vượt số lượng cam kết trong hợp đồng; hệ thống kiểm tra ở CSDL.</p>
    </form>
  );
}

export function OrderInfoForm({ id, stamp, init, people, costOk }: { id: string; stamp: string; init: Record<string, string>; people: Opt[]; costOk: boolean }) {
  return (
    <AF action={saveOrderAction} tid="order-info-form" label="Lưu thông tin đơn hàng" cols="sm:grid-cols-4"><H n="id" v={id} /><H n="stamp" v={stamp} />
      <F l="Ưu tiên" id="oi-pri"><Select id="oi-pri" name="priority" defaultValue={init.priority}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</Select></F>
      <F l="Bắt đầu" id="oi-s"><Input id="oi-s" name="start_date" type="date" defaultValue={init.start_date} /></F><F l="Hạn giao" id="oi-d"><Input id="oi-d" name="due_date" type="date" defaultValue={init.due_date} /></F>
      <F l="Phụ trách sản xuất" id="oi-l"><Select id="oi-l" name="lead" defaultValue={init.lead}><option value="">Chưa chọn</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F>
      <div className="sm:col-span-2"><F l="Ghi chú" id="oi-n"><Textarea id="oi-n" name="note" rows={2} defaultValue={init.note} /></F></div><div className="sm:col-span-2"><F l="Ghi chú cho khách" id="oi-cn"><Textarea id="oi-cn" name="customer_note" rows={2} defaultValue={init.customer_note} /></F></div>
      <div className="sm:col-span-2"><F l="Địa chỉ / nơi bàn giao" id="oi-a"><Input id="oi-a" name="shipping_address" defaultValue={init.shipping_address} /></F></div>
      {costOk ? <div className="sm:col-span-2"><F l="Ghi chú nội bộ (không in)" id="oi-in"><Input id="oi-in" name="internal_note" defaultValue={init.internal_note} /></F></div> : null}
    </AF>
  );
}

export function AllocateForm({ id, lines }: { id: string; lines: { id: string; label: string; current: number; remaining: number }[] }) {
  return (
    <AF action={setItemsAction} tid="allocate-form" label="Lưu phân bổ" cols="grid-cols-1"><H n="id" v={id} />
      <div className="overflow-x-auto rounded-lg border"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="px-3 py-2">Dòng hợp đồng</th><th className="px-3 py-2 text-right">Còn có thể thêm</th><th className="w-40 px-3 py-2">Số lượng trong đơn này</th></tr></thead>
        <tbody className="divide-y">{lines.map((l) => <tr key={l.id}><td className="px-3 py-2">{l.label}</td><td className="px-3 py-2 text-right tabular-nums">{l.remaining}</td><td className="px-3 py-1"><Input aria-label={`Số lượng — ${l.label}`} name={`qty_${l.id}`} inputMode="decimal" defaultValue={l.current ? String(l.current) : ""} /></td></tr>)}</tbody></table></div>
    </AF>
  );
}

export function HoldForm({ id, mode }: { id: string; mode: "hold" | "cancel" }) {
  return (
    <AF action={holdOrderAction} tid={mode === "hold" ? "hold-form" : "cancel-form"} label={mode === "hold" ? "Tạm dừng đơn hàng" : "Hủy đơn hàng"} variant={mode === "hold" ? "outline" : "destructive"} cols="sm:grid-cols-3"><H n="id" v={id} /><H n="action" v={mode} />
      <div className="sm:col-span-2"><F l={mode === "hold" ? "Lý do tạm dừng *" : "Lý do hủy *"} id={`hl-${mode}`}><Input id={`hl-${mode}`} name="reason" required /></F></div>
    </AF>
  );
}

export function AssignForm({ item, owner, due, people }: { item: string; owner: string; due: string; people: Opt[] }) {
  return (
    <AF action={assignItemAction} tid="assign-form" label="Phân công" variant="outline" cols="sm:grid-cols-3"><H n="id" v={item} />
      <F l="Người phụ trách" id={`as-${item}`}><Select id={`as-${item}`} name="owner" defaultValue={owner}><option value="">Chưa phân công</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F>
      <F l="Hạn dòng" id={`ad-${item}`}><Input id={`ad-${item}`} name="due" type="date" defaultValue={due} /></F>
    </AF>
  );
}

export function WbsForm({ order, items, people }: { order: string; items: Opt[]; people: Opt[] }) {
  return (
    <AF action={saveWbsAction} tid="wbs-form" label="Thêm đầu việc" cols="sm:grid-cols-4"><H n="id" v={order} />
      <div className="sm:col-span-2"><F l="Tên đầu việc *" id="wb-n"><Input id="wb-n" name="name" required /></F></div>
      <F l="Dòng" id="wb-i"><Select id="wb-i" name="item" defaultValue=""><option value="">Cả đơn hàng</option>{items.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F>
      <F l="Loại" id="wb-k"><Select id="wb-k" name="kind" defaultValue="production">{Object.entries(WBS_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F>
      <F l="Tỷ trọng" id="wb-w"><Input id="wb-w" name="weight" inputMode="decimal" defaultValue="1" /></F><F l="Phụ trách (tạo công việc)" id="wb-o"><Select id="wb-o" name="owner" defaultValue=""><option value="">Chưa chọn</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F>
      <F l="Bắt đầu" id="wb-s"><Input id="wb-s" name="planned_start" type="date" /></F><F l="Kết thúc" id="wb-e"><Input id="wb-e" name="planned_end" type="date" /></F>
    </AF>
  );
}

export function ResourceForm({ order, people }: { order: string; people: Opt[] }) {
  return (
    <AF action={saveResourceAction} tid="resource-form" label="Phân bổ nguồn lực" cols="sm:grid-cols-5"><H n="id" v={order} />
      <F l="Nhân sự *" id="rs-u"><Select id="rs-u" name="user" defaultValue=""><option value="">— Chọn —</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F>
      <F l="Vai trò" id="rs-r"><Input id="rs-r" name="role" placeholder="VD: Dựng phim" /></F><F l="Giờ kế hoạch *" id="rs-h"><Input id="rs-h" name="hours" inputMode="decimal" /></F>
      <F l="Từ ngày *" id="rs-s"><Input id="rs-s" name="start" type="date" /></F><F l="Đến ngày *" id="rs-e"><Input id="rs-e" name="end" type="date" /></F>
    </AF>
  );
}

export function QcAddForm({ item }: { item: string }) {
  return (
    <AF action={qcAddAction} tid="qc-add-form" label="Thêm mục kiểm tra" variant="outline" cols="sm:grid-cols-3"><H n="item" v={item} />
      <div className="sm:col-span-2"><F l="Nội dung mục kiểm tra *" id={`qa-${item}`}><Input id={`qa-${item}`} name="label" required /></F></div>
      <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" name="required" defaultChecked className="size-4 accent-[var(--primary)]" />Bắt buộc</label>
    </AF>
  );
}
export function QcFailForm({ check }: { check: string }) {
  return (
    <AF action={qcFailAction} tid="qc-fail-form" label="Ghi không đạt" variant="outline" cols="sm:grid-cols-3"><H n="check" v={check} />
      <div className="sm:col-span-2"><F l="Lý do không đạt *" id={`qf-${check}`}><Input id={`qf-${check}`} name="note" required /></F></div>
    </AF>
  );
}

export function RevisionForm({ item }: { item: string }) {
  return (
    <AF action={addRevisionAction} tid="revision-form" label="Ghi nhận yêu cầu chỉnh sửa" cols="sm:grid-cols-3"><H n="item" v={item} />
      <F l="Người yêu cầu (phía khách) *" id={`rb-${item}`}><Input id={`rb-${item}`} name="by" required /></F><F l="Ngày yêu cầu" id={`ro-${item}`}><Input id={`ro-${item}`} name="on" type="date" /></F>
      <div className="sm:col-span-3"><F l="Nội dung chỉnh sửa *" id={`rc-${item}`}><Textarea id={`rc-${item}`} name="content" rows={2} required /></F></div>
    </AF>
  );
}
export function ResolveForm({ id }: { id: string }) {
  return (
    <AF action={resolveRevisionAction} tid="resolve-form" label="Cập nhật" variant="outline" cols="sm:grid-cols-4"><H n="id" v={id} />
      <F l="Kết quả" id={`rv-${id}`}><Select id={`rv-${id}`} name="status" defaultValue="done"><option value="in_progress">Đang xử lý</option><option value="done">Đã xử lý</option><option value="rejected">Từ chối (ngoài phạm vi)</option></Select></F>
      <div className="sm:col-span-3"><F l="Kết quả xử lý / lý do (bắt buộc khi đóng)" id={`rr-${id}`}><Input id={`rr-${id}`} name="resolution" /></F></div>
    </AF>
  );
}

export function DeliveryForm({ item, max, files }: { item: string; max: number; files: Opt[] }) {
  return (
    <AF action={deliveryAction} tid="delivery-form" label="Ghi nhận bàn giao" cols="sm:grid-cols-4"><H n="item" v={item} />
      <F l={`Số lượng (tối đa ${max}) *`} id={`dq-${item}`}><Input id={`dq-${item}`} name="quantity" inputMode="decimal" defaultValue={String(max)} required /></F>
      <F l="Hình thức" id={`dm-${item}`}><Select id={`dm-${item}`} name="method" defaultValue="link">{Object.entries(DELIVERY_METHOD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F>
      <F l="Ngày bàn giao" id={`dd-${item}`}><Input id={`dd-${item}`} name="on" type="date" /></F>
      <F l="Tệp đã tải lên" id={`df-${item}`}><Select id={`df-${item}`} name="file" defaultValue=""><option value="">Không</option>{files.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F>
      <div className="sm:col-span-2"><F l="Liên kết bàn giao" id={`du-${item}`}><Input id={`du-${item}`} name="url" placeholder="https://…" /></F></div><div className="sm:col-span-2"><F l="Ghi chú" id={`dn-${item}`}><Input id={`dn-${item}`} name="note" /></F></div>
    </AF>
  );
}
export function RejectDeliveryForm({ id }: { id: string }) {
  return (
    <AF action={rejectDeliveryAction} tid="reject-delivery-form" label="Hủy bàn giao" variant="outline" cols="sm:grid-cols-3"><H n="id" v={id} />
      <div className="sm:col-span-2"><F l="Lý do *" id={`rj-${id}`}><Input id={`rj-${id}`} name="reason" required /></F></div>
    </AF>
  );
}

export function AcceptForm({ item, max, files }: { item: string; max: number; files: Opt[] }) {
  return (
    <AF action={acceptItemAction} tid="accept-form" label="Ghi nhận nghiệm thu" cols="sm:grid-cols-4"><H n="item" v={item} />
      <F l={`Số lượng (tối đa ${max}) *`} id={`aq-${item}`}><Input id={`aq-${item}`} name="quantity" inputMode="decimal" defaultValue={String(max)} required /></F>
      <F l="Người xác nhận phía khách *" id={`ab-${item}`}><Input id={`ab-${item}`} name="by" required /></F><F l="Ngày nghiệm thu" id={`ao-${item}`}><Input id={`ao-${item}`} name="on" type="date" /></F>
      <F l="Biên bản (tệp đã tải)" id={`am-${item}`}><Select id={`am-${item}`} name="minutes" defaultValue=""><option value="">Không</option>{files.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F>
      <div className="sm:col-span-4"><F l="Ghi chú" id={`an-${item}`}><Input id={`an-${item}`} name="note" /></F></div>
    </AF>
  );
}

export function LinkVideoForm({ item, videos }: { item: string; videos: Opt[] }) {
  return (
    <AF action={linkVideoAction} tid="link-video-form" label="Gắn video có sẵn" variant="outline" cols="sm:grid-cols-3"><H n="item" v={item} />
      <div className="sm:col-span-2"><F l="Video" id={`lv-${item}`}><Select id={`lv-${item}`} name="video" defaultValue=""><option value="">— Chọn video —</option>{videos.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></F></div>
    </AF>
  );
}
