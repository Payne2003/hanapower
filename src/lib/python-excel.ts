import "server-only";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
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
      // Sẽ được xử lý ở sự kiện close/error
    });
    child.stdin.end(payload, "utf8");
  });
}

async function fallbackExcelJs(spec: ExcelWorkbookSpec): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const safe = (v: string | number | null | undefined): string | number => {
    if (v === null || v === undefined) return "";
    if (typeof v === "string" && /^[=+\-@\t\r\n]/.test(v)) return `'${v}`;
    return v;
  };
  const wb = new ExcelJS.Workbook();
  const sheetsToWrite = spec.sheets && spec.sheets.length > 0 ? spec.sheets : [spec];
  const used = new Set<string>();
  for (const s of sheetsToWrite) {
    let name = (s.sheet || "Dữ liệu").replace(/[\[\]:*?/\\]/g, "_").slice(0, 31) || "Dữ liệu";
    let idx = 2;
    while (used.has(name.toLowerCase())) {
      const suf = ` (${idx++})`;
      name = name.slice(0, 31 - suf.length) + suf;
    }
    used.add(name.toLowerCase());
    const ws = wb.addWorksheet(name);
    const headers = s.columns.map((c) => c.label);
    ws.addRow(headers).font = { bold: true };
    for (const row of s.rows) {
      ws.addRow(row.map(safe));
    }
    s.columns.forEach((col, i) => {
      const column = ws.getColumn(i + 1);
      column.width = Math.max(14, Math.min(40, col.label.length + 6));
      if (col.numFmt) column.numFmt = col.numFmt;
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/**
 * Tạo tệp .xlsx bằng Python + XlsxWriter (`scripts/excel_export.py`).
 * Nếu chạy trên runtime serverless chỉ có Node.js (không có Python/XlsxWriter), tự dự phòng sang ExcelJS trừ khi `strictPython: true`.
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
        return buf;
      } catch (err) {
        lastErr = err;
      }
    }
    if (spec.strictPython) {
      throw lastErr instanceof Error ? lastErr : new Error("Python + XlsxWriter unavailable");
    }
    console.warn("[python-excel] Falling back to ExcelJS:", lastErr);
  } else if (spec.strictPython) {
    throw new Error(`Missing Python export script at ${scriptPath}`);
  }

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
 *   - Tab 1: "Tổng hợp theo ngày" (số lượng + tổng các cột số tiền / sum)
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

  // Giới hạn tối đa 60 tab ngày chi tiết (lấy các ngày gần nhất) để tệp Excel mở nhanh.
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

export function excelFileResponse(buffer: Buffer, filename: string): NextResponse {
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
