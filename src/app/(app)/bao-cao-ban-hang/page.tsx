import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileSpreadsheet } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { getMetricKpis } from "@/lib/sales-data";
import { fmtDate, vnd, type KpiDef } from "@/lib/sales-ui";
import { BI_TABS, biAr, biCashflow, biCustomers, biExecutive, biPeople, biProducts, biProduction, biReportRun, biReportSources, forecastView, pipelineReport } from "@/lib/bi";
import { PageHeader } from "@/components/ui/page-header";
import { Alert, EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { ChartCard, ColumnChart, compactVnd, HBarChart, PALETTE } from "@/components/charts";
import { BiKpi, PeriodBar, Section, Td, Th } from "@/components/bi/bi-parts";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Báo cáo bán hàng" };
type SP = Record<string, string | string[] | undefined>;
const arr = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []);
const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const TBL = "overflow-x-auto rounded-xl border bg-card";
const ym = (m: string) => `${m.slice(5, 7)}/${m.slice(2, 4)}`;
const pct = (v: unknown) => (v === null || v === undefined ? "—" : `${v}%`);
const num = (v: unknown) => Number(v ?? 0);

export default async function SalesIntelligencePage({ searchParams }: { searchParams: Promise<SP> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "crm.view") || !can(ctx, "sales.view_bi")) return <div className="mx-auto max-w-3xl"><PageHeader title="Báo cáo bán hàng" /><div className="mt-5"><NoAccess what="Báo cáo bán hàng" /></div></div>;
  const fin = can(ctx, "sales.view_finance"), builder = can(ctx, "sales.report_builder");
  const tabs = BI_TABS.filter((t) => (!t.fin || fin) && (!t.builder || builder));
  const tab = tabs.some((t) => t.key === one(sp.tab)) ? one(sp.tab)! : "tong-quan";
  const period = ["month", "last_month", "quarter", "last_quarter", "year", "last_year", "custom"].includes(one(sp.ky) ?? "") ? one(sp.ky)! : "month";
  const compare = one(sp.sosanh) === "yoy" ? "yoy" : "prev";
  const d = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const from = period === "custom" ? d(one(sp.tu)) : null, to = period === "custom" ? d(one(sp.den)) : null;
  const qs = (extra: Record<string, string | undefined> = {}) => { const p = new URLSearchParams(); if (period !== "month") p.set("ky", period); if (compare !== "prev") p.set("sosanh", compare); if (from) p.set("tu", from); if (to) p.set("den", to); for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v); const s = p.toString(); return s ? `?${s}` : ""; };
  const usesPeriod = !["cong-no", "dong-tien", "tao-bao-cao"].includes(tab);
  const kpis = await getMetricKpis("sales");
  const kd = (k: string) => kpis.find((x) => x.key === k) as KpiDef;
  return (
    <div className="mx-auto flex max-w-[110rem] flex-col gap-4" data-testid="bi-page">
      <nav aria-label="Đường dẫn" className="text-xs text-muted-foreground"><Link href="/" className="hover:text-foreground">Trang chủ</Link> / <Link href="/tai-khoan" className="hover:text-foreground">Bán hàng</Link> / <span className="text-foreground">Báo cáo bán hàng</span></nav>
      <PageHeader title="Báo cáo bán hàng" eyebrow="Sales Intelligence Center" description="Một nguồn số liệu cho điều hành bán hàng: doanh số ký, giá trị nghiệm thu và thực thu được tách bạch; mọi chỉ số có công thức trong Metric Registry. Báo cáo chỉ đọc — không tạo hay sửa bút toán kế toán." />
      <nav aria-label="Các mục báo cáo" className="-mx-1 overflow-x-auto" data-testid="bi-tabs"><ul className="flex min-w-max gap-1 border-b">{tabs.map((t) => <li key={t.key}><Link href={`/bao-cao-ban-hang${qs({ tab: t.key === "tong-quan" ? undefined : t.key })}`} aria-current={t.key === tab ? "page" : undefined} data-testid={`bi-tab-${t.key}`}
        className={cn("inline-block whitespace-nowrap border-b-2 px-3 py-2 text-sm", t.key === tab ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</Link></li>)}</ul></nav>
      {usesPeriod ? <PeriodBar base={`/bao-cao-ban-hang${tab === "tong-quan" ? "" : `?tab=${tab}`}`} period={period} compare={compare} from={from ?? undefined} to={to ?? undefined} /> : null}
      {tab === "tong-quan" ? await Overview({ period, from, to, compare, kd, fin }) : null}
      {tab === "doanh-so" ? await Revenue({ period, from, to, compare, kd, fin }) : null}
      {tab === "pipeline" ? await Pipeline({ period, from, to }) : null}
      {tab === "khach-hang" ? await Customers({ period, from, to, fin }) : null}
      {tab === "nhan-vien" ? await People({ period, from, to }) : null}
      {tab === "san-pham" ? await Products({ period, from, to }) : null}
      {tab === "san-xuat" ? await Production({ period, from, to }) : null}
      {tab === "cong-no" && fin ? await Receivables() : null}
      {tab === "dong-tien" && fin ? await CashFlow() : null}
      {tab === "tao-bao-cao" && builder ? await Builder({ sp }) : null}
      <p className="text-xs text-muted-foreground" data-testid="bi-ai-note">Phân tích gợi ý bằng AI chưa được bật: hệ thống chưa có dịch vụ AI nên không sinh nhận định / con số nào ngoài dữ liệu ở trên.</p>
    </div>
  );
}

async function Overview({ period, from, to, compare, kd, fin }: { period: string; from: string | null; to: string | null; compare: string; kd: (k: string) => KpiDef; fin: boolean }) {
  const e = await biExecutive(period, from, to, compare);
  const c = e.current, p = e.previous;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground" data-testid="period-label">Kỳ: <strong className="text-foreground">{e.period.label}</strong> ({fmtDate(e.period.from)} → {fmtDate(e.period.to)}) · so sánh với {fmtDate(e.period.prev_from)} → {fmtDate(e.period.prev_to)} (cùng số ngày)</p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4" data-testid="bi-kpis" aria-label="Chỉ số điều hành">
        <BiKpi k={kd("bookings")} cur={c.bookings} prev={p.bookings} />
        <BiKpi k={kd("accepted")} cur={c.accepted} prev={p.accepted} />
        {fin ? <BiKpi k={kd("cash")} cur={c.cash} prev={p.cash} /> : null}
        <BiKpi k={kd("amendments")} cur={c.amendments} prev={p.amendments} />
        <BiKpi k={kd("win_rate")} cur={c.win_rate} prev={p.win_rate} />
        <BiKpi k={kd("avg_deal")} cur={c.avg_deal} prev={p.avg_deal} />
        <BiKpi k={kd("cycle_days")} cur={c.cycle_days} prev={p.cycle_days} inverse />
        <BiKpi k={kd("quote_conv")} cur={c.quote_conv} prev={p.quote_conv} />
        <BiKpi k={kd("pipeline")} cur={e.snapshot.pipeline_value} note={`${e.snapshot.pipeline_count} cơ hội đang mở`} />
        <BiKpi k={kd("weighted")} cur={e.snapshot.pipeline_weighted} note="Hiện tại" />
        {fin ? <BiKpi k={kd("receivable")} cur={e.snapshot.receivable} note="Hiện tại" /> : null}
        {e.cost_ok ? <BiKpi k={kd("planned_profit")} cur={c.planned_profit} prev={p.planned_profit} /> : null}
      </ul>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Doanh số ký · nghiệm thu" subtitle="12 tháng gần nhất — hai chỉ số khác nhau, không cộng với nhau" empty={e.series.every((m) => !num(m.bookings) && !num(m.accepted))}>
          <ColumnChart label="Doanh số ký và nghiệm thu theo tháng" labels={e.series.map((m) => ym(m.month))} format={compactVnd} series={[{ name: "Doanh số ký", color: PALETTE[0]!, values: e.series.map((m) => num(m.bookings)) }, { name: "Giá trị nghiệm thu", color: PALETTE[1]!, values: e.series.map((m) => num(m.accepted)) }]} />
        </ChartCard>
        <Section title="Tình hình hiện tại" hint="Ảnh chụp tại thời điểm xem, không theo kỳ." testId="bi-snapshot"><dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-xs text-muted-foreground">Hợp đồng đang hiệu lực</dt><dd className="font-semibold tabular-nums">{e.snapshot.active_contracts} · {vnd(e.snapshot.active_value)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Đơn hàng đang thực hiện</dt><dd className="font-semibold tabular-nums">{e.snapshot.orders_in_progress}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Đơn hàng quá hạn</dt><dd className={cn("font-semibold tabular-nums", e.snapshot.orders_overdue > 0 && "text-red-700")}>{e.snapshot.orders_overdue}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Cơ hội đã thắng / thua trong kỳ</dt><dd className="font-semibold tabular-nums">{num(c.won)} / {num(c.lost)}</dd></div></dl></Section>
      </div>
    </div>
  );
}

