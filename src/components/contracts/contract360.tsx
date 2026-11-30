import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can } from "@/lib/auth";
import type { MyContext } from "@/lib/types";
import { loadLookups } from "@/lib/entities";
import { getContractDetail, type ContractDetail } from "@/lib/contracts";
import { ACCEPTANCE_STATE, ACCEPT_SCOPE, AMEND_KIND, AMEND_STATUS, APPROVAL_STATE, CONTRACT_FILE_KIND, DELIVERY_STATE, DETAIL_TABS, LEGAL_STAGE, OBLIGATION_KIND, OBLIGATION_STATUS, PAYMENT_STATE, PAY_STATUS, PAY_TRIGGER, RISK_LEVEL, SIGN_METHOD, SIG_STATUS, TEMPLATE_KIND } from "@/lib/contract-ui";
import { CONTRACT_STATUS, ORDER_STATUS } from "@/lib/status-maps";
import { fmtDate, fmtDateTime, vnd } from "@/lib/sales-ui";
import { Alert, EmptyState } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/page-header";
import { RpcButton } from "@/components/rpc-button";
import { RpcForm } from "@/components/rpc-form";
import { RunButton } from "@/components/opportunities/run-button";
import { FileUploader } from "@/components/contacts/contact-forms";
import { CreateOrderForm } from "@/components/orders/order-forms";
import { AcceptanceForm, AmendmentForm, AmendmentSignForm, ApplyTemplateForm, DecideForm, LegalReviewForm, LifecycleForm, ObligationForm, PaymentForm, SignatureForm } from "@/components/contracts/contract-forms";
import { activateContractAction, amendmentStepAction, lifecycleQuickAction, obligationStatusAction, renewalAction, sendToLegalAction, submitContractAction, verifySignatureAction, withdrawContractAction } from "@/app/(app)/hop-dong/actions";
import { cn } from "@/lib/utils";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset";
const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const td = "px-3 py-2";
const TBL = "overflow-x-auto rounded-xl border bg-card";
const lbtn = "inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted";
type Tone = [string, string];
const B = ({ m, k, tid }: { m: Record<string, Tone>; k: string; tid?: string }) => { const t = m[k]; return <span className={cn(chip, t?.[1])} data-testid={tid}>{t?.[0] ?? k}</span>; };

