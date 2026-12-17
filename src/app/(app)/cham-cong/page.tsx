import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck2, CalendarX2, Clock3, LogIn, LogOut, Timer, UserCheck, Wifi } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadLookups, type Row } from "@/lib/entities";
import { formatDate } from "@/lib/dates";
import { shiftMonth, monthRange } from "@/lib/pipeline";
import { ATTENDANCE, badge, opts } from "@/lib/status-maps";
import { PageHeader, StatCard } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Disclosure } from "@/components/disclosure";
import { DataTable } from "@/components/data-table";
import { RpcButton } from "@/components/rpc-button";
import { RpcForm } from "@/components/rpc-form";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Chấm công" };

/** Ký hiệu ngắn dùng trong lịch và bảng chấm công (giống bảng chấm công giấy). */
const CODE: Record<string, string> = { present: "X", half: "½", leave_paid: "P", leave_unpaid: "KL", absent: "V", holiday: "L" };
const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

const credit = (s: unknown) => (s === "present" || s === "leave_paid" || s === "holiday" ? 1 : s === "half" ? 0.5 : 0);
const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".", ","));
const fmtHours = (h: number) => {
  if (h <= 0) return "—";
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ""}`;
};
const hoursOf = (r: Row | undefined) =>
  r?.check_in && r?.check_out ? Math.max(0, (Date.parse(r.check_out as string) - Date.parse(r.check_in as string)) / 3_600_000) : 0;
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

export default async function AttendancePage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  const month = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : ctx.today.slice(0, 7);
  const { from, to } = monthRange(month);
  const supabase = await createSupabaseServerClient();
  const manage = can(ctx, "payroll.manage");
  const view = can(ctx, "payroll.view");
  const [{ data }, L, locked, wifiCfgRes, overnightRes, pendingRoutersRes] = await Promise.all([
    supabase.from("attendance_records").select("*").gte("work_date", from).lte("work_date", to).order("work_date", { ascending: false }),
    loadLookups(["people"]),
    supabase.from("payroll_periods").select("status").eq("year", Number(month.slice(0, 4))).eq("month", Number(month.slice(5))).maybeSingle(),
    view
      ? supabase.from("wifi_attendance_config").select("enabled, block_overnight, last_sync_at").eq("org_id", ctx.org_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("staff_wifi_devices")
      .select("user_id, mac_address, device_label, overnight_seen_at")
      .eq("org_id", ctx.org_id)
      .eq("is_active", true)
      .eq("overnight_seen_date", ctx.today),
    view
      ? supabase.from("wifi_office_routers").select("gateway_mac").eq("org_id", ctx.org_id).eq("status", "pending")
      : Promise.resolve({ data: [], error: null }),
  ]);
  const wifiEnabled = Boolean(!wifiCfgRes.error && wifiCfgRes.data?.enabled);
  const pendingRoutersCount = pendingRoutersRes.error ? 0 : (pendingRoutersRes.data ?? []).length;
  const overnightDevices = overnightRes.error ? [] : ((overnightRes.data ?? []) as Row[]);
  const myOvernight = overnightDevices.find((d) => d.user_id === ctx.user_id);
  const peopleMap = new Map(L.people ?? []);
  const overnightNames = Array.from(
    new Set(overnightDevices.map((d) => peopleMap.get(String(d.user_id)) ?? "Nhân viên")),
  );
  const rows = (data ?? []) as Row[];
  const mine = rows.filter((r) => r.user_id === ctx.user_id);
  const today = rows.find((r) => r.user_id === ctx.user_id && r.work_date === ctx.today);
  const rev = ["/cham-cong", "/luong"];
  const lockedP = locked.data && locked.data.status !== "draft";

  // Giờ:phút theo múi giờ công ty (trước đây cắt chuỗi ngày-giờ nên hiện nhầm "/2026").
  const clockFmt = new Intl.DateTimeFormat("vi-VN", { timeZone: ctx.timezone, hour: "2-digit", minute: "2-digit", hour12: false });
  const clock = (v: unknown) => (v ? clockFmt.format(new Date(v as string)) : "—");

  // Các ngày trong tháng; "ngày làm việc đã qua" = T2–T6 tính đến hôm nay.
  const days: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const isWeekend = (d: string) => weekday(d) === 0 || weekday(d) === 6;
  const pastWorkdays = days.filter((d) => d <= ctx.today && !isWeekend(d));
  const allWorkdays = days.filter((d) => !isWeekend(d)).length;

  const summarize = (list: Row[]) => {
    const byDate = new Set(list.map((r) => r.work_date as string));
    const count = (s: string) => list.filter((r) => r.status === s).length;
    return {
      credit: list.reduce((s, r) => s + credit(r.status), 0),
      present: count("present"), half: count("half"), leavePaid: count("leave_paid"), leaveUnpaid: count("leave_unpaid"), absent: count("absent"), holiday: count("holiday"),
      hours: list.reduce((s, r) => s + hoursOf(r), 0),
      missing: pastWorkdays.filter((d) => !byDate.has(d)).length,
    };
  };
  const me = summarize(mine);
  const mineByDate = new Map(mine.map((r) => [r.work_date as string, r]));
  const perUser = new Map<string, Row[]>();
  for (const r of rows) perUser.set(r.user_id as string, [...(perUser.get(r.user_id as string) ?? []), r]);

  const todayState = !today?.check_in ? { text: "Chưa chấm công vào", cls: "bg-amber-50 text-amber-800 ring-amber-300" }
    : !today.check_out ? { text: `Đang làm việc · từ ${clock(today.check_in)}`, cls: "bg-sky-50 text-sky-800 ring-sky-300" }
    : { text: "Đã hoàn thành ngày công", cls: "bg-emerald-50 text-emerald-800 ring-emerald-300" };
  const wdToday = weekday(ctx.today);

  const legend = (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {Object.entries(ATTENDANCE).map(([k, [label, cls]]) => (
        <span key={k} className="inline-flex items-center gap-1.5"><span className={cn("grid h-5 min-w-5 place-items-center rounded px-1 text-[10px] font-bold ring-1 ring-inset", cls)}>{CODE[k]}</span>{label}</span>
      ))}
      <span className="inline-flex items-center gap-1.5"><span className="grid h-5 min-w-5 place-items-center rounded px-1 text-[10px] font-bold text-destructive ring-1 ring-inset ring-destructive/40">?</span>Ngày làm việc chưa chấm</span>
    </div>
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <PageHeader
        title="Chấm công"
        description="Chấm công vào / ra mỗi ngày (hỗ trợ tự động theo Wi-Fi văn phòng). Nhân sự có thể điều chỉnh công khi kỳ lương còn ở trạng thái nháp."
        actions={
          view ? (
            <Link
              href="/cham-cong/wifi"
              className="inline-flex h-10 items-center gap-2 rounded-[0.8rem] px-3.5 text-sm font-medium text-foreground [background:var(--raised-background)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)]"
            >
              <Wifi className={cn("size-4", wifiEnabled ? "text-emerald-600" : "text-muted-foreground")} aria-hidden />
              Wi-Fi tự động
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  wifiEnabled ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-300" : "bg-muted text-muted-foreground",
                )}
              >
                {wifiEnabled ? "Đang bật" : "Chưa bật"}
              </span>
            </Link>
          ) : undefined
        }
      />

      {view && pendingRoutersCount > 0 ? (
        <Alert tone="info">
          <strong>Có {pendingRoutersCount} văn phòng / Router Wi-Fi mới đang chờ duyệt:</strong>{" "}
          Agent vừa quét vị trí GPS &amp; mã Router gửi về.{" "}
          <Link href="/cham-cong/wifi" className="font-semibold underline">
            Xem bản đồ &amp; duyệt văn phòng ngay
          </Link>
        </Alert>
      ) : null}

      {view && overnightNames.length > 0 ? (
        <Alert tone="warning">
          <strong>Cảnh báo thiết bị ở lại văn phòng qua đêm ({overnightNames.length} nhân sự):</strong>{" "}
          {overnightNames.join(", ")} có điện thoại vẫn kết nối Wi-Fi trong khung 01:00–05:30 hôm nay nên hệ thống đã tạm chặn tự ghi giờ vào (nghi để quên máy hoặc ở lại văn phòng).{" "}
          <Link href="/cham-cong/wifi" className="font-semibold underline">
            Xem chi tiết / Bỏ chặn
          </Link>
        </Alert>
      ) : null}

      {myOvernight && !today?.check_in ? (
        <Alert tone="info">
          Điện thoại của bạn có mặt ở Wi-Fi văn phòng xuyên đêm lúc <strong>{clock(myOvernight.overnight_seen_at)}</strong> nên hệ thống tạm không tự ghi giờ vào. Nếu hôm nay bạn làm việc, chỉ cần bấm <strong>Chấm công vào</strong> bên dưới (giờ ra cuối ngày vẫn tự ghi bình thường).
        </Alert>
      ) : null}

      {/* Hôm nay */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center gap-3">
          <CardTitle>Hôm nay · {wdToday === 0 ? "Chủ nhật" : `Thứ ${wdToday + 1}`}, {formatDate(ctx.today)}</CardTitle>
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset", todayState.cls)} data-testid="today-state">{todayState.text}</span>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {[
              { label: "Giờ vào", value: clock(today?.check_in), icon: <LogIn /> },
              { label: "Giờ ra", value: clock(today?.check_out), icon: <LogOut /> },
              { label: "Thời gian làm", value: today?.check_in && !today.check_out ? "Đang tính…" : fmtHours(hoursOf(today)), icon: <Timer /> },
            ].map((t) => (
              <div key={t.label} className="flex min-w-0 flex-col gap-1 rounded-xl px-3 py-2.5 [background:var(--recessed-background)] shadow-[var(--inset-shadow)]">
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground [&_svg]:size-3.5">{t.icon}{t.label}</span>
                <span className="truncate text-lg font-semibold tabular-nums sm:text-xl">{t.value}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <RpcButton rpc="check_in" args={{}} label={today?.check_in ? `Đã vào lúc ${clock(today.check_in)}` : "Chấm công vào"} variant={today?.check_in ? "outline" : "default"} size="default" icon={<LogIn aria-hidden />} revalidate={rev} />
            <RpcButton rpc="check_out" args={{}} label={today?.check_out ? `Đã ra lúc ${clock(today.check_out)}` : "Chấm công ra"} variant={today?.check_in && !today.check_out ? "default" : "outline"} size="default" icon={<LogOut aria-hidden />} revalidate={rev} />
            {today?.status && today.status !== "present" ? <span className="text-sm text-muted-foreground">Trạng thái hôm nay: {badge(ATTENDANCE, today.status)}</span> : null}
          </div>
        </CardContent>
      </Card>

      {/* Chọn tháng */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Link className="rounded-lg border bg-card px-3 py-1.5 hover:bg-muted" href={`/cham-cong?m=${shiftMonth(month, -1)}`}>← Tháng trước</Link>
        <strong>Tháng {month.slice(5)}/{month.slice(0, 4)}</strong>
        <Link className="rounded-lg border bg-card px-3 py-1.5 hover:bg-muted" href={`/cham-cong?m=${shiftMonth(month, 1)}`}>Tháng sau →</Link>
        {month !== ctx.today.slice(0, 7) ? <Link className="rounded-lg px-3 py-1.5 text-primary hover:bg-muted" href="/cham-cong">Về tháng này</Link> : null}
        {lockedP ? <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs text-amber-800 ring-1 ring-amber-300">Kỳ lương đã khóa</span> : null}
      </div>

      {/* Chỉ số của tôi */}
      <section aria-label="Chỉ số chấm công của tôi" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Công của tôi" value={fmtNum(me.credit)} hint={`Tháng có ${allWorkdays} ngày làm việc (T2–T6)`} icon={<CalendarCheck2 />} tone="green" />
        <StatCard label="Ngày đi làm" value={me.present + me.half} hint={me.half ? `Trong đó ${me.half} nửa ngày` : "Tính cả ngày làm"} icon={<UserCheck />} tone="sky" />
        <StatCard label="Nghỉ / vắng" value={me.leavePaid + me.leaveUnpaid + me.absent} hint={`Phép ${me.leavePaid} · Không lương ${me.leaveUnpaid} · Vắng ${me.absent}`} icon={<CalendarX2 />} tone="orange" />
        <StatCard label="Tổng giờ làm" value={fmtHours(me.hours)} hint="Tính từ giờ vào – giờ ra" icon={<Clock3 />} tone="violet" />
        <StatCard label="Ngày chưa chấm" value={me.missing} hint="T2–T6 đã qua chưa có bản ghi" icon={<Timer />} tone={me.missing ? "amber" : "slate"} />
      </section>

      {/* Lịch tháng của tôi */}
      <Card>
        <CardHeader><CardTitle>Lịch chấm công của tôi</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-muted-foreground sm:gap-2 sm:text-xs">
            {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((w) => <div key={w}>{w}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1 sm:gap-2" data-testid="attendance-calendar">
            {Array.from({ length: (weekday(from) + 6) % 7 }, (_, i) => <div key={`e${i}`} />)}
            {days.map((d) => {
              const r = mineByDate.get(d);
              const weekend = isWeekend(d);
              const missing = !r && !weekend && d <= ctx.today;
              return (
                <div key={d} title={r ? `${formatDate(d)} · ${ATTENDANCE[String(r.status)]?.[0] ?? r.status}${r.note ? ` · ${r.note}` : ""}` : formatDate(d)}
                  className={cn("flex min-h-14 min-w-0 flex-col gap-0.5 rounded-lg p-1 text-left sm:min-h-20 sm:p-2", weekend ? "bg-muted/40" : "[background:var(--recessed-background)] shadow-[var(--inset-shadow)]", d === ctx.today && "ring-2 ring-primary")}>
                  <div className="flex items-center justify-between gap-1">
                    <span className={cn("text-xs font-semibold tabular-nums", weekend && "text-muted-foreground")}>{Number(d.slice(8))}</span>
                    {r ? <span className={cn("rounded px-1 text-[10px] font-bold ring-1 ring-inset", ATTENDANCE[String(r.status)]?.[1])}>{CODE[String(r.status)] ?? "?"}</span>
                      : missing ? <span className="rounded px-1 text-[10px] font-bold text-destructive ring-1 ring-inset ring-destructive/40">?</span> : null}
                  </div>
                  {r?.check_in ? <span className="hidden text-[11px] leading-tight text-muted-foreground tabular-nums sm:block">{clock(r.check_in)}–{r.check_out ? clock(r.check_out) : "…"}</span> : null}
                  {r?.check_in && r.check_out ? <span className="hidden text-[11px] leading-tight font-medium tabular-nums sm:block">{fmtHours(hoursOf(r))}</span> : null}
                </div>
              );
            })}
          </div>
          {legend}
        </CardContent>
      </Card>

      {/* Chi tiết từng ngày */}
      <section aria-labelledby="att-detail" className="flex flex-col gap-2">
        <h2 id="att-detail" className="text-lg font-semibold tracking-tight">Chi tiết từng ngày</h2>
        <DataTable rows={mine as (Row & { id: string })[]} testId="attendance-mine" empty={<p className="text-sm text-muted-foreground">Chưa có bản ghi chấm công trong tháng này.</p>}
          cols={[
            { label: "Ngày", cell: (r) => <span className="whitespace-nowrap tabular-nums"><span className="mr-1.5 inline-block w-6 text-muted-foreground">{WEEKDAY[weekday(r.work_date as string)]}</span>{formatDate(r.work_date as string)}</span> },
            { label: "Trạng thái", cell: (r) => badge(ATTENDANCE, r.status) },
            { label: "Giờ vào", cell: (r) => <span className="tabular-nums">{clock(r.check_in)}</span> },
            { label: "Giờ ra", cell: (r) => <span className="tabular-nums">{clock(r.check_out)}</span> },
            { label: "Số giờ", cell: (r) => <span className="whitespace-nowrap tabular-nums">{r.check_in && !r.check_out ? "Chưa ra" : fmtHours(hoursOf(r))}</span> },
            { label: "Công", cell: (r) => fmtNum(credit(r.status)), className: "text-right" },
            { label: "Ghi chú", cell: (r) => String(r.note ?? "—"), className: "hidden sm:table-cell" },
          ]} />
      </section>

      {view ? (
        <Card>
          <CardHeader><CardTitle>Tổng hợp công toàn công ty</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-5">
            <DataTable rows={(L.people ?? []).map(([id, name]) => ({ id, name, s: summarize(perUser.get(id) ?? []) }))} testId="attendance-summary"
              cols={[
                { label: "Nhân viên", cell: (r) => <span className="font-medium">{r.name}</span> },
                { label: "Công", cell: (r) => <strong className="tabular-nums">{fmtNum(r.s.credit)}</strong>, className: "text-right" },
                { label: "Đi làm", cell: (r) => r.s.present, className: "text-right hidden md:table-cell" },
                { label: "Nửa ngày", cell: (r) => r.s.half, className: "text-right hidden md:table-cell" },
                { label: "Nghỉ phép", cell: (r) => r.s.leavePaid, className: "text-right hidden md:table-cell" },
                { label: "Nghỉ KL", cell: (r) => r.s.leaveUnpaid, className: "text-right hidden lg:table-cell" },
                { label: "Vắng", cell: (r) => r.s.absent, className: "text-right hidden sm:table-cell" },
                { label: "Nghỉ lễ", cell: (r) => r.s.holiday, className: "text-right hidden lg:table-cell" },
                { label: "Chưa chấm", cell: (r) => <span className={cn("tabular-nums", r.s.missing > 0 && "font-semibold text-destructive")}>{r.s.missing}</span>, className: "text-right" },
                { label: "Tổng giờ", cell: (r) => <span className="whitespace-nowrap tabular-nums">{fmtHours(r.s.hours)}</span>, className: "text-right hidden sm:table-cell" },
                ...(manage && !lockedP ? [{ label: "", cell: (r: { id: string }) => <RpcButton rpc="fill_attendance" args={{ p_user: r.id, p_from: from, p_to: to < ctx.today ? to : ctx.today }} label="Điền đủ công T2–T6" variant="ghost" confirm="Điền công đi làm cho các ngày T2–T6 còn trống (đến hôm nay)?" revalidate={rev} /> }] : []),
              ]} />

            {/* Bảng chấm công theo ngày */}
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">Bảng chấm công chi tiết theo ngày</h3>
              <div className="overflow-x-auto rounded-2xl [background:var(--raised-background)] shadow-[var(--shadow-card)]" data-testid="attendance-grid">
                <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-10 min-w-40 bg-card px-3 py-2 text-left font-semibold">Nhân viên</th>
                      {days.map((d) => (
                        <th key={d} className={cn("w-8 px-0.5 py-1.5 text-center font-medium", isWeekend(d) && "bg-muted/50 text-muted-foreground", d === ctx.today && "text-primary")}>
                          <div className="tabular-nums">{Number(d.slice(8))}</div><div className="text-[10px] font-normal text-muted-foreground">{WEEKDAY[weekday(d)]}</div>
                        </th>
                      ))}
                      <th className="px-3 py-2 text-right font-semibold">Công</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(L.people ?? []).map(([id, name]) => {
                      const list = perUser.get(id) ?? [];
                      const map = new Map(list.map((r) => [r.work_date as string, r]));
                      return (
                        <tr key={id}>
                          <td className="sticky left-0 z-10 max-w-48 truncate border-t bg-card px-3 py-1.5 font-medium">{name}</td>
                          {days.map((d) => {
                            const r = map.get(d);
                            const missing = !r && !isWeekend(d) && d <= ctx.today;
                            return (
                              <td key={d} className={cn("border-t px-0.5 py-1 text-center", isWeekend(d) && "bg-muted/50")}
                                title={r ? `${name} · ${formatDate(d)} · ${ATTENDANCE[String(r.status)]?.[0] ?? r.status}${r.check_in ? ` · ${clock(r.check_in)}–${clock(r.check_out)}` : ""}${r.note ? ` · ${r.note}` : ""}` : undefined}>
                                {r ? <span className={cn("inline-grid h-6 min-w-6 place-items-center rounded px-0.5 text-[10px] font-bold ring-1 ring-inset", ATTENDANCE[String(r.status)]?.[1])}>{CODE[String(r.status)] ?? "?"}</span>
                                  : missing ? <span className="text-[10px] font-bold text-destructive/70">?</span> : <span className="text-muted-foreground/40">·</span>}
                              </td>
                            );
                          })}
                          <td className="border-t px-3 py-1.5 text-right font-semibold tabular-nums">{fmtNum(list.reduce((s, r) => s + credit(r.status), 0))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {legend}
            </div>

            {manage && !lockedP ? (
              <Disclosure summary="Điều chỉnh công một ngày">
                <RpcForm rpc="set_attendance" submitLabel="Lưu" revalidate={rev} columns={3} resetOnSuccess
                  fields={[{ name: "p_user", label: "Nhân viên", type: "select", as: "uuid", required: true, options: L.people ?? [] }, { name: "p_date", label: "Ngày", type: "date", required: true, defaultValue: ctx.today },
                    { name: "p_status", label: "Trạng thái", type: "select", required: true, defaultValue: "present", options: opts(ATTENDANCE) }, { name: "p_note", label: "Ghi chú", wide: true }]} />
              </Disclosure>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