async function Revenue({ period, from, to, compare, kd, fin }: { period: string; from: string | null; to: string | null; compare: string; kd: (k: string) => KpiDef; fin: boolean }) {
  const e = await biExecutive(period, from, to, compare);
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info" data-testid="bi-def-note"><strong>Doanh số ký</strong> = hợp đồng được kích hoạt trong kỳ. <strong>Giá trị nghiệm thu</strong> = khách đã nghiệm thu (sổ nghiệm thu chung). <strong>Thực thu</strong> = tiền đã thu và xác nhận ở Finance. Ba con số này <u>không</u> cộng với nhau và không phải doanh thu kế toán.</Alert>
      <ChartCard title="Theo tháng" subtitle="Doanh số ký · nghiệm thu · thực thu" empty={e.series.every((m) => !num(m.bookings) && !num(m.accepted) && !num(m.cash))}>
        <ColumnChart label="Doanh số, nghiệm thu và thực thu theo tháng" labels={e.series.map((m) => ym(m.month))} format={compactVnd}
          series={[{ name: "Doanh số ký", color: PALETTE[0]!, values: e.series.map((m) => num(m.bookings)) }, { name: "Giá trị nghiệm thu", color: PALETTE[1]!, values: e.series.map((m) => num(m.accepted)) }, ...(fin ? [{ name: "Thực thu", color: PALETTE[2]!, values: e.series.map((m) => num(m.cash)) }] : [])]} />
      </ChartCard>
      <div className={TBL}><table className="w-full text-sm" data-testid="bi-revenue-table"><thead><tr><Th>Tháng</Th><Th right>Doanh số ký</Th><Th right>Giá trị nghiệm thu</Th>{fin ? <Th right>Thực thu</Th> : null}</tr></thead>
        <tbody className="divide-y">{e.series.map((m) => <tr key={m.month}><Td>{m.month}</Td><Td right>{vnd(num(m.bookings))}</Td><Td right>{vnd(num(m.accepted))}</Td>{fin ? <Td right>{vnd(num(m.cash))}</Td> : null}</tr>)}</tbody></table></div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Định nghĩa">{["bookings", "accepted", ...(fin ? ["cash"] : [])].map((k) => <BiKpi key={k} k={kd(k)} cur={e.current[k]} prev={e.previous[k]} />)}</ul>
    </div>
  );
}