function Sec({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) {
  return <section className="rounded-xl border bg-card p-4" data-testid={testId}><h3 className="text-sm font-semibold">{title}</h3>{hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}<div className="mt-3">{children}</div></section>;
}
function Kv({ k, children }: { k: string; children: React.ReactNode }) { return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 whitespace-pre-line break-words text-sm">{children || "—"}</dd></div>; }
function Tile({ label, value, testId, tone }: { label: string; value: React.ReactNode; testId?: string; tone?: "red" | "amber" | "green" }) {
  return <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className={cn("mt-0.5 text-lg font-semibold tabular-nums", tone === "red" && "text-red-700", tone === "amber" && "text-amber-700", tone === "green" && "text-emerald-700")} data-testid={testId}>{value}</p></div>;
}
const Checks = ({ title, list, ok, tid }: { title: string; list: string[]; ok: string; tid: string }) => (
  <div data-testid={tid}><p className="text-xs font-medium text-muted-foreground">{title}</p>
    {list.length ? <ul className="mt-1 flex flex-col gap-1">{list.map((x, i) => <li key={i} className="flex gap-2 text-sm text-amber-800"><span aria-hidden>•</span><span>{x}</span></li>)}</ul> : <p className="mt-1 text-sm text-emerald-700">{ok}</p>}</div>
);

export async function Contract360({ id, tab, tabHref, variant, ctx }: { id: string; tab: string; tabHref: (k: string) => string; variant: "panel" | "page"; ctx: MyContext }) {
  const d = await getContractDetail(id);
  if (!d) { if (variant === "page") notFound(); return <div className="p-6"><EmptyState title="Không tìm thấy hợp đồng" description="Hợp đồng không tồn tại hoặc bạn không có quyền xem." /></div>; }
  const r = d.row; const H = variant === "page" ? "h1" : "h2"; const st = r.status;
  const tabs = DETAIL_TABS.filter((t) => (!t.cost || d.cost_ok) && (!t.fin || d.fin_ok));
  const active = tabs.some((t) => t.key === tab) ? tab : "tong-quan";
  const pend = d.approvals.filter((a) => a.status === "pending");
  const draft = st === "draft";
  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5" data-testid="contract360" data-contract-id={id}>
      <header className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <Avatar name={r.account_name} className="size-12 text-base" />
          <div className="min-w-0 flex-1">
            <H className="break-words text-xl font-semibold leading-tight tracking-tight" data-testid="panel-title">{r.code} <span className="text-base font-normal text-muted-foreground">· {r.account_name}</span></H>
            <p className="mt-0.5 text-sm text-muted-foreground"><Link href={`/co-hoi/${r.opportunity_id}`} className="text-primary hover:underline">{r.opp_code} {r.opp_name}</Link>{r.quote_id ? <> · báo giá <Link href={`/bao-gia/${r.quote_id}`} className="text-primary hover:underline">{r.quote_code}</Link></> : null}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <B m={CONTRACT_STATUS} k={st} tid="panel-status" />{draft || st === "pending" ? <B m={LEGAL_STAGE} k={r.legal_stage} tid="panel-legal" /> : null}
              {draft ? <B m={APPROVAL_STATE} k={r.approval_state} /> : null}
              {r.expiring ? <span className={cn(chip, "bg-amber-50 text-amber-800 ring-amber-300")}>Sắp hết hạn</span> : null}{r.expired ? <span className={cn(chip, "bg-red-50 text-red-800 ring-red-300")}>Quá hạn</span> : null}
              {r.risk_level === "medium" || r.risk_level === "high" ? <span className={cn(chip, RISK_LEVEL[r.risk_level]?.[1])}>Rủi ro {RISK_LEVEL[r.risk_level]?.[0]?.toLowerCase()}</span> : null}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-5">
              <div><dt className="text-xs text-muted-foreground">Giá trị hiện hành</dt><dd className="font-semibold tabular-nums" data-testid="panel-value">{vnd(r.current_value)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Giá trị ban đầu</dt><dd className="tabular-nums">{vnd(r.initial_value)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Phụ lục</dt><dd className="tabular-nums">{vnd(r.amendment_value)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Hiệu lực</dt><dd>{fmtDate(r.effective_date)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Hết hạn</dt><dd className={cn(r.expired && "text-red-700")}>{fmtDate(r.expiry_date)}</dd></div>
            </dl>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">{r.owner_name ? <><Avatar name={r.owner_name} className="size-5 text-[9px]" />Phụ trách: <span className="font-medium text-foreground">{r.owner_name}</span></> : "Chưa có người phụ trách"}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2" data-testid="quick-actions">
          {d.can.edit ? <Link href={`/hop-dong/${id}/soan-thao`} className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary-hover" data-testid="act-edit">Soạn thảo hợp đồng</Link> : null}
          {d.can.write && draft && ["draft", "drafting", "negotiating"].includes(r.legal_stage) ? <RunButton run={sendToLegalAction.bind(null, id)} label="Chuyển pháp chế kiểm tra" testId="act-legal" /> : null}
          {d.can.write && draft && ["draft", "drafting", "negotiating"].includes(r.legal_stage) && r.approval_state !== "pending" ? <RunButton run={submitContractAction.bind(null, id)} label="Gửi duyệt" testId="act-submit" /> : null}
          {d.can.write && draft && r.approval_state === "pending" ? <RunButton run={withdrawContractAction.bind(null, id)} label="Rút lại phê duyệt" confirm="Rút lại phê duyệt? Các bước đang chờ sẽ bị hủy." /> : null}
          {d.can.activate && (draft || st === "pending") ? <RunButton run={activateContractAction.bind(null, id)} label="Kích hoạt hợp đồng" variant="default" testId="act-activate" confirm="Kích hoạt hợp đồng? Cơ hội sẽ chuyển sang Thắng." /> : null}
          {d.can.amend ? <Link href={tabHref("phien-ban")} className={lbtn} data-testid="act-amend">Lập phụ lục</Link> : null}
          {d.can.accept && st === "active" ? <Link href={tabHref("nghiem-thu")} className={lbtn}>Nghiệm thu</Link> : null}
          <a href={`/hop-dong/${id}/pdf`} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted" data-testid="act-pdf"><FileText className="size-3.5" aria-hidden />PDF</a>
        </div>
        {d.can.decide ? <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-3"><DecideForm id={id} step={d.can.decide_step} /></div> : null}
        {pend.length && !d.can.decide ? <Alert tone="info">Đang chờ duyệt bước {pend[0]!.level} — {pend[0]!.label}{pend[0]!.reasons.length ? ` (${pend[0]!.reasons.join("; ")})` : ""}.</Alert> : null}
        {draft && d.approvals.some((a) => a.status === "approved" && !a.fingerprint_ok) ? <Alert tone="warning">Nội dung đã thay đổi sau khi duyệt — cần gửi duyệt lại.</Alert> : null}
      </header>
      <nav aria-label="Các mục của hợp đồng" className="-mx-4 overflow-x-auto border-b px-4 sm:-mx-5 sm:px-5" data-testid="panel-tabs">
        <ul className="flex min-w-max gap-1">{tabs.map((t) => (
          <li key={t.key}><Link href={tabHref(t.key)} replace scroll={false} aria-current={t.key === active ? "page" : undefined} data-testid={`tab-${t.key}`}
            className={cn("inline-block whitespace-nowrap border-b-2 px-3 py-2 text-sm", t.key === active ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</Link></li>))}</ul>
      </nav>
      <div data-testid={`tab-content-${active}`}>
        {active === "tong-quan" ? <Overview d={d} /> : null}
        {active === "phap-ly" ? <LegalTab d={d} /> : null}
        {active === "san-pham" ? <ItemsTab d={d} /> : null}
        {active === "dieu-khoan" ? <TermsTab d={d} /> : null}
        {active === "phien-ban" ? <AmendTab d={d} /> : null}
        {active === "phe-duyet" ? <ApprovalTab d={d} /> : null}
        {active === "nghia-vu" ? <ObligationTab d={d} /> : null}
        {active === "don-hang" ? <OrderTab d={d} ctx={ctx} /> : null}
        {active === "nghiem-thu" ? <AcceptTab d={d} /> : null}
        {active === "thanh-toan" ? <PayTab d={d} /> : null}
        {active === "chi-phi" ? <CostTab d={d} /> : null}
        {active === "rui-ro" ? <RiskTab d={d} /> : null}
        {active === "gia-han" ? <RenewTab d={d} /> : null}
        {active === "tai-lieu" ? <FilesTab d={d} ctx={ctx} /> : null}
        {active === "lich-su" ? <HistoryTab d={d} /> : null}
      </div>
    </div>
  );
}

function Overview({ d }: { d: ContractDetail }) {
  const r = d.row; const stages = ["draft", "legal_review", "approval", "pending_signature", "signed", "effective"]; const cur = Math.max(0, stages.indexOf(r.legal_stage === "drafting" || r.legal_stage === "negotiating" ? "draft" : r.legal_stage));
  const names = ["Soạn thảo", "Pháp chế", "Phê duyệt", "Chờ ký", "Đã ký", "Hiệu lực"];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="overview-tiles">
        <Tile label="Giá trị hiện hành" value={vnd(r.current_value)} />
        <Tile label="Đã nghiệm thu" value={vnd(r.accepted_value)} testId="ov-accepted" />
        {d.fin_ok ? <Tile label="Đã thu" value={vnd(r.paid_value)} /> : null}
        {d.fin_ok ? <Tile label="Công nợ phải thu" value={vnd(r.receivable)} tone={r.receivable > 0 ? "amber" : undefined} testId="ov-receivable" /> : null}
        <Tile label="Nghĩa vụ mở" value={`${r.obligations_open}${r.obligations_overdue ? ` (${r.obligations_overdue} quá hạn)` : ""}`} tone={r.obligations_overdue ? "red" : undefined} />
        <Tile label="Phụ lục" value={r.amendments_count} />
        <Tile label="Đơn hàng" value={r.order_count} />
        <Tile label="Điểm rủi ro" value={<span>{r.risk_score} <span className="text-sm font-normal">({RISK_LEVEL[r.risk_level]?.[0]})</span></span>} tone={r.risk_level === "high" ? "red" : r.risk_level === "medium" ? "amber" : undefined} />
      </div>
      <Sec title="Tiến trình pháp lý" testId="legal-progress">
        <ol className="flex flex-wrap gap-2">{names.map((n, i) => <li key={n} className={cn(chip, i < cur ? "bg-emerald-50 text-emerald-800 ring-emerald-300" : i === cur ? "bg-primary-soft text-primary ring-primary/40" : "bg-neutral-100 text-neutral-600 ring-neutral-300")}>{i + 1}. {n}</li>)}</ol>
        <dl className="mt-3 grid gap-3 sm:grid-cols-4"><Kv k="Triển khai"><B m={DELIVERY_STATE} k={r.delivery_state} /></Kv><Kv k="Nghiệm thu"><B m={ACCEPTANCE_STATE} k={r.acceptance_state} /></Kv><Kv k="Thanh toán"><B m={PAYMENT_STATE} k={r.payment_state} /></Kv><Kv k="Chữ ký đã ghi nhận có bằng chứng">{r.signatures_ok}</Kv></dl>
      </Sec>
      <div className="grid gap-4 lg:grid-cols-2">
        <Sec title="Điều kiện để tiếp tục" hint="Hệ thống kiểm tra ở CSDL; không đủ điều kiện thì thao tác bị chặn.">
          <div className="flex flex-col gap-3">
            {r.status === "draft" ? <Checks title="Gửi duyệt" list={d.checks.submit} ok="Đủ điều kiện gửi duyệt." tid="checks-submit" /> : null}
            {r.status === "draft" || r.status === "pending" ? <Checks title="Kích hoạt hiệu lực" list={d.checks.activate} ok="Đủ điều kiện kích hoạt." tid="checks-activate" /> : null}
            {r.status === "active" || r.status === "expired" ? <><Checks title="Hoàn thành" list={d.checks.complete} ok="Đủ điều kiện hoàn thành." tid="checks-complete" /><Checks title="Thanh lý" list={d.checks.liquidate} ok="Đủ điều kiện thanh lý." tid="checks-liquidate" /></> : null}
          </div>
        </Sec>
        <Sec title="Liên kết">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Kv k="Khách hàng"><Link href={`/tai-khoan/${d.account.id}`} className="text-primary hover:underline">{d.account.name}</Link></Kv>
            <Kv k="Cơ hội"><Link href={`/co-hoi/${d.opportunity.id}`} className="text-primary hover:underline">{d.opportunity.code} {d.opportunity.name}</Link></Kv>
            <Kv k="Báo giá nguồn">{d.quote ? <Link href={`/bao-gia/${d.quote.id}`} className="text-primary hover:underline">{d.quote.code} (v{d.quote.version}) · {vnd(d.quote.total)}</Link> : null}</Kv>
            <Kv k="Dự án">{d.projects.map((p) => <Link key={p.id} href={`/du-an/${p.id}`} className="mr-2 text-primary hover:underline">{p.code}</Link>)}</Kv>
          </dl>
        </Sec>
      </div>
    </div>
  );
}

function LegalTab({ d }: { d: ContractDetail }) {
  const c = d.c as Record<string, unknown>; const s = (k: string) => (c[k] === null || c[k] === undefined ? "" : String(c[k]));
  return (
    <div className="flex flex-col gap-4">
      <Sec title="Bên khách hàng" hint="Kế thừa từ khách hàng / báo giá khi lập hợp đồng; sửa trong màn hình soạn thảo trước khi gửi duyệt."><dl className="grid gap-3 sm:grid-cols-3" data-testid="legal-customer">
        <Kv k="Tên pháp lý">{s("customer_legal_name")}</Kv><Kv k="Mã số thuế">{s("customer_tax_code")}</Kv><Kv k="Địa chỉ">{s("customer_address")}</Kv><Kv k="Người đại diện">{s("customer_rep_name")}</Kv><Kv k="Chức vụ">{s("customer_rep_title")}</Kv><Kv k="Được ủy quyền bởi">{s("customer_authorized_by")}</Kv></dl></Sec>
      <Sec title="Bên công ty"><dl className="grid gap-3 sm:grid-cols-3"><Kv k="Chức vụ người đại diện">{s("company_rep_title")}</Kv><Kv k="Ủy quyền bởi">{s("company_authorized_by")}</Kv></dl></Sec>
      <Sec title="Thời hạn & pháp chế"><dl className="grid gap-3 sm:grid-cols-4"><Kv k="Hiệu lực">{fmtDate(d.row.effective_date)}</Kv><Kv k="Hết hạn">{fmtDate(d.row.expiry_date)}</Kv><Kv k="Thời hạn (tháng)">{s("duration_months")}</Kv>
        <Kv k="Pháp chế kiểm tra">{c.legal_reviewed_at ? fmtDateTime(c.legal_reviewed_at) : "Chưa kiểm tra"}</Kv><Kv k="Ý kiến pháp chế">{s("legal_note")}</Kv></dl></Sec>
    </div>
  );
}

function ItemsTab({ d }: { d: ContractDetail }) {
  if (!d.items.length) return <EmptyState title="Hợp đồng chưa có dòng sản phẩm / dịch vụ" />;
  return (
    <div className={TBL}><table className="w-full text-sm" data-testid="items-table"><thead><tr><th className={th}>#</th><th className={th}>Nội dung</th><th className={cn(th, "text-right")}>SL</th><th className={cn(th, "text-right")}>Đã nghiệm thu</th><th className={cn(th, "text-right")}>Đơn giá</th><th className={cn(th, "text-right")}>CK %</th><th className={cn(th, "text-right")}>Thuế %</th><th className={cn(th, "text-right")}>Thành tiền</th>{d.cost_ok ? <th className={cn(th, "text-right")}>Giá vốn</th> : null}</tr></thead>
      <tbody className="divide-y">{d.items.map((i) => <tr key={i.id} data-testid="item-row"><td className={td}>{i.position}</td><td className={cn(td, "min-w-48")}>{i.description}{i.scope_note ? <span className="block text-xs text-muted-foreground">{i.scope_note}</span> : null}</td>
        <td className={cn(td, "text-right tabular-nums")}>{i.quantity}{i.unit ? ` ${i.unit}` : ""}</td><td className={cn(td, "text-right tabular-nums")}>{i.accepted_quantity}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(i.unit_price)}</td>
        <td className={cn(td, "text-right tabular-nums")}>{i.discount_percent}</td><td className={cn(td, "text-right tabular-nums")}>{i.tax_percent}</td><td className={cn(td, "text-right font-medium tabular-nums")}>{vnd(i.amount)}</td>{d.cost_ok ? <td className={cn(td, "text-right tabular-nums")}>{i.unit_cost === null ? "—" : vnd(i.unit_cost)}</td> : null}</tr>)}</tbody>
      <tfoot><tr className="border-t"><td colSpan={7} className={cn(td, "text-right font-medium")}>Giá trị ban đầu (đã gồm thuế)</td><td className={cn(td, "text-right font-semibold tabular-nums")}>{vnd(d.row.initial_value)}</td>{d.cost_ok ? <td /> : null}</tr></tfoot></table></div>
  );
}

async function TermsTab({ d }: { d: ContractDetail }) {
  const c = d.c as Record<string, unknown>; const s = (k: string) => (c[k] === null || c[k] === undefined ? "" : String(c[k]));
  const supabase = await createSupabaseServerClient();
  const { data: tpl } = d.can.edit ? await supabase.from("contract_templates").select("id, kind, name, version").eq("status", "approved").order("name") : { data: [] };
  return (
    <div className="flex flex-col gap-4">
      <Sec title="Phạm vi & nghiệm thu"><dl className="grid gap-3 sm:grid-cols-2"><Kv k="Phạm vi công việc">{s("scope_of_work")}</Kv><Kv k="Tiêu chí nghiệm thu">{s("acceptance_criteria")}</Kv><Kv k="Thời gian thực hiện (ngày)">{s("delivery_days")}</Kv><Kv k="Số lần chỉnh sửa cam kết">{s("revision_limit")}</Kv><Kv k="Bảo hành (tháng)">{s("warranty_months")}</Kv></dl></Sec>
      <Sec title="Thanh toán"><dl className="grid gap-3 sm:grid-cols-2"><Kv k="Điều khoản thanh toán">{s("payment_terms")}</Kv><Kv k="Đặt cọc">{c.deposit_required ? `Bắt buộc${c.deposit_percent ? ` — ${c.deposit_percent}%` : ""}` : "Không bắt buộc"}</Kv></dl></Sec>
      <Sec title="Điều khoản pháp lý"><dl className="grid gap-3 sm:grid-cols-2"><Kv k="Sở hữu trí tuệ / bản quyền">{s("ip_terms")}</Kv><Kv k="Chấm dứt hợp đồng">{s("termination_terms")}</Kv><Kv k="Bảo mật">{s("confidentiality_terms")}</Kv><Kv k="Ghi chú">{s("note")}</Kv></dl></Sec>
      {d.can.edit ? <Sec title="Áp dụng mẫu hợp đồng" hint="Chỉ mẫu đã được pháp chế phê duyệt mới áp dụng được; không tự điền điều khoản pháp lý chưa được xác nhận."><ApplyTemplateForm id={d.row.id} templates={((tpl ?? []) as { id: string; kind: string; name: string; version: number }[]).map((t): [string, string] => [t.id, `${t.name} (${TEMPLATE_KIND[t.kind] ?? t.kind}, v${t.version})`])} /></Sec> : null}
    </div>
  );
}

async function AmendTab({ d }: { d: ContractDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data: fs } = await supabase.from("crm_files").select("id, name").eq("entity_type", "contract").eq("entity_id", d.row.id).is("deleted_at", null).in("kind", ["amendment", "signed_copy", "scan"]).order("created_at", { ascending: false });
  const files = ((fs ?? []) as { id: string; name: string }[]).map((f): [string, string] => [f.id, f.name]);
  return (
    <div className="flex flex-col gap-4">
      <Sec title="Giá trị hợp đồng" hint="Giá trị hiện hành = giá trị ban đầu + phụ lục có hiệu lực (mỗi phụ lục tính một lần). Phụ lục chưa ký / chưa hiệu lực không được tính.">
        <dl className="grid gap-3 sm:grid-cols-3" data-testid="value-chain"><Kv k="Giá trị ban đầu">{vnd(d.row.initial_value)}</Kv><Kv k="Phụ lục có hiệu lực">{vnd(d.row.amendment_value)}</Kv><Kv k="Giá trị hiện hành"><strong>{vnd(d.row.current_value)}</strong></Kv></dl>
      </Sec>
      {d.amendments.length === 0 ? <EmptyState title="Chưa có phụ lục" /> : (
        <div className="flex flex-col gap-3" data-testid="amendment-list">{d.amendments.map((a) => (
          <article key={a.id} className="rounded-xl border bg-card p-3 text-sm" data-testid="amendment-item" data-status={a.status}>
            <p className="font-medium">Phụ lục {a.no}: {a.title} <B m={AMEND_STATUS} k={a.status} /> <span className="text-xs font-normal text-muted-foreground">· {AMEND_KIND[a.kind] ?? a.kind}</span></p>
            <p className="mt-1 text-xs text-muted-foreground">Điều chỉnh giá trị: <strong className="text-foreground">{vnd(a.delta_value)}</strong>{a.new_expiry ? ` · Hết hạn mới ${fmtDate(a.new_expiry)}` : ""}{a.signed_on ? ` · Ký ngày ${fmtDate(a.signed_on)} bởi ${a.signed_by_name ?? ""}` : ""}{a.effective_date ? ` · Hiệu lực ${fmtDate(a.effective_date)}` : ""}</p>
            {a.description ? <p className="mt-1">{a.description}</p> : null}
            {d.can.amend || d.can.amend_effective || a.status === "pending_approval" ? <div className="mt-2 flex flex-wrap items-start gap-2">
              {a.status === "draft" && d.can.amend ? <><RunButton run={amendmentStepAction.bind(null, a.id, "submit")} label="Gửi duyệt" testId="am-submit" /><RunButton run={amendmentStepAction.bind(null, a.id, "cancel")} label="Hủy phụ lục" confirm="Hủy phụ lục nháp này?" /></> : null}
              {a.status === "pending_approval" ? <RunButton run={amendmentStepAction.bind(null, a.id, "approve")} label="Duyệt phụ lục" testId="am-approve" /> : null}
              {a.status === "signed" && d.can.amend_effective ? <RunButton run={amendmentStepAction.bind(null, a.id, "effective")} label="Đưa vào hiệu lực" variant="default" testId="am-effective" confirm="Đưa phụ lục vào hiệu lực? Giá trị / số lượng hợp đồng sẽ được cập nhật (một lần)." /> : null}
            </div> : null}
            {a.status === "approved" && d.can.sign_amend ? <div className="mt-3 rounded-lg border bg-muted/30 p-3"><AmendmentSignForm id={a.id} files={files} /></div> : null}
          </article>))}</div>)}
      {d.can.amend ? <Sec title="Lập phụ lục mới" hint="Chỉ hợp đồng đang hiệu lực / tạm dừng. Không được đưa giá trị hợp đồng xuống thấp hơn giá trị đã nghiệm thu."><AmendmentForm id={d.row.id} items={d.items.map((i): [string, string] => [i.id, `${i.position}. ${i.description} (SL ${i.quantity})`])} /></Sec> : null}
    </div>
  );
}

async function ApprovalTab({ d }: { d: ContractDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data: fs } = d.can.sign ? await supabase.from("crm_files").select("id, name, kind").eq("entity_type", "contract").eq("entity_id", d.row.id).is("deleted_at", null).in("kind", ["signed_copy", "scan"]).order("created_at", { ascending: false }) : { data: [] };
  const files = ((fs ?? []) as { id: string; name: string }[]).map((f): [string, string] => [f.id, f.name]);
  const sigs = d.signatures.filter((s) => !s.amendment_id);
  const r = d.row;
  return (
    <div className="flex flex-col gap-4">
      {d.can.legal && r.status === "draft" && r.legal_stage === "legal_review" ? <Sec title="Pháp chế kiểm tra hợp đồng"><LegalReviewForm id={r.id} /></Sec> : null}
      <Sec title="Chuỗi phê duyệt" hint="Duyệt tuần tự theo cấu hình; người gửi không tự duyệt; nội dung đổi sau khi duyệt thì phải duyệt lại.">
        {d.required_steps.length && r.approval_state === "none" ? <p className="mb-2 text-xs text-muted-foreground">Các bước sẽ áp dụng khi gửi duyệt: {d.required_steps.map((s) => s.label).join(" → ")}.</p> : null}
        {d.approvals.length === 0 ? <p className="text-sm text-muted-foreground">Chưa gửi duyệt.</p> : (
          <div className={TBL}><table className="w-full text-sm" data-testid="approval-table"><thead><tr><th className={th}>Bước</th><th className={th}>Trạng thái</th><th className={th}>Lý do áp dụng</th><th className={th}>Người quyết định</th><th className={th}>Ý kiến</th></tr></thead>
            <tbody className="divide-y">{d.approvals.map((a) => <tr key={a.id} data-testid="approval-row"><td className={td}>{a.level}. {a.label}</td><td className={td}><span className={cn(chip, a.status === "approved" ? "bg-emerald-50 text-emerald-800 ring-emerald-300" : a.status === "rejected" ? "bg-red-50 text-red-800 ring-red-300" : a.status === "pending" ? "bg-amber-50 text-amber-800 ring-amber-300" : "bg-neutral-100 text-neutral-700 ring-neutral-300")}>{({ approved: "Đã duyệt", rejected: "Từ chối", pending: "Chờ duyệt", cancelled: "Đã hủy" } as Record<string, string>)[a.status] ?? a.status}</span></td>
              <td className={cn(td, "text-xs")}>{a.reasons.join("; ")}</td><td className={td}>{a.decided_by ?? "—"}{a.decided_at ? <span className="block text-xs text-muted-foreground">{fmtDateTime(a.decided_at)}</span> : null}</td><td className={cn(td, "text-xs")}>{a.comment ?? ""}</td></tr>)}</tbody></table></div>)}
      </Sec>
      <Sec title="Chữ ký & bằng chứng" hint="Chữ ký chỉ được ghi nhận kèm tài liệu đã ký; pháp chế xác minh bằng chứng và mã băm tệp. Hợp đồng chỉ kích hoạt khi cả hai bên có chữ ký đã xác minh.">
        {sigs.length === 0 ? <p className="text-sm text-muted-foreground">Chưa ghi nhận chữ ký.</p> : (
          <div className={TBL}><table className="w-full text-sm" data-testid="signature-table"><thead><tr><th className={th}>Bên</th><th className={th}>Người ký</th><th className={th}>Ngày ký</th><th className={th}>Hình thức</th><th className={th}>Trạng thái</th><th className={th}>Bằng chứng</th><th className={th}> </th></tr></thead>
            <tbody className="divide-y">{sigs.map((s) => <tr key={s.id} data-testid="signature-row"><td className={td}>{s.party === "customer" ? "Khách hàng" : "Công ty"}</td><td className={td}>{s.signer_name}{s.signer_title ? <span className="block text-xs text-muted-foreground">{s.signer_title}</span> : null}</td><td className={td}>{fmtDate(s.signed_on)}</td>
              <td className={td}>{SIGN_METHOD[s.method] ?? s.method}{s.provider_ref ? <span className="block text-xs text-muted-foreground">Mã: {s.provider_ref}</span> : null}</td><td className={td}><B m={SIG_STATUS} k={s.status} />{s.verified_by ? <span className="block text-xs text-muted-foreground">{s.verified_by} · {fmtDateTime(s.verified_at)}</span> : null}</td>
              <td className={td}>{s.evidence_file_id ? <a href={`/hop-dong/tep/${s.evidence_file_id}`} className="text-primary hover:underline">Tải bản đã ký</a> : "—"}{s.file_hash ? <span className="block max-w-40 truncate font-mono text-[10px] text-muted-foreground" title={s.file_hash}>md5 {s.file_hash}</span> : null}</td>
              <td className={td}>{s.status === "recorded" && d.can.legal ? <span className="inline-flex gap-1"><RunButton run={verifySignatureAction.bind(null, s.id, true)} label="Xác minh" testId="sig-verify" /><RunButton run={verifySignatureAction.bind(null, s.id, false)} label="Từ chối" confirm="Đánh dấu chữ ký này không hợp lệ?" /></span> : null}</td></tr>)}</tbody></table></div>)}
        {d.can.sign && ["draft", "pending"].includes(r.status) && r.legal_stage === "pending_signature" || (d.can.sign && r.status === "pending") ? <div className="mt-4 rounded-lg border bg-muted/30 p-3"><SignatureForm id={r.id} files={files} /></div> : null}
        {d.can.sign && r.status === "draft" && r.legal_stage !== "pending_signature" ? <p className="mt-3 text-xs text-muted-foreground">Chỉ ghi nhận chữ ký sau khi hợp đồng được duyệt đủ các bước.</p> : null}
      </Sec>
      {d.can.activate && ["draft", "pending"].includes(r.status) ? <Sec title="Kích hoạt hợp đồng" hint="Idempotent: kích hoạt lại không tạo thêm dự án / đơn hàng; chỉ chuyển cơ hội sang Thắng một lần."><Checks title="Điều kiện kích hoạt" list={d.checks.activate} ok="Đủ điều kiện kích hoạt." tid="activate-checks" /></Sec> : null}
    </div>
  );
}

async function ObligationTab({ d }: { d: ContractDetail }) {
  const L = d.can.obligations ? await loadLookups(["people"]) : { people: [] };
  return (
    <div className="flex flex-col gap-4">
      {d.obligations.length === 0 ? <EmptyState title="Chưa có nghĩa vụ" description="Nghĩa vụ của hai bên được theo dõi cùng công việc: hoàn thành công việc thì nghĩa vụ hoàn thành." /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="obligation-table"><thead><tr><th className={th}>Nghĩa vụ</th><th className={th}>Loại</th><th className={th}>Bên</th><th className={th}>Phụ trách</th><th className={th}>Hạn</th><th className={th}>Trạng thái</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{d.obligations.map((o) => <tr key={o.id} data-testid="obligation-row" data-overdue={o.overdue ? "1" : "0"}><td className={cn(td, "min-w-48")}>{o.title}{o.source_clause ? <span className="block text-xs text-muted-foreground">{o.source_clause}</span> : null}</td><td className={td}>{OBLIGATION_KIND[o.kind] ?? o.kind}</td><td className={td}>{o.party === "customer" ? "Khách hàng" : "Công ty"}</td><td className={td}>{o.owner_name ?? "—"}</td>
            <td className={cn(td, o.overdue && "font-medium text-red-700")}>{fmtDate(o.due_date)}{o.overdue ? " (quá hạn)" : ""}</td><td className={td}><B m={OBLIGATION_STATUS} k={o.status} /></td>
            <td className={td}><span className="inline-flex flex-wrap items-center gap-1.5">{o.task_id ? <Link href={`/cong-viec?chon=${o.task_id}`} className="text-xs text-primary hover:underline">Công việc</Link> : null}
              {d.can.obligations && o.status !== "done" && o.status !== "waived" ? <RunButton run={obligationStatusAction.bind(null, o.id, "in_progress")} label="Đang làm" /> : null}</span></td></tr>)}</tbody></table></div>)}
      {d.can.obligations ? <Sec title="Thêm nghĩa vụ" hint="Tạo công việc liên kết cho người phụ trách (không gửi email ra ngoài)."><ObligationForm id={d.row.id} people={L.people ?? []} /></Sec> : null}
    </div>
  );
}

async function OrderTab({ d, ctx }: { d: ContractDetail; ctx: MyContext }) {
  const L = d.row.status === "active" && d.projects.length === 0 && can(ctx, "projects.create") ? await loadLookups(["people"]) : null;
  return (
    <div className="flex flex-col gap-4">
      <Sec title={`Đơn hàng (${d.orders.length})`} hint="Tổng giá trị đơn hàng không vượt giá trị hợp đồng hiện hành.">
        {d.orders.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có đơn hàng.</p> : <ul className="flex flex-col gap-1.5" data-testid="order-list">{d.orders.map((o) => <li key={o.id} className="flex items-center gap-2 text-sm"><Link href={`/don-hang/${o.id}`} className="font-medium text-primary hover:underline">{o.code}</Link><B m={ORDER_STATUS} k={o.status} /><span className="tabular-nums">{vnd(o.total)}</span></li>)}</ul>}
        {d.row.status === "active" && d.can.manage && d.items.some((i) => i.quantity - i.allocated_quantity > 0) ? <div className="mt-4 rounded-lg border bg-muted/30 p-3" data-testid="order-create-box"><h4 className="mb-2 text-sm font-medium">Tạo đơn hàng từ hợp đồng</h4><CreateOrderForm contract={d.row.id} lines={d.items.map((i) => ({ id: i.id, label: `${i.position}. ${i.description}`, remaining: Math.max(0, i.quantity - i.allocated_quantity) }))} /></div> : null}
        {d.row.status === "active" && d.can.manage && d.items.every((i) => i.quantity - i.allocated_quantity <= 0) ? <p className="mt-3 text-xs text-muted-foreground">Đã phân bổ hết số lượng hợp đồng vào các đơn hàng.</p> : null}
      </Sec>
      <Sec title={`Dự án (${d.projects.length})`}>{L ? <div className="mb-3 max-w-md" data-testid="project-create"><RpcForm rpc="create_project_from_contract" fixed={{ p_contract: d.row.id }} submitLabel="Tạo dự án" redirectTo="/du-an/{}" revalidate={["/hop-dong", "/du-an"]} columns={1} fields={[{ name: "p_manager_id", label: "Quản lý dự án", type: "select", as: "uuid", options: L.people ?? [], defaultValue: ctx.user_id }]} /></div> : null}{d.projects.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có dự án thực hiện.</p> : <ul className="flex flex-col gap-1.5" data-testid="project-list">{d.projects.map((p) => <li key={p.id} className="text-sm"><Link href={`/du-an/${p.id}`} className="font-medium text-primary hover:underline">{p.code} — {p.name}</Link> <span className="text-xs text-muted-foreground">· {p.stage} · {p.progress ?? 0}%</span></li>)}</ul>}</Sec>
      {d.milestones.length ? <Sec title="Milestone"><div className={TBL}><table className="w-full text-sm" data-testid="milestone-table"><thead><tr><th className={th}>Mốc</th><th className={cn(th, "text-right")}>Số tiền</th><th className={th}>Hạn</th><th className={th}>Nghiệm thu</th><th className={th}>Thanh toán</th></tr></thead><tbody className="divide-y">{d.milestones.map((m) => <tr key={m.id}><td className={td}>{m.name}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(m.amount)}</td><td className={td}>{fmtDate(m.due_date)}</td><td className={td}>{m.acceptance}</td><td className={td}>{m.payment}</td></tr>)}</tbody></table></div></Sec> : null}
    </div>
  );
}

async function AcceptTab({ d }: { d: ContractDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data: fs } = d.can.accept ? await supabase.from("crm_files").select("id, name").eq("entity_type", "contract").eq("entity_id", d.row.id).is("deleted_at", null).in("kind", ["acceptance_minutes", "handover", "evidence"]).order("created_at", { ascending: false }) : { data: [] };
  const files = ((fs ?? []) as { id: string; name: string }[]).map((f): [string, string] => [f.id, f.name]);
  const left = Math.max(0, d.row.current_value - d.row.accepted_value);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="accept-summary"><Tile label="Giá trị hiện hành" value={vnd(d.row.current_value)} /><Tile label="Đã nghiệm thu" value={vnd(d.row.accepted_value)} testId="acc-total" /><Tile label="Còn có thể nghiệm thu" value={vnd(left)} /></div>
      {d.acceptances.length === 0 ? <EmptyState title="Chưa có nghiệm thu" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="acceptance-table"><thead><tr><th className={th}>Ngày</th><th className={th}>Phạm vi</th><th className={th}>Đối tượng</th><th className={cn(th, "text-right")}>SL</th><th className={cn(th, "text-right")}>Giá trị</th><th className={th}>Kết quả</th><th className={th}>Xác nhận</th></tr></thead>
          <tbody className="divide-y">{d.acceptances.map((a) => <tr key={a.id} data-testid="acceptance-row"><td className={td}>{fmtDate(a.accepted_on)}</td><td className={td}>{ACCEPT_SCOPE[a.scope] ?? a.scope}</td><td className={td}>{a.subject}{a.note ? <span className="block text-xs text-muted-foreground">{a.note}</span> : null}</td><td className={cn(td, "text-right tabular-nums")}>{a.quantity || "—"}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(a.value)}</td>
            <td className={td}>{({ accepted: "Chấp nhận", rejected: "Từ chối", revision: "Cần chỉnh sửa" } as Record<string, string>)[a.status]}</td><td className={td}>{a.confirmed_by_name}{a.minutes_file_id ? <a href={`/hop-dong/tep/${a.minutes_file_id}`} className="ml-1 text-xs text-primary hover:underline">Biên bản</a> : null}</td></tr>)}</tbody></table></div>)}
      {d.can.accept ? <Sec title="Ghi nhận nghiệm thu" hint="Mỗi lần nghiệm thu được ghi một dòng duy nhất (nguồn sự thật chung của hợp đồng và đơn hàng); không vượt số lượng / giá trị cam kết."><AcceptanceForm id={d.row.id} items={d.items.map((i): [string, string] => [i.id, `${i.position}. ${i.description} (còn ${Math.max(0, i.quantity - i.accepted_quantity)}/${i.quantity})`])} files={files} /></Sec> : null}
    </div>
  );
}

async function PayTab({ d }: { d: ContractDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data: rec } = await supabase.rpc("contract_reconcile", { p_id: d.row.id });
  const rc = rec as { ok: boolean; issues: { key: string; text: string }[]; note: string } | null;
  return (
    <div className="flex flex-col gap-4">
      {d.finance ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="finance-tiles"><Tile label="Tổng mốc dự án" value={vnd(d.finance.milestone_total)} /><Tile label="Đã nghiệm thu (mốc)" value={vnd(d.finance.milestone_accepted)} /><Tile label="Đã xuất hóa đơn" value={vnd(d.finance.invoiced)} /><Tile label="Đã thu" value={vnd(d.finance.paid)} /><Tile label="Công nợ phải thu" value={vnd(d.finance.receivable)} tone={d.finance.receivable > 0 ? "amber" : undefined} testId="fin-receivable" /><Tile label="Doanh thu đã xác nhận" value={vnd(d.finance.revenue_confirmed)} /></div> : null}
      <Sec title="Lịch thanh toán" hint="Theo dõi trạng thái hóa đơn / thu tiền. Không tạo bút toán kế toán — doanh thu kế toán lấy từ phiếu thu của Finance.">
        {d.payment_lines.length === 0 ? <p className="text-sm text-muted-foreground">Hợp đồng chưa có lịch thanh toán.</p> : (
          <div className="flex flex-col gap-3" data-testid="pay-lines">{d.payment_lines.map((l) => (
            <div key={l.id} className="rounded-xl border p-3" data-testid="pay-line"><p className="text-sm font-medium">{l.position}. {l.label} <B m={PAY_STATUS} k={l.status} /> {l.overdue ? <span className={cn(chip, "bg-red-50 text-red-800 ring-red-300")}>Quá hạn</span> : null}</p>
              <p className="text-xs text-muted-foreground">{vnd(l.amount)}{l.percent ? ` (${l.percent}%)` : ""} · {PAY_TRIGGER[l.trigger] ?? l.trigger}{l.due_date ? ` · hạn ${fmtDate(l.due_date)}` : ""}{l.invoice_no ? ` · HĐ ${l.invoice_no}` : ""}{l.paid_on ? ` · thu ${fmtDate(l.paid_on)} (${vnd(l.paid_amount)})` : ""}</p>
              {d.fin_ok && l.status !== "paid" && l.status !== "cancelled" ? <details className="mt-2"><summary className="cursor-pointer text-xs text-primary">Cập nhật đợt này</summary><div className="mt-2"><PaymentForm line={l.id} label={l.label} status={l.status} /></div></details> : null}</div>))}</div>)}
      </Sec>
      {rc ? <Sec title="Đối soát với Finance" testId="reconcile">{rc.ok ? <p className="text-sm text-emerald-700" data-testid="reconcile-ok">Giá trị hợp đồng, lịch thanh toán và mốc dự án khớp nhau.</p> : <ul className="flex flex-col gap-1" data-testid="reconcile-issues">{rc.issues.map((i) => <li key={i.key} className="text-sm text-amber-800">• {i.text}</li>)}</ul>}<p className="mt-2 text-xs text-muted-foreground">{rc.note}</p></Sec> : null}
    </div>
  );
}

function CostTab({ d }: { d: ContractDetail }) {
  const f = d.finance; const r = d.row;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="cost-tiles"><Tile label="Giá trị hiện hành" value={vnd(r.current_value)} /><Tile label="Ngân sách chi phí" value={r.budget_cost === null ? "Chưa có" : vnd(r.budget_cost)} /><Tile label="Chi phí thực tế" value={r.cost === null ? "Chưa có" : vnd(r.cost)} /><Tile label="Lợi nhuận dự kiến" value={r.planned_profit === null ? "Chưa có dữ liệu" : vnd(r.planned_profit)} testId="cost-planned" />
        <Tile label="Lợi nhuận thực tế" value={r.actual_profit === null ? "Chưa có dữ liệu" : vnd(r.actual_profit)} testId="cost-actual" /></div>
      <p className="text-xs text-muted-foreground">Lợi nhuận dự kiến = giá trị hiện hành − ngân sách chi phí dự án; lợi nhuận thực tế = doanh thu đã xác nhận − chi phí đã duyệt{f ? "" : " (cần quyền xem tài chính)"}. Không có dự án / ngân sách thì hiển thị “Chưa có dữ liệu”, không tự suy đoán.</p>
    </div>
  );
}

function RiskTab({ d }: { d: ContractDetail }) {
  const k = d.risk;
  return (
    <div className="flex flex-col gap-4">
      <Tile label="Điểm rủi ro" value={<span>{k.score}/100 <B m={RISK_LEVEL} k={k.level} /></span>} testId="risk-score" />
      {k.signals.length === 0 ? <EmptyState title="Không có tín hiệu rủi ro" description="Điểm được tính từ các tín hiệu có nguồn dữ liệu rõ ràng bên dưới; không có tín hiệu thì điểm bằng 0." /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="risk-table"><thead><tr><th className={th}>Tín hiệu</th><th className={cn(th, "text-right")}>Điểm</th><th className={th}>Nguồn dữ liệu</th></tr></thead><tbody className="divide-y">{k.signals.map((s) => <tr key={s.key}><td className={td}>{s.label}</td><td className={cn(td, "text-right tabular-nums")}>+{s.points}</td><td className={cn(td, "text-xs text-muted-foreground")}>{s.source}</td></tr>)}</tbody></table></div>)}
    </div>
  );
}

