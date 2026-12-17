import { execFileSync } from "node:child_process";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseCrmFile, TEMPLATES } from "@/lib/crm-import";
import { buildDailyExcelWorkbook, buildExcelWorkbook } from "@/lib/python-excel";

function zipEntries(buf: Buffer): string[] {
  const out = execFileSync(
    "python3",
    ["-c", "import sys, zipfile, io; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print('\\n'.join(z.namelist()))"],
    { input: buf, encoding: "utf8" },
  );
  return out.trim().split(/\r?\n/);
}

describe("xuất bảng Excel bằng Python + XlsxWriter", () => {
  it("tạo Dashboard 5 thẻ KPI + 4 biểu đồ và bảng chi tiết 2 tầng nhóm cột theo đúng mẫu", async () => {
    const buf = await buildExcelWorkbook({
      mode: "report",
      sheet: "Báo cáo Content",
      title: "BÁO CÁO TIẾN ĐỘ SẢN XUẤT CONTENT & DỰNG VIDEO",
      subtitle: "Kỳ báo cáo: Tháng 12/2026 · Cập nhật: 17/12/2026",
      columns: [
        { label: "STT", type: "number", group: "1. THÔNG TIN DỰ ÁN" },
        { label: "Mã dự án", type: "text", group: "1. THÔNG TIN DỰ ÁN" },
        { label: "Tên dự án / video", type: "text", group: "1. THÔNG TIN DỰ ÁN" },
        { label: "Content phụ trách", type: "text", group: "1. THÔNG TIN DỰ ÁN" },
        { label: "Nguồn thật", type: "text", group: "2. GIAI ĐOẠN CONTENT" },
        { label: "Video AI", type: "text", group: "2. GIAI ĐOẠN CONTENT" },
        { label: "Kịch bản / VO", type: "text", group: "2. GIAI ĐOẠN CONTENT" },
        { label: "Sơ đồ dựng", type: "text", group: "2. GIAI ĐOẠN CONTENT" },
        { label: "Link tài nguyên", type: "text", group: "2. GIAI ĐOẠN CONTENT" },
        { label: "Editor tiếp nhận", type: "text", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
        { label: "Giai đoạn", type: "badge", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
        { label: "Tiến độ dựng (%)", type: "pct", group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
        { label: "Số lần sửa", type: "number", sum: true, group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
        { label: "Số lần bổ sung", type: "number", sum: true, group: "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)" },
        { label: "Hạn đăng", type: "date", group: "4. PHÁT HÀNH" },
      ],
      rows: [
        [1, "D0076", "=CMD|calc", "Trọng Hiếu", "Hoàn thành", "Hoàn thành", "Hoàn thành", "Hoàn thành", "https://drive.google.com/drive/1", "Trọng Hiếu", "Chờ duyệt", 100, 0, 1, "19/12/2026"],
        [2, "D0075", "Video thử nghiệm", "Thu Trang", "Hoàn thành", "Đang làm", "Hoàn thành", "Chưa làm", "https://youtube.com/watch?v=1", "Minh Anh", "Đã đăng", 85, 2, 0, "16/12/2026"],
      ],
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
      strictPython: true,
    });

    expect(buf.subarray(0, 2).toString("ascii")).toBe("PK");

    // Có đủ 4 biểu đồ trên tab Tổng quan (Doughnut, Bar, Column nhân sự, 100% Stacked Bar)
    const entries = zipEntries(buf);
    const chartFiles = entries.filter((e) => e.startsWith("xl/charts/chart"));
    expect(chartFiles.length).toBeGreaterThanOrEqual(4);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);

    const dash = wb.getWorksheet("Tổng quan & Biểu đồ");
    expect(dash).toBeDefined();
    expect(dash!.getCell("A1").value).toBe("BÁO CÁO TIẾN ĐỘ SẢN XUẤT CONTENT & DỰNG VIDEO");
    // 5 KPI cards tại dòng 5 (row 5): A5, D5, G5, J5, M5 — có cả công thức lẫn giá trị tính sẵn (result)
    const kpiTotal = dash!.getCell("A5").value as { formula?: string; result?: number };
    expect(kpiTotal?.formula).toContain("COUNTA('Báo cáo Content'!");
    expect(kpiTotal?.result).toBe(2);
    expect((dash!.getCell("D5").value as { formula?: string; result?: number })?.formula).toContain("COUNTIF('Báo cáo Content'!");
    expect((dash!.getCell("D5").value as { result?: number })?.result).toBe(1);
    expect((dash!.getCell("G5").value as { formula?: string; result?: number })?.formula).toContain("COUNTIF('Báo cáo Content'!");
    expect((dash!.getCell("G5").value as { result?: number })?.result).toBe(1);
    expect((dash!.getCell("J5").value as { formula?: string; result?: number })?.formula).toContain("AVERAGE('Báo cáo Content'!");
    expect((dash!.getCell("J5").value as { result?: number })?.result).toBe(92.5);
    expect((dash!.getCell("M5").value as { formula?: string; result?: number })?.formula).toContain("SUM('Báo cáo Content'!");
    expect((dash!.getCell("M5").value as { result?: number })?.result).toBe(3);

    const ws = wb.getWorksheet("Báo cáo Content");
    expect(ws).toBeDefined();
    // Row 1: Banner, Row 2: Subtitle, Row 3: Tier-1 Group Headers, Row 4: Tier-2 Column Headers, Row 5..6: Data, Row 7: Totals
    expect(ws!.getCell("A1").value).toBe("BÁO CÁO TIẾN ĐỘ SẢN XUẤT CONTENT & DỰNG VIDEO");
    expect(ws!.getCell("A3").value).toBe("1. THÔNG TIN DỰ ÁN");
    expect(ws!.getCell("E3").value).toBe("2. GIAI ĐOẠN CONTENT");
    expect(ws!.getCell("J3").value).toBe("3. GIAI ĐOẠN DỰNG VIDEO (EDIT)");
    expect(ws!.getCell("O3").value).toBe("4. PHÁT HÀNH");
    expect(ws!.getCell("A4").value).toBe("STT");
    expect(ws!.getCell("C5").value).toBe("'=CMD|calc");
    // Không dùng định dạng .## gây dấu phẩy thừa (1, hoặc 100,%)
    expect(ws!.getCell("A5").numFmt).toBe("#,##0");
    expect(ws!.getCell("L5").numFmt).toBe('0"%"');

    const linkCell = ws!.getCell("I5").value as { hyperlink?: string; text?: string };
    expect(linkCell?.hyperlink).toBe("https://drive.google.com/drive/1");
    expect(linkCell?.text).toBe("Mở Drive ↗");

    expect((ws!.getCell("A7").value as { formula?: string; result?: number })?.formula).toBe("SUBTOTAL(103,A5:A6)");
    expect((ws!.getCell("A7").value as { result?: number })?.result).toBe(2);
    expect((ws!.getCell("L7").value as { formula?: string; result?: number })?.formula).toBe("SUBTOTAL(101,L5:L6)");
    expect((ws!.getCell("L7").value as { result?: number })?.result).toBe(92.5);
    expect((ws!.getCell("M7").value as { formula?: string; result?: number })?.formula).toBe("SUBTOTAL(109,M5:M6)");
    expect((ws!.getCell("M7").value as { result?: number })?.result).toBe(2);

    const view = ws!.views?.[0] as { state?: string; ySplit?: number; xSplit?: number } | undefined;
    expect(view?.state).toBe("frozen");
    expect(view?.ySplit).toBe(4);
    expect(view?.xSplit ?? 0).toBe(0);
  });

  it("nhóm dữ liệu theo từng ngày thành nhiều tab (Tổng hợp liên kết công thức xuyên sheet + biểu đồ)", async () => {
    const buf = await buildDailyExcelWorkbook({
      title: "HANA MEDIA — BÁO CÁO CONTENT",
      subtitlePrefix: "Tháng 12/2026",
      columns: [
        { label: "Mã video", type: "text" },
        { label: "Tiêu đề", type: "text" },
        { label: "Số tiền", type: "money", sum: true },
      ],
      items: [
        { dayIso: "2026-12-16", row: ["V01", "Video ngày 16", 1_000_000] },
        { dayIso: "2026-12-17", row: ["V02", "Video ngày 17 A", 2_000_000] },
        { dayIso: "2026-12-17", row: ["V03", "Video ngày 17 B", 3_500_000] },
      ],
      strictPython: true,
    });

    const entries = zipEntries(buf);
    expect(entries.some((e) => e.startsWith("xl/charts/chart"))).toBe(true);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const names = wb.worksheets.map((w) => w.name);
    expect(names).toEqual(["Tổng hợp theo ngày", "16-12-2026", "17-12-2026"]);

    const summary = wb.getWorksheet("Tổng hợp theo ngày")!;
    expect((summary.getCell("B5").value as { formula?: string })?.formula).toBe("COUNTA('16-12-2026'!A5:A5)");
    expect((summary.getCell("C5").value as { formula?: string })?.formula).toBe("SUM('16-12-2026'!C5:C5)");
    expect((summary.getCell("B6").value as { formula?: string })?.formula).toBe("COUNTA('17-12-2026'!A5:A6)");
    expect((summary.getCell("C6").value as { formula?: string })?.formula).toBe("SUM('17-12-2026'!C5:C6)");
    expect((summary.getCell("C7").value as { formula?: string })?.formula).toBe("SUM(C5:C6)");

    const day17 = wb.getWorksheet("17-12-2026")!;
    expect(day17.getCell("A5").value).toBe("V02");
    expect(day17.getCell("A6").value).toBe("V03");
    expect((day17.getCell("C7").value as { formula?: string })?.formula).toBe("SUBTOTAL(109,C5:C6)");
  });

  it("tạo tệp mẫu nhập dữ liệu tương thích hoàn toàn với trình đọc CRM", async () => {
    const t = TEMPLATES.accounts;
    const buf = await buildExcelWorkbook({
      mode: "template",
      sheet: "Dữ liệu",
      columns: t.headers.map((h) => ({
        label: h,
        type: "text",
        numFmt: /điện thoại|mã số thuế|ngày sinh/i.test(h) ? "@" : undefined,
      })),
      rows: [t.sample],
      strictPython: true,
    });

    const parsed = await parseCrmFile(
      "accounts",
      "mau-nhap-tai-khoan.xlsx",
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.rows.length).toBe(1);
    expect(parsed!.rows[0]?.cells.name).toBe(t.sample[0]);
  });
});