async function Pipeline({ period, from, to }: { period: string; from: string | null; to: string | null }) {
  const e = await biExecutive(period, from, to, "prev");
  const r = await pipelineReport(e.period.from, e.period.to);
  const fp = can_forecast() ? await forecastView(period === "year" || period === "last_year" ? "year" : period.includes("quarter") ? "quarter" : "month").catch(() => null) : null;
  const rows = (fp?.rows ?? []) as Any[]; const t = rows[0];
  const funnel = (r.funnel ?? []) as Any[]; const first = num(funnel[0]?.entered);
  return (
    <div className="flex flex-col gap-4">
      <Section title="Phễu theo cohort" hint="Cohort = cơ hội TẠO trong kỳ; mỗi bước đếm số cơ hội từng đạt giai đoạn đó (theo lịch sử chuyển giai đoạn), không phải ảnh chụp hiện tại." testId="bi-funnel">
        {funnel.length === 0 || first === 0 ? <EmptyState title="Chưa có cơ hội tạo trong kỳ này" /> : <ul className="flex flex-col gap-2">{funnel.map((s, i) => <li key={s.stage_id} className="flex items-center gap-3 text-sm" data-testid="funnel-row"><span className="w-44 shrink-0">{s.name}</span>
          <div className="h-5 flex-1 overflow-hidden rounded bg-muted"><div className="h-full bg-primary/70" style={{ width: `${first ? Math.min(100, (num(s.entered) / first) * 100) : 0}%` }} /></div><span className="w-24 text-right tabular-nums">{num(s.entered)}{i > 0 && num(funnel[i - 1]?.entered) ? ` · ${Math.round((num(s.entered) / num(funnel[i - 1]?.entered)) * 100)}%` : ""}</span></li>)}</ul>}
      </Section>
      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Thắng / thua trong kỳ" testId="bi-winloss"><dl className="grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-muted-foreground">Thắng</dt><dd className="font-semibold">{num(r.win_loss.won)} · {vnd(num(r.win_loss.won_value))}</dd></div><div><dt className="text-xs text-muted-foreground">Thua</dt><dd className="font-semibold">{num(r.win_loss.lost)} · {vnd(num(r.win_loss.lost_value))}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Tỷ lệ thắng</dt><dd className="font-semibold">{pct(r.win_loss.win_rate)}</dd></div><div><dt className="text-xs text-muted-foreground">Chu kỳ chốt</dt><dd className="font-semibold">{r.cycle?.avg_days ?? "—"} ngày</dd></div></dl></Section>
        <Section title="Lý do thua" testId="bi-lost">{(r.win_loss.lost_reasons ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Không có cơ hội thua trong kỳ.</p> : <ul className="flex flex-col gap-1 text-sm">{(r.win_loss.lost_reasons as Any[]).map((x) => <li key={x.code} className="flex justify-between"><span>{x.code}</span><span className="tabular-nums">{x.count} · {compactVnd(num(x.value))}</span></li>)}</ul>}</Section>
        <Section title="Chất lượng pipeline" testId="bi-quality"><dl className="grid grid-cols-2 gap-2 text-sm">{[["Đang mở", r.quality.open], ["Chưa có ngày chốt", r.quality.no_close_date], ["Chưa có bước tiếp theo", r.quality.no_next_step], ["Chưa có liên hệ", r.quality.no_contact], ["Chưa có sản phẩm", r.quality.no_products], ["Chậm so với ngày chốt", r.overdue]].map(([l, v]) => <div key={String(l)}><dt className="text-xs text-muted-foreground">{l}</dt><dd className="font-semibold tabular-nums">{String(v ?? 0)}</dd></div>)}</dl></Section>
      </div>
      <Section title="Dự báo theo kịch bản" hint="Thận trọng = Closed Won + giá trị đầy đủ nhóm Commit · Cơ sở = Closed Won + giá trị theo xác suất · Lạc quan = Closed Won + toàn bộ pipeline. Closed Won là kết quả bán hàng, chưa phải doanh thu kế toán." testId="bi-forecast">
        {!t ? <p className="text-sm text-muted-foreground">Bạn chưa có quyền xem dự báo hoặc chưa có cơ hội đang mở trong kỳ.</p> : (
          <div className={TBL}><table className="w-full text-sm"><thead><tr><Th>Kịch bản</Th><Th right>Giá trị dự báo</Th></tr></thead><tbody className="divide-y">
            <tr><Td>Đã thắng trong kỳ (Closed Won)</Td><Td right>{vnd(num(t.closed))}</Td></tr><tr data-testid="scn-conservative"><Td>Thận trọng</Td><Td right strong>{vnd(num(t.conservative))}</Td></tr><tr data-testid="scn-base"><Td>Cơ sở</Td><Td right strong>{vnd(num(t.base))}</Td></tr><tr data-testid="scn-optimistic"><Td>Lạc quan</Td><Td right strong>{vnd(num(t.optimistic))}</Td></tr>
            {fp?.target ? <tr><Td>Chỉ tiêu kỳ</Td><Td right>{vnd(num(fp.target))}</Td></tr> : null}</tbody></table></div>)}
        <p className="mt-2 text-xs text-muted-foreground">Điều chỉnh có lý do và chụp snapshot dự báo ở <Link href="/co-hoi" className="text-primary hover:underline">trang Cơ hội</Link> (kiểu xem Dự báo).</p>
      </Section>
      {(r.forecast_accuracy ?? []).length ? <Section title="Độ chính xác dự báo (snapshot → kết quả thực)" testId="bi-accuracy"><div className={TBL}><table className="w-full text-sm"><thead><tr><Th>Snapshot</Th><Th right>Dự báo theo xác suất</Th><Th right>Thắng sau đó</Th></tr></thead><tbody className="divide-y">{(r.forecast_accuracy as Any[]).map((x) => <tr key={x.snapshot_id}><Td>{fmtDate(x.taken_on)} {x.label ?? ""}</Td><Td right>{vnd(num(x.predicted_weighted))}</Td><Td right>{vnd(num(x.closed_after))}</Td></tr>)}</tbody></table></div></Section> : null}
    </div>
  );
}
const can_forecast = () => true; // forecast_view tự kiểm quyền; lỗi quyền → không hiển thị

async function Customers({ period, from, to, fin }: { period: string; from: string | null; to: string | null; fin: boolean }) {
  const c = await biCustomers(period, from, to);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="bi-cust-tiles">{[["Khách hàng có doanh số", c.customers], ["Doanh số ký", vnd(num(c.total_bookings))], ["Top 5 chiếm", c.top5_share === null ? "—" : `${c.top5_share}%`], ["Khách mới / quay lại", `${c.new_customers} / ${c.repeat_customers}`]].map(([l, v]) => <div key={String(l)} className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{String(v)}</p></div>)}</div>
      <Section title="Top khách hàng theo doanh số ký" testId="bi-top-customers">{(c.top as Any[]).length === 0 ? <EmptyState title="Chưa có doanh số ký trong kỳ" /> : <div className={TBL}><table className="w-full text-sm"><thead><tr><Th>Khách hàng</Th><Th right>Doanh số ký</Th><Th right>Hợp đồng</Th><Th right>Đã nghiệm thu</Th>{fin ? <Th right>Công nợ</Th> : null}</tr></thead>
        <tbody className="divide-y">{(c.top as Any[]).map((x) => <tr key={x.id} data-testid="cust-row"><Td strong><Link href={`/tai-khoan/${x.id}`} className="text-primary hover:underline">{x.name}</Link></Td><Td right>{vnd(num(x.bookings))}</Td><Td right>{x.contracts}</Td><Td right>{vnd(num(x.accepted))}</Td>{fin ? <Td right>{vnd(num(x.receivable))}</Td> : null}</tr>)}</tbody></table></div>}</Section>
      <p className="text-xs text-muted-foreground">Khách mới = hợp đồng đầu tiên được kích hoạt trong kỳ; quay lại = đã có hợp đồng trước kỳ và có doanh số trong kỳ. Mức tập trung cao cho thấy rủi ro phụ thuộc vào ít khách hàng.</p>
    </div>
  );
}

