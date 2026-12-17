import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseCrmFile, TEMPLATES } from "@/lib/crm-import";
import { buildDailyExcelWorkbook, buildExcelWorkbook } from "@/lib/python-excel";

describe("xuất bảng Excel bằng Python + XlsxWriter", () => {
  it("tạo tệp báo cáo chuẩn với banner HANA Media, đóng băng tiêu đề, công thức SUM và chống chèn công thức", async () => {
    const buf = await buildExcelWorkbook({
      mode: "report",
      sheet: "Đơn hàng",
      title: "HANA MEDIA — ĐƠN HÀNG",
      subtitle: "Xuất ngày 17/12/2026 · 2 dòng",
      columns: [
        { label: "Mã đơn", type: "text" },
        { label: "Khách hàng", type: "text" },
        { label: "Số điện thoại", type: "text", numFmt: "@" },
        { label: "Giá trị", type: "money", sum: true },
        { label: "Biên lợi nhuận", type: "pct" },
      ],
      rows: [
        ["DH001", "=CMD|calc", "0979228386", 15_000_000, 24.5],
        ["DH002", "Công ty A", "0912345678", 25_000_000, 30],
      ],
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
      strictPython: true,
    });

    expect(buf.subarray(0, 2).toString("ascii")).toBe("PK");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Đơn hàng");
    expect(ws).toBeDefined();

    // Row 1: Banner, Row 2: Subtitle, Row 3: Header, Row 4-5: Data, Row 6: Totals (=SUM)
    expect(ws!.getCell("A1").value).toBe("HANA MEDIA — ĐƠN HÀNG");
    expect(ws!.getCell("A2").value).toContain("17/12/2026");
    expect(ws!.getCell("A3").value).toBe("Mã đơn");
    expect(ws!.getCell("B4").value).toBe("'=CMD|calc");
    expect(ws!.getCell("C4").value).toBe("0979228386");
    expect(ws!.getCell("D4").value).toBe(15_000_000);

    const totalCell = ws!.getCell("D6").value as { formula?: string };
    expect(totalCell?.formula).toBe("SUM(D4:D5)");

    const view = ws!.views?.[0] as { state?: string; ySplit?: number } | undefined;
    expect(view?.state).toBe("frozen");
    expect(view?.ySplit).toBe(3);
    expect(ws!.autoFilter).toBeDefined();
  });

  it("nhóm dữ liệu theo từng ngày thành nhiều tab (Tổng hợp + mỗi ngày 1 sheet)", async () => {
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

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const names = wb.worksheets.map((w) => w.name);
    expect(names).toEqual(["Tổng hợp theo ngày", "16-12-2026", "17-12-2026"]);

    const summary = wb.getWorksheet("Tổng hợp theo ngày")!;
    // Row 4: 16/12/2026 (1 dòng, 1.000.000), Row 5: 17/12/2026 (2 dòng, 5.500.000)
    expect(summary.getCell("A4").value).toBe("16/12/2026");
    expect(summary.getCell("B4").value).toBe(1);
    expect(summary.getCell("C4").value).toBe(1_000_000);
    expect(summary.getCell("A5").value).toBe("17/12/2026");
    expect(summary.getCell("B5").value).toBe(2);
    expect(summary.getCell("C5").value).toBe(5_500_000);

    const day17 = wb.getWorksheet("17-12-2026")!;
    expect(day17.getCell("A4").value).toBe("V02");
    expect(day17.getCell("A5").value).toBe("V03");
    expect((day17.getCell("C6").value as { formula?: string })?.formula).toBe("SUM(C4:C5)");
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