function RenewTab({ d }: { d: ContractDetail }) {
  const r = d.row; const st = r.status;
  const acts = st === "active" ? ["suspend", "dispute", "terminate", "complete"] : st === "suspended" ? ["resume", "terminate"] : st === "disputed" ? ["resume", "terminate"] : st === "expired" ? ["complete", "liquidate"] : st === "completed" ? ["liquidate"] : st === "draft" ? ["cancel"] : [];
  const can2 = d.can.terminate || d.can.manage;
  return (
    <div className="flex flex-col gap-4">
      <Sec title="Gia hạn" hint="Gia hạn là cơ hội / phụ lục hoặc hợp đồng mới; không tự động gia hạn, không gửi email.">
        <div className="flex flex-wrap items-start gap-2" data-testid="renewal-actions">
          {["active", "expired", "completed"].includes(st) && d.can.manage ? <RunButton run={renewalAction.bind(null, r.id, "opportunity", 12)} label="Tạo cơ hội gia hạn" testId="act-renew-opp" /> : null}
          {["active", "suspended"].includes(st) && d.can.amend ? <RunButton run={renewalAction.bind(null, r.id, "amendment", 12)} label="Lập phụ lục gia hạn 12 tháng" testId="act-renew-amend" /> : null}
          {["expired", "completed"].includes(st) && d.can.manage ? <RunButton run={renewalAction.bind(null, r.id, "contract", 12)} label="Tạo hợp đồng gia hạn" testId="act-renew-contract" confirm="Tạo hợp đồng gia hạn (nháp) từ hợp đồng này?" /> : null}
        </div>
        {d.renewals.length ? <p className="mt-3 text-sm">Hợp đồng gia hạn: {d.renewals.map((x) => <Link key={x.id} href={`/hop-dong/${x.id}`} className="mr-2 text-primary hover:underline">{x.code}</Link>)}</p> : null}
        {d.c.renewal_of ? <p className="mt-2 text-sm">Gia hạn từ hợp đồng <Link href={`/hop-dong/${String(d.c.renewal_of)}`} className="text-primary hover:underline">đã có</Link>.</p> : null}
      </Sec>
      {acts.length && can2 ? <Sec title="Vòng đời hợp đồng" hint="Tạm dừng, tranh chấp, chấm dứt cần ghi lý do; hoàn thành cần nghiệm thu đủ và hết nghĩa vụ; thanh lý cần công nợ bằng 0."><LifecycleForm id={r.id} actions={acts} /></Sec> : null}
      {st === "expired" || st === "completed" ? <div className="flex gap-2"><RunButton run={lifecycleQuickAction.bind(null, r.id, st === "expired" ? "complete" : "liquidate")} label={st === "expired" ? "Hoàn thành (nếu đã nghiệm thu đủ)" : "Thanh lý"} /></div> : null}
    </div>
  );
}