async function People({ period, from, to }: { period: string; from: string | null; to: string | null }) {
  const r = await biPeople(period, from, to); const list = r.people as Any[];
  return (
    <Section title="Nhân viên kinh doanh" hint="Doanh số ký của các hợp đồng thuộc cơ hội do người đó phụ trách; chỉ tiêu cộng theo tháng nằm trong kỳ." testId="bi-people">
      {list.length === 0 ? <EmptyState title="Chưa có dữ liệu" /> : <div className={TBL}><table className="w-full text-sm"><thead><tr><Th>Nhân viên</Th><Th right>Doanh số ký</Th><Th right>Chỉ tiêu</Th><Th right>Đạt</Th><Th right>Thắng / thua</Th><Th right>Chu kỳ</Th><Th right>Pipeline</Th><Th right>Theo xác suất</Th></tr></thead>
        <tbody className="divide-y">{list.map((p) => <tr key={p.id} data-testid="people-row"><Td strong>{p.name}</Td><Td right>{vnd(num(p.bookings))}</Td><Td right>{num(p.target) ? vnd(num(p.target)) : "—"}</Td><Td right>{num(p.target) ? `${Math.round((num(p.bookings) / num(p.target)) * 100)}%` : "—"}</Td><Td right>{p.won} / {p.lost}</Td><Td right>{p.cycle_days ? `${p.cycle_days} ngày` : "—"}</Td><Td right>{vnd(num(p.pipeline))}</Td><Td right>{vnd(num(p.weighted))}</Td></tr>)}</tbody></table></div>}
    </Section>
  );
}

