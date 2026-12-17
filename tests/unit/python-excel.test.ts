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
  it("tạo Dashboard tổng quan có hàm KPI, COUNTIF/SUMIF, biểu đồ, bảng cấu trúc SUBTOTAL và định dạng có điều kiện", async () => {
    const buf = await buildExcelWorkbook({
      mode: "report",
      sheet: "Đơn hàng",
      title: "HANA MEDIA — ĐƠN HÀNG",
      subtitle: "Xuất ngày 17/12/2026 · 3 dòng",
      columns: [
        { label: "Mã đơn", type: "text" },
        { label: "Khách hàng", type: "text" },
        { label: "Trạng thái", type: "badge" },
        { label: "Số điện thoại", type: "text", numFmt: "@" },
        { label: "Giá trị", type: "money", sum: true },
        { label: "Tiến độ dựng (%)", type: "pct" },
        { label: "Link tài nguyên", type: "text" },
      ],
      rows: [
        ["DH001", "=CMD|calc", "Hoàn thành", "0979228386", 15_000_000, 100, "https://hanamedia.vn/1"],
        ["DH002", "Công ty A", "Đang dựng", "0912345678", 25_000_000, 60, "https://hanamedia.vn/2"],
        ["DH003", "Công ty B", "Hoàn thành", "0988888888", 10_000_000, 100, ""],
      ],
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
      strictPython: true,
    });

    expect(buf.subarray(0, 2).toString("ascii")).toBe("PK");

    // Kiểm tra tệp XLSX thực sự chứa biểu đồ (xl/charts/) và bảng cấu trúc (xl/tables/)
    const entries = zipEntries(buf);
    expect(entries.some((e) => e.startsWith("xl/charts/chart"))).toBe(true);
    expect(entries.some((e) => e.startsWith("xl/tables/table"))).toBe(true);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);

    const dash = wb.getWorksheet("Tổng quan & Biểu đồ");
    expect(dash).toBeDefined();
    expect(dash!.getCell("A2").value).toContain("HANA MEDIA — ĐƠN HÀNG");
    // KPI dùng hàm COUNTA / SUM / AVERAGE / MAX liên kết sang sheet chi tiết
    expect((dash!.getCell("A7").value as { formula?: string })?.formula).toContain("COUNTA('Đơn hàng'!");
    expect((dash!.getCell("D7").value as { formula?: string })?.formula).toContain("SUM('Đơn hàng'!");
    expect((dash!.getCell("G7").value as { formula?: string })?.formula).toContain("AVERAGE('Đơn hàng'!");
    expect((dash!.getCell("J7").value as { formula?: string })?.formula).toContain("MAX('Đơn hàng'!");
    // Bảng phân tích dùng COUNTIF và SUMIF
    expect((dash!.getCell("B11").value as { formula?: string })?.formula).toContain("COUNTIF('Đơn hàng'!");
    expect((dash!.getCell("D11").value as { formula?: string })?.formula).toContain("SUMIF('Đơn hàng'!");

    const ws = wb.getWorksheet("Đơn hàng");
    expect(ws).toBeDefined();
    // Row 2: Banner, Row 3: Subtitle, Row 4: Header, Row 5..7: Data, Row 8: Totals (SUBTOTAL)
    expect(ws!.getCell("A2").value).toBe("HANA MEDIA — ĐƠN HÀNG");
    expect(ws!.getCell("A4").value).toBe("Mã đơn");
    expect(ws!.getCell("B5").value).toBe("'=CMD|calc");
    expect(ws!.getCell("D5").value).toBe("0979228386");
    expect(ws!.getCell("E5").value).toBe(15_000_000);
    expect((ws!.getCell("G5").value as { hyperlink?: string })?.hyperlink).toBe("https://hanamedia.vn/1");

    expect((ws!.getCell("E8").value as { formula?: string })?.formula).toBe("SUBTOTAL(109,E5:E7)");
    expect((ws!.getCell("F8").value as { formula?: string })?.formula).toBe("SUBTOTAL(101,F5:F7)");

    const view = ws!.views?.[0] as { state?: string; ySplit?: number } | undefined;
    expect(view?.state).toBe("frozen");
    expect(view?.ySplit).toBe(4);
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