async function FilesTab({ d, ctx }: { d: ContractDetail; ctx: MyContext }) {
  if (!can(ctx, "crm.files")) return <Alert tone="info" data-testid="files-denied">Bạn không có quyền xem hoặc tải tài liệu của hợp đồng.</Alert>;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("crm_files").select("id, kind, name, mime, size_bytes, version, created_at").eq("entity_type", "contract").eq("entity_id", d.row.id).is("deleted_at", null).order("created_at", { ascending: false });
  const rows = (data ?? []) as { id: string; kind: string; name: string; mime: string; size_bytes: number; version: number; created_at: string }[];
  const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <div className="flex flex-col gap-4">
      {d.can.files && !["cancelled", "terminated", "liquidated"].includes(d.row.status) ? <Sec title="Tải tài liệu lên" hint="Bản đã ký, scan, phụ lục, biên bản. Tệp đã dùng làm bằng chứng chữ ký / nghiệm thu không xóa được."><FileUploader entity={d.row.id} type="contract" kind="signed_copy" labels={CONTRACT_FILE_KIND} endpoint="/hop-dong/tep/tai-len" /></Sec> : null}
      {rows.length === 0 ? <EmptyState title="Chưa có tài liệu" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="file-table"><thead><tr><th className={th}>Tên tệp</th><th className={th}>Phân loại</th><th className={th}>Phiên bản</th><th className={cn(th, "text-right")}>Dung lượng</th><th className={th}>Ngày</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{rows.map((f) => <tr key={f.id} data-testid="file-row"><td className={cn(td, "max-w-64 truncate font-medium")}>{f.name}</td><td className={td}>{CONTRACT_FILE_KIND[f.kind] ?? f.kind}</td><td className={td}>v{f.version}</td><td className={cn(td, "text-right tabular-nums")}>{size(f.size_bytes)}</td><td className={td}>{fmtDate(f.created_at)}</td>
            <td className={td}><span className="inline-flex items-center gap-2">{/^(application\/pdf|image\/)/.test(f.mime) ? <a href={`/hop-dong/tep/${f.id}?xem=1`} target="_blank" rel="noreferrer" className="text-primary hover:underline">Xem</a> : null}<a href={`/hop-dong/tep/${f.id}`} className="text-primary hover:underline" data-testid="file-download">Tải xuống</a>
              {d.can.files && d.row.status === "draft" ? <RpcButton rpc="delete_crm_file" args={{ p_id: f.id }} label="Xóa" confirm="Xóa tệp này?" revalidate={["/hop-dong"]} /> : null}</span></td></tr>)}</tbody></table></div>)}
    </div>
  );
}