async function Products({ period, from, to }: { period: string; from: string | null; to: string | null }) {
  const r = await biProducts(period, from, to); const list = r.by_product as Any[];
  return (
    <div className="flex flex-col gap-4">
      <ChartCard title="Giá trị ký theo nhóm sản phẩm" empty={(r.by_category as Any[]).length === 0}><HBarChart label="Giá trị theo nhóm" format={compactVnd} data={(r.by_category as Any[]).map((x, i) => ({ label: x.name, value: num(x.value), color: PALETTE[i % PALETTE.length], sub: `${x.contracts} hợp đồng` }))} /></ChartCard>
      <Section title="Sản phẩm / dịch vụ" hint={r.cost_ok ? "Biên lợi nhuận = (trước thuế − giá vốn) ÷ trước thuế, chỉ khi dòng có giá vốn." : "Biên lợi nhuận chỉ hiển thị cho người có quyền xem giá vốn."} testId="bi-products">
        {list.length === 0 ? <EmptyState title="Chưa có hợp đồng kích hoạt trong kỳ" /> : <div className={TBL}><table className="w-full text-sm"><thead><tr><Th>Sản phẩm</Th><Th>Nhóm</Th><Th right>Số lượng</Th><Th right>Giá trị</Th><Th right>Hợp đồng</Th>{r.cost_ok ? <Th right>Biên LN</Th> : null}</tr></thead>
          <tbody className="divide-y">{list.map((x) => <tr key={`${x.category}-${x.name}`} data-testid="product-row"><Td strong>{x.name}</Td><Td>{x.category}</Td><Td right>{x.quantity}</Td><Td right>{vnd(num(x.value))}</Td><Td right>{x.contracts}</Td>{r.cost_ok ? <Td right>{x.margin_pct === null ? "Chưa có giá vốn" : `${x.margin_pct}%`}</Td> : null}</tr>)}</tbody></table></div>}</Section>
    </div>
  );
}

