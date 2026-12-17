import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPeople, getVideos } from "@/lib/queries";
import { contentStatus, csvCell, monthRange } from "@/lib/pipeline";
import { HANDOVER, ITEM_KINDS, ITEM_STATUS, STAGE } from "@/lib/labels";
import { formatDate } from "@/lib/dates";
import {
  buildDailyExcelWorkbook,
  buildExcelWorkbook,
  excelFileResponse,
  type ExcelColumnSpec,
} from "@/lib/python-excel";

export const runtime = "nodejs";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Xuất báo cáo theo ngày (?ngay=YYYY-MM-DD), khoảng ngày (?tu=&den=) hoặc theo tháng (?thang=YYYY-MM)
// ra CSV (UTF-8 có BOM) hoặc Excel (Python + XlsxWriter; hỗ trợ ?theongay=1 để chia mỗi ngày 1 tab).
export async function GET(req: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse("Chưa đăng nhập", { status: 401 });

  const sp = req.nextUrl.searchParams;
  const day = sp.get("ngay") ?? "";
  const fromParam = sp.get("tu") ?? "";
  const toParam = sp.get("den") ?? "";
  const month = sp.get("thang") ?? "";

  let range: { from: string; to: string };
  let periodLabel: string;
  let fileStamp: string;

  if (DAY_RE.test(day)) {
    range = { from: day, to: day };
    periodLabel = `NGÀY ${formatDate(day)}`;
    fileStamp = day;
  } else if (DAY_RE.test(fromParam) && DAY_RE.test(toParam) && fromParam <= toParam) {
    range = { from: fromParam, to: toParam };
    periodLabel = `TỪ ${formatDate(fromParam)} ĐẾN ${formatDate(toParam)}`;
    fileStamp = `${fromParam}_${toParam}`;
  } else if (/^\d{4}-\d{2}$/.test(month)) {
    range = monthRange(month);
    periodLabel = `THÁNG ${month.slice(5)}/${month.slice(0, 4)}`;
    fileStamp = month;
  } else {
    return new NextResponse("Ngày hoặc tháng không hợp lệ", { status: 400 });
  }

  const [videos, people] = await Promise.all([getVideos(range), getPeople()]);
  const name = new Map(people.map((p) => [p.id, p.full_name]));
  const header = ["STT", "Ngày báo cáo", "Mã dự án", "Tên dự án / video", "Content phụ trách", "Nguồn thật", "Video AI", "Kịch bản / VO", "Sơ đồ dựng",
    "Link tài nguyên", "Trạng thái Content", "Ghi chú Content", "Editor tiếp nhận", "Xác nhận bàn giao", "Ngày xác nhận", "Ghi chú Edit bổ sung/ thêm bớt",
    "Giai đoạn", "Tiến độ dựng (%)", "Link bản dựng", "Số lần bổ sung", "Số lần sửa", "Hạn đăng", "Ngày đăng", "Link video đã đăng"];
  const rows = videos.map((v, i) => [
    i + 1, formatDate(v.report_date), v.code, v.title, name.get(v.content_owner_id ?? "") ?? "",
    ...ITEM_KINDS.map((k) => ITEM_STATUS[v.items[k]].label),
    v.resource_url ?? "", contentStatus(v.stage), v.content_note ?? "", name.get(v.editor_id ?? "") ?? "",
    v.handover_status ? HANDOVER[v.handover_status].label : "", v.handover_confirmed_at ? formatDate(v.handover_confirmed_at) : "", v.editor_note ?? "",
    STAGE[v.stage].label, v.edit_progress, v.draft_url ?? "", v.supplement_count, v.revision_count,
    v.due_date ? formatDate(v.due_date) : "", v.published_at ? formatDate(v.published_at) : "", v.published_url ?? "",
  ]);

  if (sp.get("dinhdang") === "xlsx") {
    const columns: ExcelColumnSpec[] = [
      { label: "STT", type: "number", group: "1. THÔNG TIN DỰ ÁN" },
      { label: "Ngày báo cáo", type: "date", group: "1. THÔNG TIN DỰ ÁN" },
      { label: "Mã dự án", type: "text", group: "1. THÔNG TIN DỰ ÁN" },
      { label: "Tên dự án / video", type: "text", group: "1. THÔNG TIN DỰ ÁN" },
      { label: "Content phụ trách", type: "text", group: "1. THÔNG TIN DỰ ÁN" },
      ...ITEM_KINDS.map((k) => ({ label: header[5 + ITEM_KINDS.indexOf(k)]!, type: "text" as const, group: "2. GIAI ĐOẠN CONTENT" })),
      { label: "Link tài nguyên", type: "text", group: "2. GIAI ĐOẠN CONTENT" },
      { label: "Trạng thái Content", type: "text", group: "2. GIAI ĐOẠN CONTENT" },
      { label: "Ghi chú Content", type: "text", group: "2. GIAI ĐOẠN CONTENT" },
      { label: "Editor tiếp nhận", type: "text", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
      { label: "Xác nhận bàn giao", type: "text", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
      { label: "Ngày xác nhận", type: "date", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
      { label: "Ghi chú Edit bổ sung/ thêm bớt", type: "text", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
      { label: "Giai đoạn", type: "text", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
      { label: "Tiến độ dựng (%)", type: "pct", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
      { label: "Link bản dựng", type: "text", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
      { label: "Số lần bổ sung", type: "number", sum: true, group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
      { label: "Số lần sửa", type: "number", sum: true, group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
      { label: "Hạn đăng", type: "date", group: "4. PHÁT HÀNH" },
      { label: "Ngày đăng", type: "date", group: "4. PHÁT HÀNH" },
      { label: "Link video đã đăng", type: "text", group: "4. PHÁT HÀNH" },
    ];

    if (sp.get("theongay") === "1") {
      const buf = await buildDailyExcelWorkbook({
        title: `HANA MEDIA — BÁO CÁO CONTENT (${periodLabel})`,
        subtitlePrefix: periodLabel,
        columns,
        items: videos.map((v, i) => ({ dayIso: v.report_date, row: rows[i]! })),
      });
      return excelFileResponse(buf, `bao-cao-content-theo-ngay-${fileStamp}.xlsx`);
    }

    const buf = await buildExcelWorkbook({
      mode: "report",
      sheet: `Báo cáo ${fileStamp}`.slice(0, 31),
      title: `HANA MEDIA — BÁO CÁO CONTENT ${periodLabel}`,
      subtitle: `${rows.length} video`,
      columns,
      rows,
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
    });
    return excelFileResponse(buf, `bao-cao-content-${fileStamp}.xlsx`);
  }

  const csv = "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="bao-cao-content-${fileStamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