async function HistoryTab({ d }: { d: ContractDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("contract_history", { p_id: d.row.id, p_limit: 150 });
  const items = (data ?? []) as { at: string; action: string; by: string | null; details: Record<string, unknown> }[];
  const T: Record<string, string> = { "contract.create": "Lập hợp đồng", "contract.update": "Chỉnh sửa nội dung", "contract.legal_request": "Chuyển pháp chế", "contract.legal_review": "Pháp chế kiểm tra", "contract.submit": "Gửi duyệt", "contract.approval": "Quyết định phê duyệt", "contract.approval_cancel": "Rút lại phê duyệt",
    "contract.signature": "Ghi nhận chữ ký", "contract.signature_verify": "Xác minh chữ ký", "contract.activate": "Kích hoạt hợp đồng", "contract.status": "Đổi trạng thái", "contract.amendment_save": "Lập phụ lục", "contract.amendment": "Xử lý phụ lục", "contract.obligation": "Nghĩa vụ", "contract.acceptance": "Nghiệm thu", "contract.payment": "Cập nhật thanh toán",
    "contract.lifecycle": "Vòng đời", "contract.renewal": "Gia hạn", "contract.expire": "Hết hạn tự động", "contract.export": "Xuất dữ liệu", "contract.file_add": "Tải tệp lên", "contract.file_delete": "Xóa tệp", "contract.file_download": "Tải tệp xuống" };
  if (!items.length) return <EmptyState title="Chưa có lịch sử" />;
  return <ol className="flex flex-col gap-3" data-testid="history-list">{items.map((i, n) => <li key={n} className="rounded-xl border bg-card p-3 text-sm" data-action={i.action}><p className="font-medium">{T[i.action] ?? i.action}<span className="ml-2 text-xs font-normal text-muted-foreground">{fmtDateTime(i.at)} · {i.by ?? "Hệ thống"}</span></p>
    {i.details?.comment ? <p className="mt-1 text-xs">{String(i.details.comment)}</p> : null}{i.details?.reason ? <p className="mt-1 text-xs">Lý do: {String(i.details.reason)}</p> : null}</li>)}</ol>;
}