async function Production({ period, from, to }: { period: string; from: string | null; to: string | null }) {
  const r = await biProduction(period, from, to);
  const tiles: [string, string][] = [["Đơn bắt đầu thực hiện", String(r.started)], ["Đơn hoàn thành", String(r.completed)], ["Đúng hạn", r.on_time_rate === null ? "Chưa có đơn đến hạn đã nghiệm thu" : `${r.on_time_rate}% (${r.accepted_of_due}/${r.due_in_period} đơn đến hạn)`], ["Chu kỳ trung bình", r.cycle_days ? `${r.cycle_days} ngày` : "—"],
    ["Yêu cầu chỉnh sửa", `${r.revisions} (${r.chargeable_revisions} vượt cam kết)`], ["Chỉnh sửa / dòng đã bàn giao", r.revision_rate === null ? "—" : String(r.revision_rate)], ["Đang thực hiện", String(r.wip)], ["Quá hạn hiện tại", String(r.overdue_now)]];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="bi-prod-tiles">{tiles.map(([l, v]) => <div key={l} className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{v}</p></div>)}</div>
      <p className="text-xs text-muted-foreground">Đúng hạn = đơn có hạn giao trong kỳ và đã nghiệm thu, tính tỷ lệ nghiệm thu không muộn hơn hạn giao. Tải công việc theo người xem ở <Link href="/don-hang/tai-cong-viec" className="text-primary hover:underline">Tải công việc</Link>.</p>
    </div>
  );
}

async function Receivables() {
  const r = await biAr(); const b = r.buckets as Any[];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6" data-testid="bi-ar-buckets"><div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">Tổng công nợ</p><p className="mt-0.5 text-lg font-semibold tabular-nums" data-testid="ar-total">{vnd(num(r.total))}</p></div>
        {b.map((x) => <div key={x.key} className="rounded-xl border bg-card p-3" data-testid={`ar-${x.key}`}><p className="text-xs text-muted-foreground">{x.label}</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{vnd(num(x.amount))}</p><p className="text-xs text-muted-foreground">{x.count} mốc</p></div>)}</div>
      <Section title="Theo khách hàng" testId="bi-ar-customers">{(r.by_customer as Any[]).length === 0 ? <EmptyState title="Không có công nợ" description="Mọi mốc đã nghiệm thu đều đã được thanh toán." /> : <div className={TBL}><table className="w-full text-sm"><thead><tr><Th>Khách hàng</Th><Th right>Công nợ</Th><Th right>Nợ lâu nhất</Th><Th right>Số mốc</Th></tr></thead><tbody className="divide-y">{(r.by_customer as Any[]).map((x) => <tr key={x.id}><Td strong>{x.name}</Td><Td right>{vnd(num(x.amount))}</Td><Td right>{x.oldest_days > 0 ? `${x.oldest_days} ngày` : "Chưa đến hạn"}</Td><Td right>{x.items}</Td></tr>)}</tbody></table></div>}</Section>
      <p className="text-xs text-muted-foreground">{r.note}</p>
    </div>
  );
}

