import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, FileText } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can } from "@/lib/auth";
import type { MyContext } from "@/lib/types";
import { getQuoteDetail, type QuoteDetail } from "@/lib/quotes";
import { APPROVAL_STATE, DETAIL_TABS, DUE_RULE, QUOTE_FILE_KIND, RESPONSE_METHOD, TERM_LABEL } from "@/lib/quote-ui";
import { QUOTE_STATUS } from "@/lib/status-maps";
import { fmtDate, fmtDateTime, vnd } from "@/lib/sales-ui";
import { Alert, EmptyState } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/page-header";
import { RpcButton } from "@/components/rpc-button";
import { RunButton } from "@/components/opportunities/run-button";
import { FileUploader } from "@/components/contacts/contact-forms";
import { Disclosure } from "@/components/disclosure";
import { ContractForm, DecideForm, RespondForm, ReviseForm, RevokeForm } from "@/components/quotes/quote-forms";
import { releaseQuoteAction, submitQuoteAction, withdrawQuoteAction } from "@/app/(app)/bao-gia/actions";
import { cn } from "@/lib/utils";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset";
const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const td = "px-3 py-2";
const TBL = "overflow-x-auto rounded-xl border bg-card";
type J = Record<string, unknown>;

function Sec({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) {
  return <section className="rounded-xl border bg-card p-4" data-testid={testId}><h3 className="text-sm font-semibold">{title}</h3>{hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}<div className="mt-3">{children}</div></section>;
}
function Kv({ k, children }: { k: string; children: React.ReactNode }) { return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 whitespace-pre-line break-words text-sm">{children || "—"}</dd></div>; }
function Tile({ label, value, testId, tone }: { label: string; value: React.ReactNode; testId?: string; tone?: "red" | "amber" }) {
  return <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className={cn("mt-0.5 text-lg font-semibold tabular-nums", tone === "red" && "text-red-700", tone === "amber" && "text-amber-700")} data-testid={testId}>{value}</p></div>;
}
const stBadge = (s: string) => { const t = QUOTE_STATUS[s]; return t ? <span className={cn(chip, t[1])} data-testid="panel-status">{t[0]}</span> : <span className={chip}>{s}</span>; };

export async function Quotation360({ id, tab, tabHref, variant, ctx, sp = {} }: { id: string; tab: string; tabHref: (k: string) => string; variant: "panel" | "page"; ctx: MyContext; sp?: Record<string, string | undefined> }) {
  const d = await getQuoteDetail(id);
  if (!d) { if (variant === "page") notFound(); return <div className="p-6"><EmptyState title="Không tìm thấy báo giá" description="Báo giá không tồn tại hoặc bạn không có quyền xem." /></div>; }
  const r = d.row; const H = variant === "page" ? "h1" : "h2";
  const tabs = DETAIL_TABS.filter((t) => (t.key !== "gia-von" || d.cost_ok) && (t.key !== "lich-su" || d.can.audit || true));
  const active = tabs.some((t) => t.key === tab) ? tab : "tong-quan";
  const pend = d.approvals.filter((a) => a.status === "pending");
  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5" data-testid="quotation360" data-quote-id={id}>
      <header className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <Avatar name={r.account_name} className="size-12 text-base" />
          <div className="min-w-0 flex-1">
            <H className="break-words text-xl font-semibold leading-tight tracking-tight" data-testid="panel-title">{r.code} <span className="text-base font-normal text-muted-foreground">· phiên bản {r.version}{r.version_count > 1 ? ` / ${r.version_count}` : ""}</span></H>
            <p className="mt-0.5 text-sm text-muted-foreground"><Link href={`/tai-khoan/${r.account_id}`} className="text-primary hover:underline">{r.account_name}</Link> · <Link href={`/co-hoi/${r.opportunity_id}`} className="text-primary hover:underline">{r.opp_code} {r.opp_name}</Link></p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {stBadge(r.status)}<span className={cn(chip, APPROVAL_STATE[r.approval_state]?.[1])}>{APPROVAL_STATE[r.approval_state]?.[0]}</span>
              {!r.is_latest ? <span className={cn(chip, "bg-slate-100 text-slate-700 ring-slate-300")}>Không phải bản mới nhất</span> : null}
              {r.expiring ? <span className={cn(chip, "bg-amber-50 text-amber-800 ring-amber-300")}>Sắp hết hạn</span> : null}{r.expired ? <span className={cn(chip, "bg-red-50 text-red-800 ring-red-300")}>Quá hạn</span> : null}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
              <div><dt className="text-xs text-muted-foreground">Tổng giá trị</dt><dd className="font-semibold tabular-nums" data-testid="panel-total">{vnd(r.total)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Trước thuế</dt><dd className="tabular-nums">{vnd(r.subtotal)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Chiết khấu</dt><dd className="tabular-nums">{vnd(r.discount_total)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Hết hạn</dt><dd className={cn(Boolean(r.expired) && "text-red-700")}>{r.expiry_date ? fmtDate(r.expiry_date) : "—"}</dd></div>
            </dl>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">{r.owner_name ? <><Avatar name={r.owner_name} className="size-5 text-[9px]" />Phụ trách: <span className="font-medium text-foreground">{r.owner_name}</span></> : "Chưa có người phụ trách"}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2" data-testid="quick-actions">
          {d.can.edit ? <Link href={`/bao-gia/${id}/soan-thao`} className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary-hover" data-testid="act-builder">Soạn thảo báo giá</Link> : null}
          {d.can.submit ? <RunButton run={submitQuoteAction.bind(null, id)} label="Gửi duyệt" testId="act-submit" /> : null}
          {d.can.withdraw ? <RunButton run={withdrawQuoteAction.bind(null, id)} label="Rút lại / trả về nháp" confirm="Rút lại báo giá về bản nháp? Các bước phê duyệt hiện tại sẽ bị hủy." /> : null}
          {d.can.release ? <RunButton run={releaseQuoteAction.bind(null, id)} label="Phát hành (gửi khách)" variant="default" testId="act-release" confirm="Phát hành báo giá? Nội dung sẽ được khóa; mọi thay đổi sau đó phải tạo phiên bản mới." /> : null}
          {d.can.respond ? <Link href={tabHref("phan-hoi")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Ghi nhận phản hồi khách</Link> : null}
          {d.can.revise ? <Link href={tabHref("phien-ban")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Tạo phiên bản mới</Link> : null}
          {d.can.contract && d.contracts.length === 0 ? <Link href={tabHref("hop-dong")} className="inline-flex h-8 items-center rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 hover:bg-emerald-100" data-testid="act-contract">Tạo hợp đồng</Link> : null}
          <a href={`/bao-gia/${id}/pdf`} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted" data-testid="act-pdf"><FileText className="size-3.5" aria-hidden />PDF</a>
        </div>
        {d.can.decide ? <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-3"><DecideForm id={id} level={d.can.decide_level} label={d.can.decide_label} /></div> : null}
        {pend.length && !d.can.decide ? <Alert tone="info">Đang chờ duyệt cấp {pend[0]!.level} — {pend[0]!.label}{pend[0]!.reasons.length ? ` (${pend[0]!.reasons.join("; ")})` : ""}.</Alert> : null}
        {d.fingerprint_changed ? <Alert tone="warning">Nội dung đã thay đổi sau khi duyệt — cần gửi duyệt lại trước khi phát hành.</Alert> : null}
      </header>
      <nav aria-label="Các mục của báo giá" className="-mx-4 overflow-x-auto border-b px-4 sm:-mx-5 sm:px-5" data-testid="panel-tabs">
        <ul className="flex min-w-max gap-1">{tabs.map((t) => (
          <li key={t.key}><Link href={tabHref(t.key)} replace scroll={false} aria-current={t.key === active ? "page" : undefined} data-testid={`tab-${t.key}`}
            className={cn("inline-block whitespace-nowrap border-b-2 px-3 py-2 text-sm", t.key === active ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</Link></li>))}</ul>
      </nav>
      <div data-testid={`tab-content-${active}`}>
        {active === "tong-quan" ? <Overview d={d} /> : null}
        {active === "khach-hang" ? <CustomerTab d={d} /> : null}
        {active === "san-pham" ? <ProductsTab d={d} /> : null}
        {active === "gia-von" ? <CostTab d={d} /> : null}
        {active === "dieu-khoan" ? <TermsTab d={d} /> : null}
        {active === "thanh-toan" ? <PaymentTab d={d} /> : null}
        {active === "phe-duyet" ? <ApprovalTab d={d} /> : null}
        {active === "phien-ban" ? <VersionTab d={d} other={sp.so_sanh} /> : null}
        {active === "tai-lieu" ? <FilesTab d={d} ctx={ctx} /> : null}
        {active === "phan-hoi" ? <ResponseTab d={d} /> : null}
        {active === "hop-dong" ? <ContractTab d={d} /> : null}
        {active === "lich-su" ? <HistoryTab d={d} /> : null}
      </div>
    </div>
  );
}

function Overview({ d }: { d: QuoteDetail }) {
  const r = d.row; const q = d.q;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="overview-tiles"><Tile label="Số dòng" value={r.line_count as number} /><Tile label="Thời gian thực hiện" value={q.delivery_days ? `${q.delivery_days} ngày` : "—"} /><Tile label="Gửi khách" value={r.sent_at ? fmtDate(r.sent_at) : "Chưa gửi"} /><Tile label="Hạn báo giá còn" value={r.days_to_expiry === null || r.days_to_expiry === undefined ? "—" : `${r.days_to_expiry} ngày`} tone={Number(r.days_to_expiry) < 0 ? "red" : Number(r.days_to_expiry) <= 7 ? "amber" : undefined} /></div>
      {d.blockers.submit.length && d.can.submit ? <Alert tone="warning" data-testid="submit-blockers"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />Chưa thể gửi duyệt: {d.blockers.submit.join("; ")}</Alert> : null}
      {d.blockers.release.length && d.can.release ? <Alert tone="warning" data-testid="release-blockers"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />Chưa thể phát hành: {d.blockers.release.join("; ")}</Alert> : null}
      {d.required_levels.length ? <Sec title="Cấp phê duyệt dự kiến" hint="Xác định tự động theo chiết khấu, giá tối thiểu, biên lợi nhuận, thanh toán và giá trị (cấu hình ở Cấu hình bán hàng)." testId="required-levels">
        <ul className="divide-y text-sm">{d.required_levels.map((l) => <li key={l.level} className="py-1.5"><span className="font-medium">Cấp {l.level} · {l.label}</span><span className="block text-xs text-muted-foreground">{l.reasons.join(" · ")}</span></li>)}</ul></Sec> : null}
      {q.revoked_reason ? <Alert tone="error">Đã thu hồi ngày {fmtDate(q.revoked_at)}: {String(q.revoked_reason)}</Alert> : null}
      <Sec title="Thông tin chính"><dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2"><Kv k="Mã báo giá gốc">{r.root_code as string}</Kv><Kv k="Phiên bản">{`v${r.version} / ${r.version_count}`}</Kv><Kv k="Người nhận">{q.recipient_name as string}</Kv><Kv k="Ngày tạo">{fmtDate(r.created_at)}</Kv>
        <Kv k="Gửi duyệt">{r.submitted_at ? fmtDateTime(r.submitted_at) : null}</Kv><Kv k="Duyệt xong">{r.approved_at ? `${fmtDateTime(r.approved_at)}${r.approval_hours !== null ? ` (${r.approval_hours} giờ)` : ""}` : null}</Kv>
        <Kv k="Phản hồi của khách">{q.customer_response ? `${q.customer_response === "accepted" ? "Chấp nhận" : q.customer_response === "rejected" ? "Từ chối" : "Thương lượng"} · ${fmtDate(q.customer_response_at)}` : null}</Kv><Kv k="Ghi chú">{q.note as string}</Kv></dl></Sec>
    </div>
  );
}

function CustomerTab({ d }: { d: QuoteDetail }) {
  return (
    <div className="flex flex-col gap-4">
      <Sec title="Khách hàng" testId="customer-block"><dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2"><Kv k="Tên"><Link href={`/tai-khoan/${d.account.id}`} className="text-primary hover:underline" data-testid="customer360-link">{d.account.name}</Link> <span className="font-mono text-xs text-muted-foreground">{d.account.code}</span></Kv>
        <Kv k="Mã số thuế">{d.account.tax_code}</Kv><Kv k="Người đại diện">{d.account.representative}</Kv><Kv k="Địa chỉ xuất hóa đơn">{(d.q.billing_address as string | null) ?? d.account.billing_address}</Kv><Kv k="Địa chỉ giao nhận">{d.q.shipping_address as string}</Kv><Kv k="Người nhận báo giá">{d.q.recipient_name as string}</Kv></dl></Sec>
      <Sec title="Cơ hội liên kết" testId="opp-block"><dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2"><Kv k="Cơ hội"><Link href={`/co-hoi/${d.opportunity.id}`} className="text-primary hover:underline" data-testid="opp360-link">{d.opportunity.code} · {d.opportunity.name}</Link></Kv><Kv k="Giai đoạn">{d.opportunity.stage_name}</Kv></dl></Sec>
    </div>
  );
}

function ProductsTab({ d }: { d: QuoteDetail }) {
  const r = d.row;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Tile label="Tạm tính (trước chiết khấu)" value={vnd(r.gross)} /><Tile label="Chiết khấu" value={vnd(r.discount_total)} testId="tile-discount" /><Tile label="Thuế" value={vnd(r.tax_amount)} testId="tile-tax" /><Tile label="Tổng giá trị" value={vnd(r.total)} testId="tile-total" /></div>
      {d.items.length === 0 ? <EmptyState title="Chưa có dòng nào" description={d.can.edit ? "Mở “Soạn thảo báo giá” để thêm sản phẩm / dịch vụ." : undefined} /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="line-table"><thead><tr><th className={th}>#</th><th className={th}>Nội dung</th><th className={th}>ĐVT</th><th className={cn(th, "text-right")}>SL</th><th className={cn(th, "text-right")}>Đơn giá</th><th className={cn(th, "text-right")}>CK</th><th className={cn(th, "text-right")}>Thuế</th><th className={cn(th, "text-right")}>Thành tiền</th></tr></thead>
          <tbody className="divide-y">{d.items.map((i) => <tr key={i.id} data-testid="line-row"><td className={td}>{i.position}</td><td className={td}>{i.description}{i.scope_note ? <span className="block text-xs text-muted-foreground">{i.scope_note}</span> : null}</td><td className={td}>{i.unit ?? "—"}</td>
            <td className={cn(td, "text-right tabular-nums")}>{i.quantity}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(i.unit_price)}</td><td className={cn(td, "text-right tabular-nums")}>{Number(i.discount_percent)}%</td><td className={cn(td, "text-right tabular-nums")}>{Number(i.tax_percent)}%</td><td className={cn(td, "text-right font-medium tabular-nums")}>{vnd(i.amount)}</td></tr>)}</tbody></table></div>)}
      <p className="text-xs text-muted-foreground">Giá được tính ở CSDL: tạm tính − chiết khấu + phí + thuế theo từng dòng (số thập phân chính xác). Giá vốn nội bộ không xuất hiện trong bản gửi khách.</p>
    </div>
  );
}

function CostTab({ d }: { d: QuoteDetail }) {
  const r = d.row;
  if (!d.cost_ok) return <Alert tone="info" data-testid="cost-denied">Giá vốn và lợi nhuận được bảo vệ bằng quyền riêng.</Alert>;
  return (
    <div className="flex flex-col gap-4" data-testid="cost-tab">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Tile label="Giá vốn dự kiến" value={r.cost !== null ? vnd(r.cost) : "Chưa nhập"} testId="cost-total" /><Tile label="Lợi nhuận dự kiến" value={r.profit !== null ? vnd(r.profit) : "Chưa đủ dữ liệu"} testId="cost-profit" tone={r.profit !== null && r.profit < 0 ? "red" : undefined} /><Tile label="Biên lợi nhuận" value={r.margin_pct !== null ? `${r.margin_pct}%` : "Chưa đủ dữ liệu"} testId="cost-margin" /><Tile label="Chiết khấu bình quân" value={r.discount_pct !== null && r.discount_pct !== undefined ? `${r.discount_pct}%` : "—"} /></div>
      <div className={TBL}><table className="w-full text-sm"><thead><tr><th className={th}>Nội dung</th><th className={cn(th, "text-right")}>SL</th><th className={cn(th, "text-right")}>Giá vốn / ĐV</th><th className={cn(th, "text-right")}>Giá vốn dòng</th><th className={cn(th, "text-right")}>Doanh thu trước thuế</th><th className={cn(th, "text-right")}>Lợi nhuận dòng</th></tr></thead>
        <tbody className="divide-y">{d.items.map((i) => { const c = Number(i.unit_cost ?? 0) * i.quantity; const rev = Number(i.net); return <tr key={i.id}><td className={td}>{i.description}</td><td className={cn(td, "text-right tabular-nums")}>{i.quantity}</td><td className={cn(td, "text-right tabular-nums")}>{i.unit_cost ? vnd(i.unit_cost) : "—"}</td><td className={cn(td, "text-right tabular-nums")}>{c ? vnd(c) : "—"}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(rev)}</td><td className={cn(td, "text-right tabular-nums")}>{c ? vnd(rev - c) : "—"}</td></tr>; })}</tbody></table></div>
      <p className="text-xs text-muted-foreground">Giá vốn lấy từ giá vốn dòng nhập khi soạn thảo (sao chép từ cơ hội). Dòng chưa có giá vốn không được tính 0 vào lợi nhuận. Chưa tự tính từ nhân sự / timesheet / AI credit — xem phần hạn chế ở tài liệu.{d.q.internal_note ? ` Ghi chú nội bộ: ${String(d.q.internal_note)}` : ""}</p>
    </div>
  );
}

function TermsTab({ d }: { d: QuoteDetail }) {
  const q = d.q; const snap = q.terms_snapshot;
  return (
    <div className="flex flex-col gap-4">
      <Sec title="Điều khoản thương mại" testId="terms"><dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2"><div className="sm:col-span-2"><Kv k="Phạm vi công việc">{q.scope_of_work as string}</Kv></div><div className="sm:col-span-2"><Kv k="Tiêu chí nghiệm thu">{q.acceptance_criteria as string}</Kv></div>
        <Kv k="Điều khoản thanh toán">{q.payment_terms as string}</Kv><Kv k="Thời gian thực hiện">{q.delivery_days ? `${q.delivery_days} ngày` : null}</Kv><Kv k="Số lần chỉnh sửa cam kết">{q.revision_limit !== null && q.revision_limit !== undefined ? String(q.revision_limit) : null}</Kv>
        <Kv k="Điều khoản thanh toán đặc biệt">{q.special_payment ? "Có (cần cấp duyệt tài chính)" : "Không"}</Kv><Kv k="Hiệu lực từ">{q.valid_from ? fmtDate(q.valid_from) : null}</Kv><Kv k="Hết hạn">{q.expiry_date ? fmtDate(q.expiry_date) : null}</Kv></dl></Sec>
      {snap ? <Sec title="Bản chụp lúc phát hành (bất biến)" hint="Nội dung gửi khách được lưu cố định — không đổi khi bảng giá / danh mục cập nhật." testId="snapshot"><dl className="grid gap-x-4 gap-y-2 sm:grid-cols-3"><Kv k="Phát hành">{fmtDateTime((snap as J).issued_at)}</Kv><Kv k="Tổng giá trị">{vnd(Number((snap as J).total))}</Kv><Kv k="Dấu vân tay nội dung"><span className="font-mono text-xs">{String((snap as J).fingerprint ?? "—")}</span></Kv></dl></Sec> : null}
    </div>
  );
}

function PaymentTab({ d }: { d: QuoteDetail }) {
  const sum = d.payment_lines.reduce((s, p) => s + Number(p.percent), 0);
  return (
    <div className="flex flex-col gap-4">
      {d.payment_lines.length === 0 ? <EmptyState title="Chưa có lịch thanh toán" description={d.q.payment_terms ? `Điều khoản: ${String(d.q.payment_terms)}` : d.can.edit ? "Thêm các đợt thanh toán ở màn hình Soạn thảo." : undefined} /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="payment-table"><thead><tr><th className={th}>Đợt</th><th className={th}>Điều kiện</th><th className={cn(th, "text-right")}>Tỷ lệ</th><th className={cn(th, "text-right")}>Số tiền</th></tr></thead>
          <tbody className="divide-y">{d.payment_lines.map((p) => <tr key={p.id}><td className={td}>{p.label}{p.note ? <span className="block text-xs text-muted-foreground">{p.note}</span> : null}</td><td className={td}>{DUE_RULE[p.due_rule] ?? p.due_rule}{p.due_days ? ` (${p.due_days} ngày)` : ""}</td><td className={cn(td, "text-right tabular-nums")}>{Number(p.percent)}%</td><td className={cn(td, "text-right tabular-nums")}>{vnd(p.amount)}</td></tr>)}</tbody>
          <tfoot><tr className="border-t font-medium"><td className={td} colSpan={2}>Tổng</td><td className={cn(td, "text-right tabular-nums")}>{sum}%</td><td className={cn(td, "text-right tabular-nums")}>{vnd(d.row.total)}</td></tr></tfoot></table></div>)}
      <p className="text-xs text-muted-foreground">Số tiền mỗi đợt = tổng giá trị × tỷ lệ. Lịch này được chuyển sang hợp đồng khi lập hợp đồng; công nợ kế toán chỉ phát sinh theo nghiệm thu / hóa đơn ở phân hệ Tài chính.</p>
    </div>
  );
}

function ApprovalTab({ d }: { d: QuoteDetail }) {
  const st: Record<string, string> = { pending: "Chờ duyệt", approved: "Đã duyệt", rejected: "Từ chối", cancelled: "Đã hủy", skipped: "Bỏ qua" };
  return (
    <div className="flex flex-col gap-4">
      {d.approvals.length === 0 ? <EmptyState title="Chưa có phê duyệt" description="Gửi duyệt để tạo chuỗi phê duyệt theo cấu hình." /> : (
        <ol className="flex flex-col gap-2" data-testid="approval-list">{d.approvals.map((a) => (
          <li key={a.id} className="rounded-xl border bg-card p-3 text-sm" data-testid="approval-item" data-status={a.status}>
            <p className="flex flex-wrap items-center gap-2 font-medium">Cấp {a.level} · {a.label}<span className={cn(chip, a.status === "approved" ? "bg-emerald-50 text-emerald-800 ring-emerald-300" : a.status === "rejected" ? "bg-red-50 text-red-800 ring-red-300" : a.status === "pending" ? "bg-amber-50 text-amber-800 ring-amber-300" : "bg-neutral-100 text-neutral-700 ring-neutral-300")}>{st[a.status]}</span>
              {a.status === "approved" && !a.fingerprint_ok ? <span className={cn(chip, "bg-amber-50 text-amber-800 ring-amber-300")}>Hết hiệu lực — nội dung đã đổi</span> : null}</p>
            <p className="mt-1 text-xs text-muted-foreground">Yêu cầu {fmtDateTime(a.requested_at)}{a.reasons.length ? ` · ${a.reasons.join("; ")}` : ""}</p>
            {a.decided_at ? <p className="text-xs text-muted-foreground">Quyết định bởi {a.decided_by ?? "—"} · {fmtDateTime(a.decided_at)}{a.comment ? ` · ${a.comment}` : ""}</p> : null}</li>))}</ol>)}
      <p className="text-xs text-muted-foreground">Phê duyệt gắn với <strong>phiên bản</strong> này. Người gửi duyệt không tự duyệt trừ khi có quyền cấp cao hơn; thay đổi nội dung sau khi duyệt buộc gửi duyệt lại.</p>
    </div>
  );
}

async function VersionTab({ d, other }: { d: QuoteDetail; other?: string }) {
  const supabase = await createSupabaseServerClient();
  const target = other && d.versions.some((v) => v.id === other) && other !== d.row.id ? other : null;
  const cmp = target ? ((await supabase.rpc("quote_compare", { p_a: target, p_b: d.row.id })).data as { a: J; b: J; delta_total: number; lines: { description: string; change: string; a: J | null; b: J | null }[]; terms: { field: string; a: unknown; b: unknown }[]; cost_ok: boolean; delta_cost: number | null } | null) : null;
  return (
    <div className="flex flex-col gap-4">
      <Sec title="Các phiên bản" hint="Mỗi báo giá gốc có chuỗi phiên bản; chỉ phiên bản mới nhất được tính vào KPI và chuyển hợp đồng." testId="versions">
        <ul className="divide-y text-sm">{d.versions.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-testid="version-item"><span className="font-medium">v{v.version}</span><Link href={`/bao-gia?chon=${v.id}`} className="font-mono text-xs text-primary hover:underline">{v.code}</Link>{stBadge(v.status)}
            <span className="tabular-nums">{vnd(v.total)}</span><span className="text-xs text-muted-foreground">{fmtDate(v.created_at)}</span>{v.is_current ? <span className="text-xs text-muted-foreground">(đang xem)</span> : <Link href={`${`/bao-gia?chon=${d.row.id}&tab=phien-ban&so_sanh=${v.id}`}`} className="ml-auto text-primary hover:underline" data-testid="compare-link">So sánh với bản này</Link>}</li>))}</ul></Sec>
      {cmp ? (
        <Sec title={`So sánh v${(cmp.a as J).version as number} → v${(cmp.b as J).version as number}`} testId="compare">
          <p className="text-sm">Tổng giá trị: {vnd(Number((cmp.a as J).total))} → <strong>{vnd(Number((cmp.b as J).total))}</strong> ({cmp.delta_total >= 0 ? "+" : ""}{vnd(cmp.delta_total)}){cmp.cost_ok && cmp.delta_cost !== null ? ` · Giá vốn ${cmp.delta_cost >= 0 ? "+" : ""}${vnd(cmp.delta_cost)}` : ""}</p>
          <div className={cn(TBL, "mt-3")}><table className="w-full text-sm"><thead><tr><th className={th}>Dòng</th><th className={th}>Thay đổi</th><th className={cn(th, "text-right")}>Bản cũ</th><th className={cn(th, "text-right")}>Bản mới</th></tr></thead>
            <tbody className="divide-y">{cmp.lines.map((l, i) => <tr key={i} className={cn(l.change === "added" && "bg-emerald-50/50", l.change === "removed" && "bg-red-50/50", l.change === "changed" && "bg-amber-50/50")} data-change={l.change}><td className={td}>{l.description}</td><td className={td}>{({ added: "Thêm mới", removed: "Bị xóa", changed: "Thay đổi", same: "Giữ nguyên" } as Record<string, string>)[l.change]}</td>
              <td className={cn(td, "text-right tabular-nums text-xs")}>{l.a ? `${(l.a as J).quantity} × ${vnd(Number((l.a as J).unit_price))} − ${(l.a as J).discount_percent}% = ${vnd(Number((l.a as J).amount))}` : "—"}</td><td className={cn(td, "text-right tabular-nums text-xs")}>{l.b ? `${(l.b as J).quantity} × ${vnd(Number((l.b as J).unit_price))} − ${(l.b as J).discount_percent}% = ${vnd(Number((l.b as J).amount))}` : "—"}</td></tr>)}</tbody></table></div>
          {cmp.terms.length ? <ul className="mt-3 list-disc pl-5 text-sm">{cmp.terms.map((t) => <li key={t.field}><strong>{TERM_LABEL[t.field] ?? t.field}</strong>: {String(t.a ?? "—")} → {String(t.b ?? "—")}</li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">Điều khoản không thay đổi.</p>}
        </Sec>) : null}
      {d.can.revise ? <Sec title="Tạo phiên bản mới" hint="Sao chép dòng, điều khoản và lịch thanh toán thành bản nháp mới; phiên bản hiện tại (nếu còn hiệu lực) chuyển thành “Đã thay bằng bản mới”."><ReviseForm id={d.row.id} /></Sec> : null}
      {d.can.revoke ? <Disclosure summary="Thu hồi báo giá (cần quyền)"><div className="p-4"><RevokeForm id={d.row.id} /></div></Disclosure> : null}
    </div>
  );
}

async function FilesTab({ d, ctx }: { d: QuoteDetail; ctx: MyContext }) {
  if (!can(ctx, "crm.files")) return <Alert tone="info" data-testid="files-denied">Bạn không có quyền xem hoặc tải tài liệu của báo giá.</Alert>;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("crm_files").select("id, kind, name, mime, size_bytes, version, uploaded_by, created_at").eq("entity_type", "quote").eq("entity_id", d.row.id).is("deleted_at", null).order("created_at", { ascending: false });
  const rows = (data ?? []) as { id: string; kind: string; name: string; mime: string; size_bytes: number; version: number; created_at: string }[];
  const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <div className="flex flex-col gap-4">
      {d.can.write && d.can.files ? <Sec title="Tải tài liệu lên" hint="PDF, ảnh, Word, Excel, PowerPoint, ZIP — tối đa 10 MB/tệp. Tệp lưu trong hệ thống, mọi lượt tải kiểm tra quyền và ghi nhật ký."><FileUploader entity={d.row.id} type="quote" kind="evidence" labels={QUOTE_FILE_KIND} endpoint="/bao-gia/tep/tai-len" /></Sec> : null}
      {rows.length === 0 ? <EmptyState title="Chưa có tài liệu" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="file-table"><thead><tr><th className={th}>Tên tệp</th><th className={th}>Phân loại</th><th className={th}>Phiên bản</th><th className={cn(th, "text-right")}>Dung lượng</th><th className={th}>Ngày</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{rows.map((f) => <tr key={f.id} data-testid="file-row"><td className={cn(td, "max-w-64 truncate font-medium")}>{f.name}</td><td className={td}>{QUOTE_FILE_KIND[f.kind] ?? f.kind}</td><td className={td}>v{f.version}</td><td className={cn(td, "text-right tabular-nums")}>{size(f.size_bytes)}</td><td className={td}>{fmtDate(f.created_at)}</td>
            <td className={td}><span className="inline-flex items-center gap-2">{/^(application\/pdf|image\/)/.test(f.mime) ? <a href={`/bao-gia/tep/${f.id}?xem=1`} target="_blank" rel="noreferrer" className="text-primary hover:underline">Xem</a> : null}<a href={`/bao-gia/tep/${f.id}`} className="text-primary hover:underline" data-testid="file-download">Tải xuống</a>
              {d.can.write && d.can.edit ? <RpcButton rpc="delete_crm_file" args={{ p_id: f.id }} label="Xóa" confirm="Xóa tệp này?" revalidate={["/bao-gia"]} /> : null}</span></td></tr>)}</tbody></table></div>)}
      <p className="text-xs text-muted-foreground">Bản PDF phát hành được tạo từ nút PDF (nội dung khớp bản chụp lúc phát hành). Tải lên bản scan có chữ ký / bằng chứng chấp nhận để đính kèm vào phản hồi của khách.</p>
    </div>
  );
}

async function ResponseTab({ d }: { d: QuoteDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data } = d.can.respond ? await supabase.from("crm_files").select("id, name").eq("entity_type", "quote").eq("entity_id", d.row.id).is("deleted_at", null).order("created_at", { ascending: false }) : { data: [] };
  return (
    <div className="flex flex-col gap-4">
      {d.acceptances.length === 0 ? <EmptyState title="Chưa có phản hồi của khách hàng" /> : (
        <ul className="flex flex-col gap-2" data-testid="acceptance-list">{d.acceptances.map((a) => (
          <li key={a.id} className="rounded-xl border bg-card p-3 text-sm" data-testid="acceptance-item"><p className="font-medium">{a.response === "accepted" ? "Chấp nhận" : a.response === "rejected" ? "Từ chối" : "Thương lượng"} <span className="text-xs font-normal text-muted-foreground">· {fmtDate(a.on)} · {RESPONSE_METHOD[a.method] ?? a.method}</span></p>
            <p className="text-xs text-muted-foreground">{a.by ? `Người xác nhận: ${a.by} · ` : ""}Ghi nhận bởi {a.recorded_by ?? "hệ thống"} lúc {fmtDateTime(a.recorded_at)}</p>{a.note ? <p className="mt-1">{a.note}</p> : null}
            {a.file_id ? <a href={`/bao-gia/tep/${a.file_id}`} className="text-xs text-primary hover:underline">Bằng chứng đính kèm</a> : null}</li>))}</ul>)}
      {d.can.respond ? <Sec title="Ghi nhận phản hồi của khách hàng" hint="Chỉ phiên bản mới nhất còn hiệu lực mới được chấp nhận; báo giá hết hạn / bị thay thế / thu hồi bị chặn."><RespondForm id={d.row.id} files={((data ?? []) as { id: string; name: string }[]).map((f): [string, string] => [f.id, f.name])} /></Sec> : null}
    </div>
  );
}

function ContractTab({ d }: { d: QuoteDetail }) {
  return (
    <div className="flex flex-col gap-4">
      {d.contracts.length ? <ul className="divide-y rounded-xl border bg-card text-sm" data-testid="contract-list">{d.contracts.map((c) => <li key={c.id} className="flex items-center gap-3 p-3"><Link href={`/hop-dong/${c.id}`} className="font-medium text-primary hover:underline">{c.code}</Link><span className="text-xs text-muted-foreground">{c.status}</span><span className="ml-auto tabular-nums">{vnd(c.value)}</span></li>)}</ul>
        : <EmptyState title="Chưa có hợp đồng" description={d.row.status === "accepted" ? "Khách đã chấp nhận — lập hợp đồng bên dưới." : "Hợp đồng chỉ được lập từ phiên bản mới nhất đã được khách chấp nhận."} />}
      {d.blockers.contract.length && d.row.status === "accepted" ? <Alert tone="warning" data-testid="contract-blockers">Chưa thể lập hợp đồng: {d.blockers.contract.join("; ")}</Alert> : null}
      {d.warnings.contract.length && d.row.status === "accepted" ? <Alert tone="info">Lưu ý: {d.warnings.contract.join("; ")}.</Alert> : null}
      {d.can.contract && d.contracts.length === 0 && d.blockers.contract.length === 0 && d.row.status === "accepted" ? <Sec title="Lập hợp đồng" hint="Kế thừa khách hàng, giá trị, sản phẩm, điều khoản và lịch thanh toán từ phiên bản này. Hệ thống không tự ký hay kích hoạt hợp đồng."><ContractForm id={d.row.id} /></Sec> : null}
    </div>
  );
}

async function HistoryTab({ d }: { d: QuoteDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("quote_history", { p_id: d.row.id, p_limit: 150 });
  const items = (data ?? []) as { at: string; action: string; by: string | null; details: Record<string, unknown> }[];
  const title = (a: string) => ({ "quote.create": "Tạo báo giá", "quote.update": "Chỉnh sửa nội dung", "quote.submit": "Gửi duyệt", "quote.approval": "Quyết định phê duyệt", "quote.approval_cancel": "Rút lại phê duyệt", "quote.release": "Phát hành cho khách", "quote.response": "Phản hồi của khách",
    "quote.revise": "Tạo phiên bản mới", "quote.revoke": "Thu hồi", "quote.status": "Đổi trạng thái", "quote.file_add": "Tải tệp lên", "quote.file_delete": "Xóa tệp", "quote.file_download": "Tải tệp xuống", "quote.export": "Xuất dữ liệu" } as Record<string, string>)[a] ?? a;
  if (!items.length) return <EmptyState title="Chưa có lịch sử" />;
  return <ol className="flex flex-col gap-3" data-testid="history-list">{items.map((i, n) => <li key={n} className="rounded-xl border bg-card p-3 text-sm" data-action={i.action}><p className="font-medium">{title(i.action)}<span className="ml-2 text-xs font-normal text-muted-foreground">{fmtDateTime(i.at)} · {i.by ?? "Hệ thống"}</span></p>
    {i.details?.comment ? <p className="mt-1 text-xs">{String(i.details.comment)}</p> : null}{i.details?.reason ? <p className="mt-1 text-xs">Lý do: {String(i.details.reason)}</p> : null}</li>)}</ol>;
}
