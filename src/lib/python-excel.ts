import "server-only";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { headers } from "next/headers";
import { NextResponse } from "next/server";

export type ExcelColumnType =
  | "text"
  | "number"
  | "money"
  | "pct"
  | "days"
  | "date"
  | "datetime"
  | "bool"
  | "badge";

export interface ExcelColumnSpec {
  label: string;
  type?: ExcelColumnType;
  numFmt?: string;
  sum?: boolean;
  group?: string;
}

export interface ExcelSheetSpec {
  mode?: "report" | "template";
  sheet: string;
  title?: string;
  subtitle?: string;
  columns: ExcelColumnSpec[];
  rows: (string | number | null | undefined)[][];
  showTotals?: boolean;
  freezeHeader?: boolean;
  autoFilter?: boolean;
  dashboard?: boolean;
}

export interface ExcelWorkbookSpec extends ExcelSheetSpec {
  /** Xuất nhiều tab (ví dụ: tổng hợp theo ngày + từng tab theo ngày). */
  sheets?: ExcelSheetSpec[];
  /** Bắt buộc dùng Python + XlsxWriter (dùng cho kiểm thử). */
  strictPython?: boolean;
}

const PYTHON_CANDIDATES = [
  process.env.PYTHON_BIN,
  "python3",
  "/usr/bin/python3",
  "python",
].filter((v): v is string => Boolean(v && v.trim()));

let cachedPythonBin: string | null = null;
let lastEngineUsed = "python-xlsxwriter";

function resolveScriptPath(): string {
  return join(process.cwd(), "scripts", "excel_export.py");
}

function runPythonScript(pythonBin: string, scriptPath: string, payload: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin, [scriptPath], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Python XlsxWriter export timed out"));
    }, 20_000);

    child.stdout.on("data", (chunk: Buffer) => outChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => errChunks.push(chunk));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(outChunks);
      if (code !== 0) {
        const msg = Buffer.concat(errChunks).toString("utf8").trim() || `Exit code ${code}`;
        reject(new Error(msg));
        return;
      }
      if (out.length < 4 || out[0] !== 0x50 || out[1] !== 0x4b) {
        reject(new Error("Invalid XLSX output from Python XlsxWriter"));
        return;
      }
      resolve(out);
    });

    child.stdin.on("error", () => {
      // Xử lý ở sự kiện close/error
    });
    child.stdin.end(payload, "utf8");
  });
}

async function resolveVercelCandidates(): Promise<{ origin: string; cookie?: string }[]> {
  const candidates: { origin: string; cookie?: string }[] = [];
  const seen = new Set<string>();
  const add = (raw: string | undefined | null, cookie?: string) => {
    const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
    if (!trimmed) return;
    const origin = trimmed.startsWith("http") ? trimmed : `https://${trimmed}`;
    if (seen.has(origin)) return;
    seen.add(origin);
    candidates.push({ origin, cookie });
  };

  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") || h.get("host");
    const proto = h.get("x-forwarded-proto") || "https";
    const cookie = h.get("cookie") || undefined;
    if (host && !/^localhost(?::|$)|^127\.0\.0\.1(?::|$)/i.test(host)) {
      add(`${proto}://${host}`, cookie);
    }
  } catch {
    // Ngoài ngữ cảnh request (ví dụ trong Vitest)
  }

  add(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  add(process.env.VERCEL_URL);
  return candidates;
}

async function runVercelPythonFunction(payload: string): Promise<Buffer | null> {
  const secret = (process.env.EXCEL_HMAC_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!secret) return null;

  const candidates = await resolveVercelCandidates();
  if (candidates.length === 0) return null;

  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", secret).update(`${ts}.${payload}`, "utf8").digest("hex");

  for (const { origin, cookie } of candidates) {
    try {
      const reqHeaders: Record<string, string> = {
        "Content-Type": "application/json; charset=utf-8",
        "x-hana-ts": ts,
        "x-hana-sig": sig,
      };
      if (cookie) reqHeaders.cookie = cookie;
      if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
        reqHeaders["x-vercel-protection-bypass"] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
      }
      const res = await fetch(`${origin}/api/excel`, {
        method: "POST",
        headers: reqHeaders,
        body: payload,
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        console.warn(`[python-excel] ${origin}/api/excel HTTP ${res.status}`);
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b) {
        return buf;
      }
    } catch (err) {
      console.warn(`[python-excel] ${origin}/api/excel error:`, err);
    }
  }
  return null;
}