async function CashFlow() {
  const r = await biCashflow(13); const f = r.forecast as Any[];
  const sum = (k: string) => f.reduce((s, w) => s + num(w[k]), 0);
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info" data-testid="cf-defs"><strong>Có căn cứ</strong>: {r.definitions.evidenced} <strong>Theo lịch</strong>: {r.definitions.scheduled} <strong>Giả định</strong>: {r.definitions.assumed}</Alert>
      <div className="grid grid-cols-3 gap-3">{[["Có căn cứ", sum("evidenced"), "evidenced"], ["Theo lịch", sum("scheduled"), "scheduled"], ["Giả định", sum("assumed"), "assumed"]].map(([l, v, k]) => <div key={String(k)} className="rounded-xl border bg-card p-3" data-testid={`cf-total-${k}`}><p className="text-xs text-muted-foreground">{l} — 13 tuần</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{vnd(Number(v))}</p></div>)}</div>
      <ChartCard title="Dòng tiền dự kiến theo tuần" subtitle="Ba loại tách riêng, không cộng lẫn" empty={f.every((w) => !num(w.evidenced) && !num(w.scheduled) && !num(w.assumed))}>
        <ColumnChart label="Dòng tiền dự kiến theo tuần" labels={f.map((w) => `T${w.week + 1}`)} format={compactVnd} series={[{ name: "Có căn cứ", color: PALETTE[0]!, values: f.map((w) => num(w.evidenced)) }, { name: "Theo lịch", color: PALETTE[1]!, values: f.map((w) => num(w.scheduled)) }, { name: "Giả định", color: PALETTE[3]!, values: f.map((w) => num(w.assumed)) }]} /></ChartCard>
      <Section title="Đã thu 4 tuần gần nhất (phiếu thu đã xác nhận)" testId="cf-past"><ul className="flex flex-wrap gap-4 text-sm">{(r.past_received as Any[]).map((w) => <li key={w.week_start}><span className="text-muted-foreground">Tuần từ {fmtDate(w.week_start)}: </span><span className="font-medium tabular-nums">{vnd(num(w.amount))}</span></li>)}</ul></Section>
    </div>
  );
}

async function Builder({ sp }: { sp: SP }) {
  const sources = await biReportSources();
  const key = sources.some((s) => s.key === one(sp.nguon)) ? one(sp.nguon)! : sources[0]!.key;
  const src = sources.find((s) => s.key === key)!;
  const rawDims = [...arr(sp.chieu_), ...(one(sp.chieu) ?? "").split(",")].filter(Boolean);
  const dims = [...new Set(rawDims)].filter((x) => src.dims.some((d) => d.key === x)).slice(0, 2);
  const rawMeas = arr(sp.chiso_).length ? arr(sp.chiso_).map((v) => { const k = v.split(":")[0] ?? ""; return { key: k, agg: k === "count" ? "count" : one(sp[`agg_${k}`]) ?? "sum" }; }) : (one(sp.chiso) ?? "").split(",").filter(Boolean).map((x) => { const [k, a] = x.split(":"); return { key: k ?? "", agg: a ?? "sum" }; });
  const meas = rawMeas.filter((m) => (m.key === "count" || src.measures.some((x) => x.key === m.key)) && ["sum", "avg", "min", "max", "count"].includes(m.agg)).slice(0, 6);
  const filters: Record<string, string> = {}; if (one(sp.tu)) filters.from = one(sp.tu)!; if (one(sp.den)) filters.to = one(sp.den)!;
  for (const dm of src.dims) { const v = one(sp[`loc_${dm.key}`]); if (v) filters[`dim_${dm.key}`] = v; }
  const run = meas.length ? await biReportRun(key, dims, meas, filters).catch((e: Error) => ({ error: e.message })) : null;
  const err = run && "error" in run ? run.error : null; const res = run && !("error" in run) ? run : null;
  const exportQs = new URLSearchParams({ nguon: key, chieu: dims.join(","), chiso: meas.map((m) => `${m.key}:${m.agg}`).join(","), ...(one(sp.tu) ? { tu: one(sp.tu)! } : {}), ...(one(sp.den) ? { den: one(sp.den)! } : {}) });
  for (const dm of src.dims) { const v = one(sp[`loc_${dm.key}`]); if (v) exportQs.set(`loc_${dm.key}`, v); }
  return (
    <div className="flex flex-col gap-4" data-testid="bi-builder">
      <Alert tone="info">Trình tạo báo cáo chỉ cho chọn nguồn, chiều và chỉ số trong danh sách có sẵn (không nhập SQL). Số liệu lấy từ cùng hàm với danh sách / KPI và theo quyền xem của bạn; chỉ số giá vốn / tài chính chỉ hiện khi bạn có quyền.</Alert>
      <nav aria-label="Nguồn dữ liệu" className="flex flex-wrap gap-1" data-testid="builder-sources">{sources.map((s) => <Link key={s.key} href={`/bao-cao-ban-hang?tab=tao-bao-cao&nguon=${s.key}`} aria-current={s.key === key ? "page" : undefined} data-testid={`src-${s.key}`} className={cn("rounded-lg border px-3 py-1.5 text-sm", s.key === key ? "border-primary bg-primary-soft font-medium text-primary" : "bg-card hover:bg-muted")}>{s.label}</Link>)}</nav>
      <form action="/bao-cao-ban-hang" className="grid gap-4 rounded-xl border bg-card p-4 lg:grid-cols-3" data-testid="builder-form"><input type="hidden" name="tab" value="tao-bao-cao" /><input type="hidden" name="nguon" value={key} />
        <fieldset><legend className="text-sm font-semibold">Nhóm theo (tối đa 2)</legend><div className="mt-2 flex flex-col gap-1">{src.dims.map((dm) => <label key={dm.key} className="flex items-center gap-2 text-sm"><input type="checkbox" name="chieu_" value={dm.key} defaultChecked={dims.includes(dm.key)} className="size-4 accent-[var(--primary)]" />{dm.label}</label>)}</div></fieldset>
        <fieldset><legend className="text-sm font-semibold">Chỉ số</legend><div className="mt-2 flex flex-col gap-1"><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="chiso_" value="count:count" defaultChecked={meas.some((m) => m.key === "count")} className="size-4 accent-[var(--primary)]" />Số lượng bản ghi</label>
          {src.measures.map((m) => <div key={m.key} className="flex items-center gap-2 text-sm"><label className="flex flex-1 items-center gap-2"><input type="checkbox" name="chiso_" value={`${m.key}:`} defaultChecked={meas.some((x) => x.key === m.key)} className="size-4 accent-[var(--primary)]" data-measure={m.key} />{m.label}</label>
            <select name={`agg_${m.key}`} defaultValue={meas.find((x) => x.key === m.key)?.agg ?? "sum"} aria-label={`Phép tính — ${m.label}`} className="h-8 rounded border bg-background px-1 text-xs"><option value="sum">Tổng</option><option value="avg">Trung bình</option><option value="min">Nhỏ nhất</option><option value="max">Lớn nhất</option></select></div>)}</div></fieldset>
        <fieldset><legend className="text-sm font-semibold">Lọc</legend><div className="mt-2 grid gap-2"><label className="text-sm">{src.date_label} từ<input type="date" name="tu" defaultValue={one(sp.tu) ?? ""} className="ml-2 h-9 rounded-lg border bg-background px-2" /></label><label className="text-sm">{src.date_label} đến<input type="date" name="den" defaultValue={one(sp.den) ?? ""} className="ml-2 h-9 rounded-lg border bg-background px-2" /></label>
          {src.dims.filter((dm) => !dm.key.endsWith("_month")).slice(0, 3).map((dm) => <label key={dm.key} className="text-sm">{dm.label} =<input name={`loc_${dm.key}`} defaultValue={one(sp[`loc_${dm.key}`]) ?? ""} className="ml-2 h-9 w-40 rounded-lg border bg-background px-2" /></label>)}</div></fieldset>
        <div className="lg:col-span-3"><button className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="builder-run">Chạy báo cáo</button></div>
      </form>
      {err ? <Alert tone="error" data-testid="builder-error">{err}</Alert> : null}
      {res ? <Section title={`Kết quả — ${res.source_label}`} hint={res.truncated ? "Kết quả bị cắt ở 200 dòng." : `${res.rows.length} dòng`} testId="builder-result">
        <div className="mb-2 flex flex-wrap gap-2"><a href={`/bao-cao-ban-hang/xuat?${exportQs}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted" data-testid="builder-csv"><Download className="size-3.5" aria-hidden />CSV</a><a href={`/bao-cao-ban-hang/xuat?${exportQs}&dinhdang=xlsx`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted" data-testid="builder-xlsx"><FileSpreadsheet className="size-3.5" aria-hidden />Excel</a></div>
        {res.rows.length === 0 ? <EmptyState title="Không có dữ liệu khớp" /> : <div className={TBL}><table className="w-full text-sm" data-testid="builder-table"><thead><tr>{res.columns.map((c) => <Th key={c.key + c.label} right={c.type === "measure"}>{c.label}</Th>)}</tr></thead>
          <tbody className="divide-y">{res.rows.map((row, i) => <tr key={i} data-testid="builder-row">{res.columns.map((c, j) => { const v = row[c.type === "dim" ? `d${res.columns.slice(0, j + 1).filter((x) => x.type === "dim").length}` : `m${res.columns.slice(0, j + 1).filter((x) => x.type === "measure").length - 1}`]; return <Td key={j} right={c.type === "measure"}>{c.type === "measure" ? (v === null || v === undefined ? "—" : new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(Number(v))) : String(v ?? "—")}</Td>; })}</tr>)}</tbody></table></div>}
      </Section> : meas.length === 0 ? <p className="text-sm text-muted-foreground">Chọn ít nhất một chỉ số rồi bấm “Chạy báo cáo”.</p> : null}
    </div>
  );
}