function colLetter(idx: number): string {
  let n = idx;
  let out = "";
  while (n >= 0) {
    out = String.fromCharCode((n % 26) + 65) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

function inferGroup(col: ExcelColumnSpec): string {
  if (col.group) return col.group;
  const lbl = col.label.toLowerCase();
  const t = col.type ?? "text";
  if ((lbl.includes("nguồn thật") || lbl.includes("video ai") || lbl.includes("kịch bản") || lbl.includes("sơ đồ") || lbl.includes("tài nguyên") || lbl.includes("content")) && !lbl.includes("phụ trách")) {
    return "2. GIAI ĐOẠN CONTENT";
  }
  if (lbl.includes("editor") || lbl.includes("bàn giao") || lbl.includes("giai đoạn") || lbl.includes("tiến độ") || lbl.includes("bản dựng") || lbl.includes("bổ sung") || lbl.includes("sửa") || lbl.includes("xác nhận")) {
    return "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)";
  }
  if (lbl.includes("hạn đăng") || lbl.includes("ngày đăng") || lbl.includes("video đã đăng")) {
    return "4. PHÁT HÀNH";
  }
  if (t === "money" || /tiền|lương|phụ cấp|thưởng|bảo hiểm|thuế|khấu trừ|thực nhận|giá|doanh thu|lợi nhuận|chi phí|giá vốn|phải thu|phải trả/.test(lbl)) {
    return "2. TÀI CHÍNH & GIÁ TRỊ";
  }
  if (t === "pct" || /trạng thái|duyệt|thanh toán|mức độ|ưu tiên|xác suất|dự báo|kỳ vọng/.test(lbl)) {
    return "3. TIẾN ĐỘ & TRẠNG THÁI";
  }
  if (t === "date" || t === "datetime" || /ngân hàng|tài khoản|phòng ban|phụ trách|người|ghi chú|ngày|hạn|link/.test(lbl)) {
    return "4. THỜI GIAN & PHỤ TRÁCH";
  }
  return "1. THÔNG TIN CHUNG";
}

const GROUP_COLORS: [string, string][] = [
  ["FF1B365D", "FF2B4F8F"],
  ["FF1D5E6B", "FF267888"],
  ["FF264170", "FF3B5998"],
  ["FF1E6B4B", "FF2E8560"],
];

function statusColors(val: string): [string, string] | null {
  const s = val.trim();
  if (["Hoàn thành", "Đã đăng", "Đã duyệt", "Đã thanh toán", "Đã ghi nhận", "Đã nhận đủ", "Đã ký", "Đã bàn giao", "Thắng", "Đang hoạt động", "Có", "Đã chi trả"].includes(s)) {
    return ["FFDCFCE7", "FF166534"];
  }
  if (["Chờ duyệt", "Đã gửi", "Mới"].includes(s)) return ["FFDBEAFE", "FF1D4ED8"];
  if (["Đang dựng", "Đang làm", "Đang triển khai", "Đang xử lý", "Chờ bàn giao", "Tạm dừng", "Chưa thanh toán", "Nháp", "Chờ xác nhận"].includes(s)) {
    return ["FFFEF3C7", "FFB45309"];
  }
  if (["Cần sửa", "Cần bổ sung", "Chờ bổ sung", "Thiếu tài nguyên", "Đã hủy", "Từ chối", "Quá hạn", "Thua", "Ngừng hoạt động", "Không"].includes(s)) {
    return ["FFFEE2E2", "FFB91C1C"];
  }
  if (["Chưa làm", "Chờ nhận", "Chưa đủ dữ liệu"].includes(s)) return ["FFF1F5F9", "FF475569"];
  return null;
}

function shortLink(url: string, label: string): string {
  const low = url.toLowerCase();
  if (low.includes("drive.google.com") || low.includes("docs.google.com")) return "Mở Drive ↗";
  if (low.includes("youtube.com") || low.includes("youtu.be")) return "Xem Video ↗";
  if (label.toLowerCase().includes("bản dựng")) return "Bản dựng ↗";
  return "Mở link ↗";
}

function numList(rows: (string | number | null | undefined)[][], colIdx: number): number[] {
  const out: number[] = [];
  for (const r of rows) {
    const v = r[colIdx];
    if (v === null || v === undefined || v === "") continue;
    const n = typeof v === "number" ? v : Number(v);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

async function fallbackExcelJs(spec: ExcelWorkbookSpec): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const safe = (v: string | number | null | undefined): string | number => {
    if (v === null || v === undefined) return "";
    if (typeof v === "string" && /^[=+\-@\t\r\n]/.test(v)) return `'${v}`;
    return v;
  };
  const wb = new ExcelJS.Workbook();
  wb.creator = "HANA Media";
  wb.calcProperties.fullCalcOnLoad = true;

  const sheetsToWrite = spec.sheets && spec.sheets.length > 0 ? spec.sheets : [spec];
  const used = new Set<string>();

  const uniqueSheet = (raw: string) => {
    let name = (raw || "Dữ liệu").replace(/[\[\]:*?/\\]/g, "_").slice(0, 31) || "Dữ liệu";
    let idx = 2;
    while (used.has(name.toLowerCase())) {
      const suf = ` (${idx++})`;
      name = name.slice(0, 31 - suf.length) + suf;
    }
    used.add(name.toLowerCase());
    return name;
  };

  // Nếu xuất đơn bảng báo cáo có dữ liệu, tạo thêm Tab 1 "Tổng quan & Biểu đồ" với 5 thẻ KPI công thức động!
  const isSingleReport = (!spec.sheets || spec.sheets.length === 0) && spec.mode !== "template" && spec.rows.length > 0 && spec.dashboard !== false;
  let dashWs: import("exceljs").Worksheet | null = null;
  if (isSingleReport) {
    dashWs = wb.addWorksheet(uniqueSheet("Tổng quan & Biểu đồ"), { views: [{ showGridLines: false }] });
  }

  let primaryDetailName = "";
  let primaryDataStart = 5;
  let primaryDataEnd = 5;

  for (const s of sheetsToWrite) {
    const isTemplate = s.mode === "template";
    const sheetName = uniqueSheet(s.sheet);
    const ws = wb.addWorksheet(sheetName);
    if (isTemplate) {
      const hr = ws.addRow(s.columns.map((c) => c.label));
      hr.height = 24;
      hr.font = { bold: true, color: { argb: "FF0F172A" } };
      hr.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE6F2EA" } }; });
      for (const row of s.rows) ws.addRow(row.map(safe));
      s.columns.forEach((col, i) => {
        const column = ws.getColumn(i + 1);
        column.width = Math.max(14, Math.min(40, col.label.length + 6));
        if (col.numFmt) column.numFmt = col.numFmt;
      });
      ws.views = [{ state: "frozen", ySplit: 1 }];
      continue;
    }

    const lastCol = Math.max(1, s.columns.length);
    const r1 = ws.addRow([s.title || s.sheet]);
    if (lastCol > 1) ws.mergeCells(1, 1, 1, lastCol);
    r1.height = 32;
    r1.font = { name: "Arial", bold: true, size: 14, color: { argb: "FFFFFFFF" } };
    r1.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B365D" } };
    r1.getCell(1).alignment = { vertical: "middle", indent: 1 };

    const r2 = ws.addRow([s.subtitle || `${s.rows.length} dòng dữ liệu`]);
    if (lastCol > 1) ws.mergeCells(2, 1, 2, lastCol);
    r2.height = 20;
    r2.font = { name: "Arial", italic: true, size: 9, color: { argb: "FF334155" } };
    r2.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    r2.getCell(1).alignment = { vertical: "middle", indent: 1 };

    const spans: { name: string; start: number; end: number; theme: number }[] = [];
    const themeMap = new Map<string, number>();
    let curGrp = inferGroup(s.columns[0] ?? { label: "" });
    let startIdx = 0;
    for (let i = 1; i < s.columns.length; i++) {
      const g = inferGroup(s.columns[i]!);
      if (g !== curGrp) {
        if (!themeMap.has(curGrp)) themeMap.set(curGrp, themeMap.size % GROUP_COLORS.length);
        spans.push({ name: curGrp, start: startIdx, end: i - 1, theme: themeMap.get(curGrp)! });
        curGrp = g;
        startIdx = i;
      }
    }
    if (!themeMap.has(curGrp)) themeMap.set(curGrp, themeMap.size % GROUP_COLORS.length);
    spans.push({ name: curGrp, start: startIdx, end: Math.max(0, s.columns.length - 1), theme: themeMap.get(curGrp)! });

    const grpRow = ws.addRow(s.columns.map(() => ""));
    grpRow.height = 24;
    for (const sp of spans) {
      const [dark] = GROUP_COLORS[sp.theme]!;
      if (sp.end > sp.start) ws.mergeCells(grpRow.number, sp.start + 1, grpRow.number, sp.end + 1);
      for (let c = sp.start; c <= sp.end; c++) {
        const cell = grpRow.getCell(c + 1);
        if (c === sp.start) cell.value = sp.name;
        cell.font = { name: "Arial", bold: true, size: 10, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: dark } };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.border = { top: { style: "thin", color: { argb: "FFFFFFFF" } }, left: { style: "thin", color: { argb: "FFFFFFFF" } }, right: { style: "thin", color: { argb: "FFFFFFFF" } }, bottom: { style: "thin", color: { argb: "FFFFFFFF" } } };
      }
    }

    const headerRow = ws.addRow(s.columns.map((c) => c.label));
    headerRow.height = 28;
    for (const sp of spans) {
      const [, mid] = GROUP_COLORS[sp.theme]!;
      for (let c = sp.start; c <= sp.end; c++) {
        const cell = headerRow.getCell(c + 1);
        cell.font = { name: "Arial", bold: true, size: 10, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: mid } };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        cell.border = { top: { style: "thin", color: { argb: "FFFFFFFF" } }, left: { style: "thin", color: { argb: "FFFFFFFF" } }, right: { style: "thin", color: { argb: "FFFFFFFF" } }, bottom: { style: "thin", color: { argb: "FFFFFFFF" } } };
      }
    }

    const dataStart = headerRow.number + 1;
    s.rows.forEach((row, rIdx) => {
      const r = ws.addRow(row.map((cellVal, cIdx) => {
        if (typeof cellVal === "string" && /^https?:\/\//.test(cellVal)) {
          return { text: shortLink(cellVal, s.columns[cIdx]?.label ?? ""), hyperlink: cellVal };
        }
        return safe(cellVal);
      }));
      r.height = 24;
      const zebra = rIdx % 2 === 1 ? "FFF8FAFC" : "FFFFFFFF";
      s.columns.forEach((col, cIdx) => {
        const cell = r.getCell(cIdx + 1);
        const rawVal = row[cIdx];
        const rawStr = String(rawVal ?? "");
        const st = col.numFmt === "@" ? null : statusColors(rawStr);
        cell.border = { top: { style: "thin", color: { argb: "FFE2E8F0" } }, left: { style: "thin", color: { argb: "FFE2E8F0" } }, right: { style: "thin", color: { argb: "FFE2E8F0" } }, bottom: { style: "thin", color: { argb: "FFE2E8F0" } } };
        if (st) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: st[0] } };
          cell.font = { name: "Arial", bold: true, size: 9.5, color: { argb: st[1] } };
          cell.alignment = { horizontal: "center", vertical: "middle" };
        } else if (typeof rawStr === "string" && /^https?:\/\//.test(rawStr)) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: zebra } };
          cell.font = { name: "Arial", bold: true, size: 10, underline: true, color: { argb: "FF0266EB" } };
          cell.alignment = { horizontal: "center", vertical: "middle" };
        } else {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: zebra } };
          const isCode = /^mã(\s|$)/i.test(col.label);
          cell.font = { name: "Arial", size: 10, bold: isCode || col.type === "pct", color: { argb: isCode ? "FF1B365D" : "FF0F172A" } };
          const n = typeof rawVal === "number" ? rawVal : Number(rawVal);
          const isInt = Number.isFinite(n) && Math.abs(n - Math.round(n)) < 1e-9;
          if (col.type === "money" || col.type === "days") {
            cell.alignment = { horizontal: "right", vertical: "middle" };
            cell.numFmt = "#,##0";
          } else if (col.type === "number") {
            cell.alignment = { horizontal: "right", vertical: "middle" };
            cell.numFmt = isInt ? "#,##0" : "#,##0.0";
          } else if (col.type === "pct") {
            cell.alignment = { horizontal: "center", vertical: "middle" };
            cell.numFmt = isInt ? '0"%"' : '0.0"%"';
          } else {
            cell.alignment = { horizontal: col.type === "date" || isCode ? "center" : "left", vertical: "middle" };
          }
        }
      });
    });

    const dataEnd = dataStart + s.rows.length - 1;
    if (!primaryDetailName) {
      primaryDetailName = sheetName;
      primaryDataStart = dataStart;
      primaryDataEnd = Math.max(dataStart, dataEnd);
    }

    if (s.showTotals !== false && s.rows.length > 0) {
      const totVals = s.columns.map((c, i) => {
        const lettr = colLetter(i);
        if (i === 0 && c.label.toUpperCase() !== "STT") return `Tổng (${s.rows.length} dòng)`;
        if (i === 0) return { formula: `SUBTOTAL(103,${lettr}${dataStart}:${lettr}${dataEnd})`, result: s.rows.length };
        if (i === 1 && s.columns[0]?.label.toUpperCase() === "STT") return `Tổng (${s.rows.length} dòng)`;
        if (c.sum || c.type === "money") {
          const sumVal = numList(s.rows, i).reduce((a, b) => a + b, 0);
          return { formula: `SUBTOTAL(109,${lettr}${dataStart}:${lettr}${dataEnd})`, result: sumVal };
        }
        if (c.type === "pct") {
          const vals = numList(s.rows, i);
          const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
          return { formula: `SUBTOTAL(101,${lettr}${dataStart}:${lettr}${dataEnd})`, result: avg };
        }
        return "";
      });
      const totRow = ws.addRow(totVals);
      totRow.height = 26;
      totRow.eachCell((cell, colNum) => {
        const c = s.columns[colNum - 1];
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF6FF" } };
        cell.font = { name: "Arial", bold: true, size: 10, color: { argb: c?.type === "money" ? "FF0266EB" : "FF0F172A" } };
        cell.border = { top: { style: "medium", color: { argb: "FF1B365D" } }, bottom: { style: "medium", color: { argb: "FF1B365D" } }, left: { style: "thin", color: { argb: "FFCBD5E1" } }, right: { style: "thin", color: { argb: "FFCBD5E1" } } };
        if (c?.type === "money" || c?.type === "number" || c?.type === "days") {
          cell.numFmt = "#,##0";
          cell.alignment = { horizontal: "right", vertical: "middle" };
        } else if (c?.type === "pct") {
          cell.numFmt = '0.0"%"';
          cell.alignment = { horizontal: "center", vertical: "middle" };
        }
      });
      ws.autoFilter = { from: { row: headerRow.number, column: 1 }, to: { row: dataEnd, column: s.columns.length } };
      s.columns.forEach((col, cIdx) => {
        if (col.type === "pct" || col.type === "money") {
          const lettr = colLetter(cIdx);
          ws.addConditionalFormatting({
            ref: `${lettr}${dataStart}:${lettr}${dataEnd}`,
            rules: [{ type: "dataBar", priority: 1, showValue: true }],
          });
        }
      });
    }
    s.columns.forEach((col, i) => {
      const column = ws.getColumn(i + 1);
      column.width = Math.max(14, Math.min(40, col.label.length + 6));
      if (col.numFmt) column.numFmt = col.numFmt;
    });
    // Chỉ đóng băng dòng tiêu đề, KHÔNG chia dọc để banner đầu trang không bao giờ bị cắt
    ws.views = [{ state: "frozen", ySplit: headerRow.number, xSplit: 0 }];
  }

  // Điền 5 thẻ KPI công thức động + bảng phân tích COUNTIF cho tab Tổng quan
  if (dashWs && primaryDetailName) {
    const ref = `'${primaryDetailName}'`;
    const cols = spec.columns;
    const rows = spec.rows;
    dashWs.mergeCells("A1:O1");
    dashWs.getCell("A1").value = spec.title || spec.sheet;
    dashWs.getRow(1).height = 30;
    dashWs.getCell("A1").font = { name: "Arial", bold: true, size: 15, color: { argb: "FFFFFFFF" } };
    dashWs.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B365D" } };
    dashWs.getCell("A1").alignment = { vertical: "middle", indent: 1 };

    dashWs.mergeCells("A2:O2");
    dashWs.getCell("A2").value = spec.subtitle || `Tổng hợp tự động từ bảng dữ liệu (${rows.length} bản ghi)`;
    dashWs.getRow(2).height = 19;
    dashWs.getCell("A2").font = { name: "Arial", size: 9.5, color: { argb: "FFE2E8F0" } };
    dashWs.getCell("A2").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B365D" } };
    dashWs.getCell("A2").alignment = { vertical: "middle", indent: 1 };

    const moneyIdx = cols.findIndex((c) => c.type === "money");
    const pctIdx = cols.findIndex((c) => c.type === "pct");
    const stageIdx = cols.findIndex((c) => /giai đoạn|trạng thái/i.test(c.label));
    const sumNumIdxs = cols.map((c, i) => (c.sum && c.type !== "money" ? i : -1)).filter((i) => i >= 0);

    const kpis: { title: string; formula: string; result: number; fmt: string; color: string; hint: string }[] = [
      { title: "TỔNG BẢN GHI", formula: `COUNTA(${ref}!A${primaryDataStart}:A${primaryDataEnd})`, result: rows.length, fmt: "#,##0", color: "FF1B365D", hint: "100% đang theo dõi" },
    ];
    if (moneyIdx >= 0) {
      const mLet = colLetter(moneyIdx);
      const vals = numList(rows, moneyIdx);
      const sum = vals.reduce((a, b) => a + b, 0);
      kpis.push(
        { title: `TỔNG ${cols[moneyIdx]!.label.toUpperCase()}`, formula: `SUM(${ref}!${mLet}${primaryDataStart}:${mLet}${primaryDataEnd})`, result: sum, fmt: "#,##0", color: "FF1E5B45", hint: "Tổng giá trị lũy kế" },
        { title: "TRUNG BÌNH / DÒNG", formula: `IFERROR(AVERAGE(${ref}!${mLet}${primaryDataStart}:${mLet}${primaryDataEnd}),0)`, result: vals.length ? sum / vals.length : 0, fmt: "#,##0", color: "FF1D6F72", hint: "Bình quân bản ghi" },
        { title: "GIÁ TRỊ CAO NHẤT", formula: `MAX(${ref}!${mLet}${primaryDataStart}:${mLet}${primaryDataEnd})`, result: vals.length ? Math.max(...vals) : 0, fmt: "#,##0", color: "FF2B4C7E", hint: "Mức cao nhất" },
      );
    } else if (pctIdx >= 0) {
      const pLet = colLetter(pctIdx);
      const vals = numList(rows, pctIdx);
      const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      if (stageIdx >= 0) {
        const sLet = colLetter(stageIdx);
        const doneCnt = rows.filter((r) => ["Đã đăng", "Hoàn thành"].includes(String(r[stageIdx] ?? ""))).length;
        const wipCnt = rows.filter((r) => ["Đang dựng", "Chờ duyệt"].includes(String(r[stageIdx] ?? ""))).length;
        kpis.push(
          { title: "ĐÃ ĐĂNG / HOÀN THÀNH", formula: `COUNTIF(${ref}!${sLet}${primaryDataStart}:${sLet}${primaryDataEnd},"Đã đăng")+COUNTIF(${ref}!${sLet}${primaryDataStart}:${sLet}${primaryDataEnd},"Hoàn thành")`, result: doneCnt, fmt: "#,##0", color: "FF1E5B45", hint: "Tự động theo trạng thái" },
          { title: "ĐANG DỰNG / CHỜ DUYỆT", formula: `COUNTIF(${ref}!${sLet}${primaryDataStart}:${sLet}${primaryDataEnd},"Đang dựng")+COUNTIF(${ref}!${sLet}${primaryDataStart}:${sLet}${primaryDataEnd},"Chờ duyệt")`, result: wipCnt, fmt: "#,##0", color: "FF1D6F72", hint: "Sẵn sàng lên lịch" },
        );
      }
      kpis.push({ title: `${cols[pctIdx]!.label.toUpperCase()} TB`, formula: `IFERROR(AVERAGE(${ref}!${pLet}${primaryDataStart}:${pLet}${primaryDataEnd}),0)`, result: avg, fmt: '0.0"%"', color: "FF2B4C7E", hint: "Hiệu suất toàn đội" });
      if (sumNumIdxs.length > 0) {
        const s1 = sumNumIdxs[0]!;
        const sLet = colLetter(s1);
        const sVal = numList(rows, s1).reduce((a, b) => a + b, 0);
        kpis.push({ title: cols[s1]!.label.toUpperCase(), formula: `SUM(${ref}!${sLet}${primaryDataStart}:${sLet}${primaryDataEnd})`, result: sVal, fmt: "#,##0", color: "FFC25E00", hint: "Tổng số phát sinh" });
      }
    }

    dashWs.getRow(4).height = 18;
    dashWs.getRow(5).height = 30;
    dashWs.getRow(6).height = 16;
    kpis.slice(0, 5).forEach((k, idx) => {
      const c1 = idx * 3 + 1;
      const c2 = c1 + 1;
      dashWs!.mergeCells(4, c1, 4, c2);
      dashWs!.mergeCells(5, c1, 5, c2);
      dashWs!.mergeCells(6, c1, 6, c2);
      const topC = dashWs!.getCell(4, c1);
      topC.value = k.title;
      topC.font = { name: "Arial", bold: true, size: 8.5, color: { argb: "FF64748B" } };
      topC.alignment = { horizontal: "center", vertical: "middle" };
      topC.border = { top: { style: "thick", color: { argb: k.color } }, left: { style: "thin", color: { argb: "FFE2E8F0" } }, right: { style: "thin", color: { argb: "FFE2E8F0" } } };

      const valC = dashWs!.getCell(5, c1);
      valC.value = { formula: k.formula, result: k.result };
      valC.numFmt = k.fmt;
      valC.font = { name: "Arial", bold: true, size: 17, color: { argb: k.color } };
      valC.alignment = { horizontal: "center", vertical: "middle" };
      valC.border = { left: { style: "thin", color: { argb: "FFE2E8F0" } }, right: { style: "thin", color: { argb: "FFE2E8F0" } } };

      const botC = dashWs!.getCell(6, c1);
      botC.value = k.hint;
      botC.font = { name: "Arial", size: 8, color: { argb: "FF64748B" } };
      botC.alignment = { horizontal: "center", vertical: "middle" };
      botC.border = { bottom: { style: "thin", color: { argb: "FFE2E8F0" } }, left: { style: "thin", color: { argb: "FFE2E8F0" } }, right: { style: "thin", color: { argb: "FFE2E8F0" } } };
    });

    for (let i = 1; i <= 15; i++) {
      dashWs.getColumn(i).width = i % 3 === 0 ? 3 : 15;
    }
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * Tạo tệp .xlsx bằng Python + XlsxWriter (`scripts/excel_export.py` hoặc `/api/excel` trên Vercel).
 */
export async function buildExcelWorkbook(spec: ExcelWorkbookSpec): Promise<Buffer> {
  const scriptPath = resolveScriptPath();
  const payload = JSON.stringify(spec);

  if (existsSync(scriptPath)) {
    const candidates = cachedPythonBin
      ? [cachedPythonBin, ...PYTHON_CANDIDATES.filter((c) => c !== cachedPythonBin)]
      : PYTHON_CANDIDATES;

    let lastErr: unknown = null;
    for (const bin of candidates) {
      try {
        const buf = await runPythonScript(bin, scriptPath, payload);
        cachedPythonBin = bin;
        lastEngineUsed = "python-xlsxwriter-local";
        return buf;
      } catch (err) {
        lastErr = err;
      }
    }
    if (spec.strictPython) {
      throw lastErr instanceof Error ? lastErr : new Error("Python + XlsxWriter unavailable");
    }
  } else if (spec.strictPython) {
    throw new Error(`Missing Python export script at ${scriptPath}`);
  }

  try {
    const remoteBuf = await runVercelPythonFunction(payload);
    if (remoteBuf) {
      lastEngineUsed = "python-xlsxwriter-vercel";
      return remoteBuf;
    }
  } catch (err) {
    console.warn("[python-excel] Vercel /api/excel failed:", err);
  }

  console.warn("[python-excel] Falling back to styled ExcelJS");
  lastEngineUsed = "exceljs-fallback";
  return fallbackExcelJs(spec);
}

function fmtDayVi(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function sheetDayLabel(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : iso.slice(0, 31) || "Khác";
}

/**
 * Nhóm dữ liệu theo từng ngày (`YYYY-MM-DD`) thành workbook nhiều tab:
 *   - Tab 1: "Tổng hợp theo ngày" (liên kết động bằng công thức sang từng tab ngày + biểu đồ)
 *   - Các tab tiếp theo: mỗi ngày một tab riêng biệt (`DD-MM-YYYY`), tối đa 60 ngày gần nhất.
 */
export async function buildDailyExcelWorkbook(opts: {
  title: string;
  subtitlePrefix?: string;
  columns: ExcelColumnSpec[];
  items: { dayIso: string | null | undefined; row: (string | number | null | undefined)[] }[];
  strictPython?: boolean;
}): Promise<Buffer> {
  const grouped = new Map<string, (string | number | null | undefined)[][]>();
  for (const it of opts.items) {
    const raw = (it.dayIso ?? "").trim().slice(0, 10);
    const key = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : "Chưa có ngày";
    const bucket = grouped.get(key);
    if (bucket) bucket.push(it.row);
    else grouped.set(key, [it.row]);
  }

  const keys = [...grouped.keys()].sort((a, b) => {
    if (a === "Chưa có ngày") return 1;
    if (b === "Chưa có ngày") return -1;
    return a.localeCompare(b);
  });

  const sumCols = opts.columns
    .map((c, idx) => ({ c, idx }))
    .filter(({ c }) => Boolean(c.sum));

  const summaryColumns: ExcelColumnSpec[] = [
    { label: "Ngày", type: "date" },
    { label: "Số dòng", type: "number", sum: true },
    ...sumCols.map(({ c }) => ({ label: c.label, type: c.type, sum: true })),
  ];

  const summaryRows = keys.map((day) => {
    const dayRows = grouped.get(day) ?? [];
    const totals = sumCols.map(({ idx }) =>
      dayRows.reduce((acc, r) => {
        const val = r[idx];
        const n = typeof val === "number" ? val : Number(val);
        return Number.isFinite(n) && val !== "" && val !== null && val !== undefined ? acc + n : acc;
      }, 0),
    );
    return [fmtDayVi(day), dayRows.length, ...totals];
  });

  const prefix = opts.subtitlePrefix ? `${opts.subtitlePrefix} · ` : "";
  const sheets: ExcelSheetSpec[] = [
    {
      mode: "report",
      sheet: "Tổng hợp theo ngày",
      title: `${opts.title} — TỔNG HỢP THEO NGÀY`,
      subtitle: `${prefix}${keys.length} ngày · ${opts.items.length} dòng`,
      columns: summaryColumns,
      rows: summaryRows,
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
    },
  ];

  const detailKeys = keys.length > 60 ? keys.slice(-60) : keys;
  for (const day of detailKeys) {
    const dayRows = grouped.get(day) ?? [];
    const label = fmtDayVi(day);
    sheets.push({
      mode: "report",
      sheet: sheetDayLabel(day),
      title: `${opts.title} — NGÀY ${label}`,
      subtitle: `${dayRows.length} dòng`,
      columns: opts.columns,
      rows: dayRows,
      showTotals: true,
      freezeHeader: true,
      autoFilter: true,
    });
  }

  return buildExcelWorkbook({
    mode: "report",
    sheet: "Tổng hợp theo ngày",
    title: opts.title,
    columns: summaryColumns,
    rows: summaryRows,
    sheets,
    strictPython: opts.strictPython,
  });
}

const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Lọc danh sách bản ghi theo 1 ngày cụ thể (`ngay`) hoặc khoảng ngày (`fromDay`..`toDay`). */
export function filterRowsByDay<T>(
  rows: T[],
  opts: { ngay?: string | null; fromDay?: string | null; toDay?: string | null },
  getDayIso: (row: T) => string | null | undefined,
): T[] {
  const single = opts.ngay && ISO_DAY_RE.test(opts.ngay) ? opts.ngay : null;
  const fromD = single ?? (opts.fromDay && ISO_DAY_RE.test(opts.fromDay) ? opts.fromDay : null);
  const toD = single ?? (opts.toDay && ISO_DAY_RE.test(opts.toDay) ? opts.toDay : null);
  if (!fromD && !toD) return rows;
  return rows.filter((row) => {
    const d = (getDayIso(row) ?? "").trim().slice(0, 10);
    if (!ISO_DAY_RE.test(d)) return false;
    if (fromD && d < fromD) return false;
    if (toD && d > toD) return false;
    return true;
  });
}

export function excelFileResponse(buffer: Buffer, filename: string): NextResponse {
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Excel-Engine": lastEngineUsed,
    },
  });
}
