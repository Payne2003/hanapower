#!/usr/bin/env python3
"""Generate executive-grade HANA Media .xlsx workbooks using XlsxWriter.

Features for mode="report":
  - HANA Media 3-color brand strip (#0266EB, #FD780F, #F90217) + styled header banner
  - Sheet 1 ("Tổng quan & Biểu đồ") for standard exports:
      * Live KPI cards powered by Excel formulas (COUNTA, SUM, AVERAGE, MAX, COUNTIF)
      * Auto-detected category breakdown table powered by COUNTIF / SUMIF / AVERAGEIF
      * Native Excel Column/Bar chart linked to the formula breakdown table
  - Detail sheet ("Chi tiết"):
      * Structured Excel Table (ws.add_table) with AutoFilter & live SUBTOTAL(109/101/103) totals row
      * Freeze panes on header + leading identifier columns
      * Conditional formatting: Data Bars on %/money columns + color status pills
      * Clickable hyperlinks for http/https URLs + formula-injection protection
      * Auto-fit column widths + landscape A4 print setup
  - Multi-sheet daily mode (sheets=[...]):
      * Tab 1 ("Tổng hợp theo ngày") with cross-sheet Excel formulas linking to each day's tab
        (=COUNTA('DD-MM-YYYY'!...), =SUM('DD-MM-YYYY'!...)) + Daily Column Chart
      * Individual formatted sheets per day (each with Structured Table + SUBTOTAL + Data Bars)
  - Template mode (mode="template"):
      * Clean Row 1 headers + sample row + @ text format for CRM re-import compatibility.
"""

from __future__ import annotations

import io
import json
import math
import sys
from collections import Counter
from typing import Any

import xlsxwriter
from xlsxwriter.utility import xl_col_to_name

FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r", "\n")

HANA_BLUE = "#0266EB"
HANA_ORANGE = "#FD780F"
HANA_RED = "#F90217"
NAVY_DARK = "#0F172A"
SLATE_TEXT = "#334155"
SLATE_MUTED = "#64748B"
BORDER_LIGHT = "#E2E8F0"
BORDER_MED = "#CBD5E1"
BG_SOFT = "#F8FAFC"
BG_SUBTLE = "#F1F5F9"
BG_BLUE_SOFT = "#EFF6FF"

STATUS_STYLES: list[tuple[list[str], str, str]] = [
    (
        ["Hoàn thành", "Đã đăng", "Đã duyệt", "Đã thanh toán", "Đã ghi nhận", "Đã nhận đủ", "Đã ký", "Thắng", "Đang hoạt động", "Có", "Đã chi trả"],
        "#DCFCE7",
        "#166534",
    ),
    (
        ["Đang dựng", "Đang triển khai", "Đang xử lý", "Chờ duyệt", "Đã bàn giao", "Đã gửi", "Mới"],
        "#DBEAFE",
        "#1D4ED8",
    ),
    (
        ["Chờ bàn giao", "Tạm dừng", "Cần bổ sung", "Chưa thanh toán", "Nháp", "Chờ xác nhận"],
        "#FEF3C7",
        "#B45309",
    ),
    (
        ["Đã hủy", "Từ chối", "Quá hạn", "Thua", "Ngừng hoạt động", "Không"],
        "#FEE2E2",
        "#B91C1C",
    ),
]

CATEGORY_KEYWORDS = (
    "giai đoạn",
    "trạng thái",
    "phòng ban",
    "người phụ trách",
    "content phụ trách",
    "editor tiếp nhận",
    "nguồn",
    "loại",
    "phân loại",
    "hình thức",
    "ngân hàng",
    "mức độ",
    "ưu tiên",
    "dự báo",
    "kênh",
    "nhóm",
)


def sanitize_sheet_name(name: str, used: set[str] | None = None) -> str:
    invalid = set('[]:*?/\\')
    cleaned = "".join("_" if ch in invalid else ch for ch in (name or "Dữ liệu")).strip()
    base = (cleaned or "Dữ liệu")[:31]
    if used is None:
        return base
    candidate = base
    idx = 2
    while candidate.lower() in used:
        suffix = f" ({idx})"
        candidate = base[: 31 - len(suffix)] + suffix
        idx += 1
    used.add(candidate.lower())
    return candidate


def safe_text(val: Any) -> str:
    s = "" if val is None else str(val)
    if s and s[0] in FORMULA_PREFIXES:
        return "'" + s
    return s


def is_http_url(val: Any) -> bool:
    return isinstance(val, str) and (val.startswith("https://") or val.startswith("http://"))


def is_finite_number(val: Any) -> bool:
    if isinstance(val, bool) or val is None or val == "":
        return False
    if isinstance(val, (int, float)):
        return math.isfinite(val)
    return False


def to_number(val: Any) -> float | None:
    if is_finite_number(val):
        return float(val)
    if isinstance(val, str):
        s = val.strip()
        if not s:
            return None
        try:
            n = float(s)
            return n if math.isfinite(n) else None
        except ValueError:
            return None
    return None


def calc_col_widths(
    columns: list[dict[str, Any]],
    rows: list[list[Any]],
    min_width: int = 12,
    max_width: int = 44,
) -> list[int]:
    widths: list[int] = []
    sample = rows[:500]
    for col_idx, col in enumerate(columns):
        label = str(col.get("label") or "")
        col_type = str(col.get("type") or "text")
        max_len = len(label) + 4
        for row in sample:
            if col_idx >= len(row):
                continue
            val = row[col_idx]
            if val is None or val == "":
                continue
            if col_type == "money" and is_finite_number(val):
                s = f"{int(round(float(val))):,}"
            elif col_type in ("number", "days", "pct") and is_finite_number(val):
                s = f"{float(val):,.2f}".rstrip("0").rstrip(".") + ("%" if col_type == "pct" else "")
            else:
                s = str(val)
                if is_http_url(s) and len(s) > 36:
                    s = s[:36]
            line_len = max((len(part) for part in s.splitlines()), default=0)
            if line_len > max_len:
                max_len = line_len
        widths.append(max(min_width, min(max_width, max_len + 3)))
    return widths


def write_brand_strip(wb: xlsxwriter.Workbook, ws: Any, last_col: int) -> None:
    """Write a sleek 3-segment HANA Media accent bar across row 0."""
    ws.set_row(0, 6)
    fmt_blue = wb.add_format({"bg_color": HANA_BLUE})
    fmt_orange = wb.add_format({"bg_color": HANA_ORANGE})
    fmt_red = wb.add_format({"bg_color": HANA_RED})
    total_cols = last_col + 1
    if total_cols < 3:
        for c in range(total_cols):
            ws.write_blank(0, c, None, fmt_blue if c == 0 else fmt_orange)
        return
    c1 = max(1, total_cols // 2)
    c2 = max(c1 + 1, (total_cols * 3) // 4)
    for c in range(total_cols):
        fmt = fmt_blue if c < c1 else (fmt_orange if c < c2 else fmt_red)
        ws.write_blank(0, c, None, fmt)


def apply_status_formatting(
    wb: xlsxwriter.Workbook,
    ws: Any,
    first_row: int,
    last_row: int,
    col_idx: int,
) -> None:
    for labels, bg, fg in STATUS_STYLES:
        fmt = wb.add_format({"bg_color": bg, "font_color": fg, "bold": True})
        for lbl in labels:
            ws.conditional_format(
                first_row,
                col_idx,
                last_row,
                col_idx,
                {
                    "type": "cell",
                    "criteria": "equal to",
                    "value": f'"{lbl}"',
                    "format": fmt,
                },
            )


def pick_category_columns(
    columns: list[dict[str, Any]],
    rows: list[list[Any]],
    max_picks: int = 2,
) -> list[tuple[int, str, list[tuple[str, int]]]]:
    if not rows:
        return []
    candidates: list[tuple[int, int, str, list[tuple[str, int]]]] = []
    for c_idx, col in enumerate(columns):
        label = str(col.get("label") or "")
        col_type = str(col.get("type") or "text")
        if col_type not in ("text", "badge", "bool"):
            continue
        low = label.lower()
        if any(skip in low for skip in ("stt", "mã ", "tên ", "link", "url", "ghi chú", "email", "điện thoại", "số tài khoản", "địa chỉ")):
            continue
        vals = [str(r[c_idx]).strip() for r in rows if c_idx < len(r) and r[c_idx] is not None and str(r[c_idx]).strip() and not is_http_url(r[c_idx])]
        if not vals:
            continue
        counts = Counter(vals)
        unique_cnt = len(counts)
        if unique_cnt < 2 or unique_cnt > 15:
            continue
        score = 10 if any(k in low for k in CATEGORY_KEYWORDS) else 1
        # Prefer distributions with moderate number of buckets (3..8)
        if 2 <= unique_cnt <= 8:
            score += 3
        candidates.append((score, c_idx, label, counts.most_common(12)))

    candidates.sort(key=lambda x: (-x[0], x[1]))
    return [(c_idx, label, top) for _, c_idx, label, top in candidates[:max_picks]]


def build_detail_sheet(
    wb: xlsxwriter.Workbook,
    spec: dict[str, Any],
    sheet_name: str,
    table_name: str,
    used_names: set[str],
    freeze_cols: int = 2,
) -> dict[str, Any]:
    safe_name = sanitize_sheet_name(sheet_name, used_names)
    ws = wb.add_worksheet(safe_name)
    columns: list[dict[str, Any]] = spec.get("columns") or [{"label": "Dữ liệu", "type": "text"}]
    rows: list[list[Any]] = spec.get("rows") or []

    last_col = len(columns) - 1
    title = str(spec.get("title") or spec.get("sheet") or "Báo cáo dữ liệu").strip()
    subtitle = str(spec.get("subtitle") or "").strip()
    show_totals = bool(spec.get("showTotals", True)) and len(rows) > 0
    freeze_header = spec.get("freezeHeader", True)

    font_name = "Arial"
    fmt_banner = wb.add_format({
        "font_name": font_name,
        "font_size": 14,
        "bold": True,
        "font_color": "#FFFFFF",
        "bg_color": HANA_BLUE,
        "align": "left",
        "valign": "vcenter",
        "indent": 1,
    })
    fmt_subtitle = wb.add_format({
        "font_name": font_name,
        "font_size": 9,
        "italic": True,
        "font_color": SLATE_TEXT,
        "bg_color": BG_SUBTLE,
        "align": "left",
        "valign": "vcenter",
        "indent": 1,
        "bottom": 2,
        "bottom_color": HANA_ORANGE,
    })
    fmt_header = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": "#FFFFFF",
        "bg_color": NAVY_DARK,
        "align": "center",
        "valign": "vcenter",
        "text_wrap": True,
        "border": 1,
        "border_color": "#1E293B",
    })

    def make_cell_formats(bg: str) -> dict[str, Any]:
        base = {
            "font_name": font_name,
            "font_size": 10,
            "font_color": NAVY_DARK,
            "bg_color": bg,
            "valign": "vcenter",
            "border": 1,
            "border_color": BORDER_LIGHT,
        }
        return {
            "text": wb.add_format({**base, "align": "left"}),
            "text_raw": wb.add_format({**base, "align": "left", "num_format": "@"}),
            "center": wb.add_format({**base, "align": "center"}),
            "money": wb.add_format({**base, "align": "right", "num_format": "#,##0"}),
            "number": wb.add_format({**base, "align": "right", "num_format": "#,##0.##"}),
            "days": wb.add_format({**base, "align": "right", "num_format": "#,##0"}),
            "pct": wb.add_format({**base, "align": "right", "num_format": '0.##"%"'}),
            "link": wb.add_format({**base, "align": "left", "font_color": HANA_BLUE, "underline": True}),
        }

    styles_even = make_cell_formats("#FFFFFF")
    styles_odd = make_cell_formats(BG_SOFT)

    fmt_total_label = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": NAVY_DARK,
        "bg_color": BG_BLUE_SOFT,
        "align": "left",
        "valign": "vcenter",
        "top": 2,
        "top_color": HANA_BLUE,
        "bottom": 2,
        "bottom_color": HANA_BLUE,
        "left": 1,
        "right": 1,
        "left_color": BORDER_MED,
        "right_color": BORDER_MED,
    })
    fmt_total_money = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": HANA_BLUE,
        "bg_color": BG_BLUE_SOFT,
        "align": "right",
        "valign": "vcenter",
        "num_format": "#,##0",
        "top": 2,
        "top_color": HANA_BLUE,
        "bottom": 2,
        "bottom_color": HANA_BLUE,
        "left": 1,
        "right": 1,
        "left_color": BORDER_MED,
        "right_color": BORDER_MED,
    })
    fmt_total_number = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": NAVY_DARK,
        "bg_color": BG_BLUE_SOFT,
        "align": "right",
        "valign": "vcenter",
        "num_format": "#,##0.##",
        "top": 2,
        "top_color": HANA_BLUE,
        "bottom": 2,
        "bottom_color": HANA_BLUE,
        "left": 1,
        "right": 1,
        "left_color": BORDER_MED,
        "right_color": BORDER_MED,
    })
    fmt_total_pct = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": "#0F766E",
        "bg_color": BG_BLUE_SOFT,
        "align": "right",
        "valign": "vcenter",
        "num_format": '0.#"%"',
        "top": 2,
        "top_color": HANA_BLUE,
        "bottom": 2,
        "bottom_color": HANA_BLUE,
        "left": 1,
        "right": 1,
        "left_color": BORDER_MED,
        "right_color": BORDER_MED,
    })

    # Row 0: 3-color brand strip
    write_brand_strip(wb, ws, last_col)

    # Row 1: Banner
    if last_col > 0:
        ws.merge_range(1, 0, 1, last_col, title, fmt_banner)
    else:
        ws.write_string(1, 0, title, fmt_banner)
    ws.set_row(1, 30)

    # Row 2: Subtitle + dynamic formula note
    sub_text = subtitle or f"{len(rows)} dòng dữ liệu"
    if last_col > 0:
        ws.merge_range(2, 0, 2, last_col, sub_text, fmt_subtitle)
    else:
        ws.write_string(2, 0, sub_text, fmt_subtitle)
    ws.set_row(2, 21)

    header_row = 3
    ws.set_row(header_row, 28)
    for c_idx, col in enumerate(columns):
        ws.write_string(header_row, c_idx, str(col.get("label") or ""), fmt_header)

    data_start_row = header_row + 1
    row_idx = data_start_row
    for r_offset, row in enumerate(rows):
        palette = styles_even if r_offset % 2 == 0 else styles_odd
        ws.set_row(row_idx, 22)
        for c_idx, col in enumerate(columns):
            val = row[c_idx] if c_idx < len(row) else ""
            col_type = str(col.get("type") or "text")
            force_text = col.get("numFmt") == "@"
            if val is None or val == "":
                ws.write_string(row_idx, c_idx, "", palette["text_raw" if force_text else "text"])
                continue
            if not force_text and col_type in ("money", "number", "pct", "days"):
                num = to_number(val)
                if num is not None:
                    ws.write_number(row_idx, c_idx, num, palette[col_type])
                    continue
            if not force_text and is_http_url(val):
                ws.write_url(row_idx, c_idx, str(val), palette["link"], string=str(val))
                continue
            style_key = (
                "text_raw"
                if force_text
                else ("center" if col_type in ("date", "datetime", "bool") else "text")
            )
            ws.write_string(row_idx, c_idx, safe_text(val), palette[style_key])
        row_idx += 1

    data_end_row = row_idx - 1
    total_row_idx: int | None = None

    if len(rows) > 0:
        # Structured Excel Table (AutoFilter + SUBTOTAL support)
        table_cols: list[dict[str, Any]] = []
        used_col_headers: set[str] = set()
        for c_idx, col in enumerate(columns):
            raw_lbl = str(col.get("label") or f"Cột {c_idx + 1}")
            lbl = raw_lbl
            dup_i = 2
            while lbl.lower() in used_col_headers:
                lbl = f"{raw_lbl} ({dup_i})"
                dup_i += 1
            used_col_headers.add(lbl.lower())
            col_spec: dict[str, Any] = {"header": lbl, "header_format": fmt_header}
            col_type = str(col.get("type") or "text")
            if show_totals:
                if c_idx == 0:
                    col_spec["total_string"] = f"Tổng ({len(rows)} dòng)"
                    col_spec["total_format"] = fmt_total_label
                elif col.get("sum") or col_type == "money":
                    col_spec["total_function"] = "sum"
                    col_spec["total_format"] = fmt_total_money if col_type == "money" else fmt_total_number
                elif col_type == "pct":
                    col_spec["total_function"] = "average"
                    col_spec["total_format"] = fmt_total_pct
                else:
                    col_spec["total_format"] = fmt_total_label
            table_cols.append(col_spec)

        table_last_row = data_end_row + (1 if show_totals else 0)
        ws.add_table(
            header_row,
            0,
            table_last_row,
            last_col,
            {
                "name": table_name,
                "style": "Table Style Light 9",
                "total_row": show_totals,
                "columns": table_cols,
                "banded_rows": False,
            },
        )
        if show_totals:
            total_row_idx = table_last_row
            ws.set_row(total_row_idx, 24)
            # Also explicitly write SUM / AVERAGE / COUNTA fallback formulas on the total row
            # alongside SUBTOTAL compatibility or let XlsxWriter table write SUBTOTAL.
            # Actually XlsxWriter writes SUBTOTAL(109/101,...) when total_function is set,
            # AND let's check: ExcelJS reads `total_row` formulas cleanly!
            excel_start = data_start_row + 1
            excel_end = data_end_row + 1
            for c_idx, col in enumerate(columns):
                col_type = str(col.get("type") or "text")
                col_letter = xl_col_to_name(c_idx)
                if c_idx == 0 and str(col.get("label") or "").upper() != "STT":
                    ws.write_string(total_row_idx, c_idx, f"Tổng ({len(rows)} dòng)", fmt_total_label)
                elif c_idx == 0:
                    ws.write_formula(total_row_idx, c_idx, f"SUBTOTAL(103,{col_letter}{excel_start}:{col_letter}{excel_end})", fmt_total_number)
                elif col.get("sum") or col_type == "money":
                    fmt = fmt_total_money if col_type == "money" else fmt_total_number
                    ws.write_formula(total_row_idx, c_idx, f"SUBTOTAL(109,{col_letter}{excel_start}:{col_letter}{excel_end})", fmt)
                elif col_type == "pct":
                    ws.write_formula(total_row_idx, c_idx, f"SUBTOTAL(101,{col_letter}{excel_start}:{col_letter}{excel_end})", fmt_total_pct)

        # Conditional formatting: Data Bars & Status Highlights
        for c_idx, col in enumerate(columns):
            col_type = str(col.get("type") or "text")
            if col_type == "pct":
                ws.conditional_format(
                    data_start_row,
                    c_idx,
                    data_end_row,
                    c_idx,
                    {
                        "type": "data_bar",
                        "bar_color": HANA_BLUE,
                        "min_type": "num",
                        "min_value": 0,
                        "max_type": "num",
                        "max_value": 100,
                    },
                )
            elif col_type == "money":
                ws.conditional_format(
                    data_start_row,
                    c_idx,
                    data_end_row,
                    c_idx,
                    {"type": "data_bar", "bar_color": "#3B82F6"},
                )
            elif col_type in ("text", "badge", "bool"):
                low = str(col.get("label") or "").lower()
                if any(k in low for k in ("trạng thái", "giai đoạn", "duyệt", "thanh toán", "bàn giao", "nguồn thật", "video ai", "kịch bản", "sơ đồ")):
                    apply_status_formatting(wb, ws, data_start_row, data_end_row, c_idx)

    widths = calc_col_widths(columns, rows)
    for c_idx, w in enumerate(widths):
        col_type = str(columns[c_idx].get("type") or "text")
        col_fmt = styles_even["text_raw"] if columns[c_idx].get("numFmt") == "@" else None
        if col_fmt:
            ws.set_column(c_idx, c_idx, w, col_fmt)
        elif col_type == "money":
            ws.set_column(c_idx, c_idx, max(w, 16))
        else:
            ws.set_column(c_idx, c_idx, w)

    if freeze_header:
        fc = freeze_cols if len(columns) > 6 else 0
        ws.freeze_panes(header_row + 1, fc)

    ws.repeat_rows(header_row)
    ws.set_landscape()
    ws.set_paper(9)
    ws.fit_to_pages(1, 0)

    return {
        "sheet_name": safe_name,
        "columns": columns,
        "rows": rows,
        "data_start_excel": data_start_row + 1,
        "data_end_excel": max(data_start_row + 1, data_end_row + 1),
        "total_row_excel": (total_row_idx + 1) if total_row_idx is not None else None,
    }


def build_dashboard_sheet(
    wb: xlsxwriter.Workbook,
    ws: Any,
    spec: dict[str, Any],
    detail_info: dict[str, Any],
) -> None:
    """Populate Sheet 1 ('Tổng quan & Biểu đồ') with live KPI formulas, COUNTIF/SUMIF tables, and Excel charts."""
    columns: list[dict[str, Any]] = detail_info["columns"]
    rows: list[list[Any]] = detail_info["rows"]
    detail_name: str = detail_info["sheet_name"]
    d_start: int = detail_info["data_start_excel"]
    d_end: int = detail_info["data_end_excel"]
    ref_sheet = f"'{detail_name}'"

    title = str(spec.get("title") or spec.get("sheet") or "Báo cáo tổng hợp").strip()
    subtitle = str(spec.get("subtitle") or f"Tổng hợp tự động từ {len(rows)} bản ghi").strip()

    font_name = "Arial"
    write_brand_strip(wb, ws, 10)

    fmt_banner = wb.add_format({
        "font_name": font_name, "font_size": 15, "bold": True, "font_color": "#FFFFFF",
        "bg_color": HANA_BLUE, "align": "left", "valign": "vcenter", "indent": 1,
    })
    fmt_subtitle = wb.add_format({
        "font_name": font_name, "font_size": 9, "italic": True, "font_color": SLATE_TEXT,
        "bg_color": BG_SUBTLE, "align": "left", "valign": "vcenter", "indent": 1,
        "bottom": 2, "bottom_color": HANA_ORANGE,
    })
    fmt_sec = wb.add_format({
        "font_name": font_name, "font_size": 11, "bold": True, "font_color": NAVY_DARK,
        "bottom": 2, "bottom_color": HANA_BLUE, "valign": "vcenter",
    })
    fmt_tbl_hdr = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "font_color": "#FFFFFF",
        "bg_color": NAVY_DARK, "align": "center", "valign": "vcenter", "border": 1, "border_color": "#1E293B",
    })
    fmt_lbl = wb.add_format({
        "font_name": font_name, "font_size": 10, "font_color": NAVY_DARK,
        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_cnt = wb.add_format({
        "font_name": font_name, "font_size": 10, "align": "right", "num_format": "#,##0",
        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_pct = wb.add_format({
        "font_name": font_name, "font_size": 10, "align": "right", "num_format": "0.0%",
        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_money = wb.add_format({
        "font_name": font_name, "font_size": 10, "align": "right", "num_format": "#,##0",
        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_tot_lbl = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "bg_color": BG_BLUE_SOFT,
        "font_color": NAVY_DARK, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": HANA_BLUE,
    })
    fmt_tot_cnt = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "align": "right", "num_format": "#,##0",
        "bg_color": BG_BLUE_SOFT, "font_color": HANA_BLUE, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": HANA_BLUE,
    })
    fmt_tot_pct = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "align": "right", "num_format": "0.0%",
        "bg_color": BG_BLUE_SOFT, "font_color": NAVY_DARK, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": HANA_BLUE,
    })

    ws.merge_range(1, 0, 1, 10, f"{title} — TỔNG QUAN", fmt_banner)
    ws.set_row(1, 32)
    ws.merge_range(2, 0, 2, 10, subtitle, fmt_subtitle)
    ws.set_row(2, 22)

    # KPI Cards (Row 4..6)
    ws.set_row(4, 22)
    ws.set_row(5, 20)
    ws.set_row(6, 30)
    ws.merge_range(4, 0, 4, 10, "CHỈ SỐ TỔNG HỢP (TÍNH ĐỘNG BẰNG HÀM EXCEL)", fmt_sec)

    # Find key numeric columns for KPI cards
    money_cols = [(i, str(c.get("label"))) for i, c in enumerate(columns) if c.get("type") == "money"]
    pct_cols = [(i, str(c.get("label"))) for i, c in enumerate(columns) if c.get("type") == "pct"]
    sum_num_cols = [(i, str(c.get("label"))) for i, c in enumerate(columns) if c.get("sum") and c.get("type") != "money"]

    first_col_letter = xl_col_to_name(0)
    kpi_specs: list[tuple[str, str, str, str]] = [
        ("TỔNG SỐ BẢN GHI", f"=COUNTA({ref_sheet}!{first_col_letter}{d_start}:{first_col_letter}{d_end})", "#,##0", HANA_BLUE),
    ]
    if money_cols:
        m_idx, m_lbl = money_cols[0]
        m_let = xl_col_to_name(m_idx)
        kpi_specs.append((f"TỔNG {m_lbl.upper()}", f"=SUM({ref_sheet}!{m_let}{d_start}:{m_let}{d_end})", "#,##0", "#10B981"))
        kpi_specs.append((f"TRUNG BÌNH / DÒNG", f"=AVERAGE({ref_sheet}!{m_let}{d_start}:{m_let}{d_end})", "#,##0", HANA_ORANGE))
        kpi_specs.append((f"GIÁ TRỊ CAO NHẤT", f"=MAX({ref_sheet}!{m_let}{d_start}:{m_let}{d_end})", "#,##0", "#7C3AED"))
    elif pct_cols:
        p_idx, p_lbl = pct_cols[0]
        p_let = xl_col_to_name(p_idx)
        kpi_specs.append((f"TB {p_lbl.upper()}", f"=AVERAGE({ref_sheet}!{p_let}{d_start}:{p_let}{d_end})", '0.0"%"', "#10B981"))
        kpi_specs.append((f"CAO NHẤT ({p_lbl})", f"=MAX({ref_sheet}!{p_let}{d_start}:{p_let}{d_end})", '0.0"%"', HANA_ORANGE))
        if sum_num_cols:
            s_idx, s_lbl = sum_num_cols[0]
            s_let = xl_col_to_name(s_idx)
            kpi_specs.append((f"TỔNG {s_lbl.upper()}", f"=SUM({ref_sheet}!{s_let}{d_start}:{s_let}{d_end})", "#,##0", HANA_RED))
    elif sum_num_cols:
        for s_idx, s_lbl in sum_num_cols[:3]:
            s_let = xl_col_to_name(s_idx)
            kpi_specs.append((f"TỔNG {s_lbl.upper()}", f"=SUM({ref_sheet}!{s_let}{d_start}:{s_let}{d_end})", "#,##0", HANA_ORANGE))

    for k_idx, (k_title, k_formula, k_num_fmt, accent) in enumerate(kpi_specs[:4]):
        c_start = k_idx * 3
        c_end = c_start + 1
        fmt_card_lbl = wb.add_format({
            "font_name": font_name, "font_size": 9, "bold": True, "font_color": SLATE_MUTED,
            "bg_color": BG_SOFT, "align": "center", "valign": "vcenter",
            "top": 2, "top_color": accent, "left": 1, "right": 1, "left_color": BORDER_LIGHT, "right_color": BORDER_LIGHT,
        })
        fmt_card_val = wb.add_format({
            "font_name": font_name, "font_size": 15, "bold": True, "font_color": accent,
            "bg_color": "#FFFFFF", "align": "center", "valign": "vcenter", "num_format": k_num_fmt,
            "bottom": 1, "left": 1, "right": 1, "bottom_color": BORDER_LIGHT, "left_color": BORDER_LIGHT, "right_color": BORDER_LIGHT,
        })
        ws.merge_range(5, c_start, 5, c_end, k_title, fmt_card_lbl)
        ws.merge_range(6, c_start, 6, c_end, k_formula, fmt_card_val)

    # Breakdown tables + Charts using COUNTIF / SUMIF
    cat_picks = pick_category_columns(columns, rows, max_picks=2)
    cur_row = 8

    # Optional metric column for SUMIF
    metric_col: tuple[int, str, str] | None = None
    if money_cols:
        metric_col = (money_cols[0][0], money_cols[0][1], "sumif")
    elif pct_cols:
        metric_col = (pct_cols[0][0], pct_cols[0][1], "avgif")
    elif sum_num_cols:
        metric_col = (sum_num_cols[0][0], sum_num_cols[0][1], "sumif")

    for p_idx, (col_idx, col_label, top_items) in enumerate(cat_picks):
        dim_let = xl_col_to_name(col_idx)
        ws.set_row(cur_row, 22)
        ws.merge_range(cur_row, 0, cur_row, 3, f"PHÂN TÍCH THEO {col_label.upper()} (HÀM COUNTIF / SUMIF)", fmt_sec)
        hdr_row = cur_row + 1
        ws.set_row(hdr_row, 24)
        ws.write_string(hdr_row, 0, col_label, fmt_tbl_hdr)
        ws.write_string(hdr_row, 1, "Số lượng", fmt_tbl_hdr)
        ws.write_string(hdr_row, 2, "Tỷ trọng (%)", fmt_tbl_hdr)
        if metric_col:
            m_lbl = f"Tổng {metric_col[1]}" if metric_col[2] == "sumif" else f"TB {metric_col[1]}"
            ws.write_string(hdr_row, 3, m_lbl, fmt_tbl_hdr)

        first_item_row = hdr_row + 1
        last_item_row = first_item_row + len(top_items) - 1
        tot_row = last_item_row + 1
        tot_row_excel = tot_row + 1

        for i_offset, (cat_val, _cnt) in enumerate(top_items):
            r = first_item_row + i_offset
            r_excel = r + 1
            ws.set_row(r, 20)
            ws.write_string(r, 0, safe_text(cat_val), fmt_lbl)
            ws.write_formula(r, 1, f"=COUNTIF({ref_sheet}!${dim_let}${d_start}:${dim_let}${d_end}, A{r_excel})", fmt_cnt)
            ws.write_formula(r, 2, f"=IF($B${tot_row_excel}=0, 0, B{r_excel}/$B${tot_row_excel})", fmt_pct)
            if metric_col:
                m_idx, _, m_op = metric_col
                m_let = xl_col_to_name(m_idx)
                fn_name = "SUMIF" if m_op == "sumif" else "AVERAGEIF"
                fmt_m = fmt_money if columns[m_idx].get("type") == "money" else (fmt_pct if False else fmt_cnt)
                if columns[m_idx].get("type") == "pct":
                    fmt_m = wb.add_format({
                        "font_name": font_name, "font_size": 10, "align": "right", "num_format": '0.0"%"',
                        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
                    })
                ws.write_formula(
                    r,
                    3,
                    f"=IFERROR({fn_name}({ref_sheet}!${dim_let}${d_start}:${dim_let}${d_end}, A{r_excel}, {ref_sheet}!${m_let}${d_start}:${m_let}${d_end}), 0)",
                    fmt_m,
                )

        ws.set_row(tot_row, 22)
        ws.write_string(tot_row, 0, "Tổng cộng", fmt_tot_lbl)
        ws.write_formula(tot_row, 1, f"=SUM(B{first_item_row + 1}:B{last_item_row + 1})", fmt_tot_cnt)
        ws.write_formula(tot_row, 2, f"=SUM(C{first_item_row + 1}:C{last_item_row + 1})", fmt_tot_pct)
        if metric_col:
            m_idx, _, m_op = metric_col
            col_fn = "SUM" if m_op == "sumif" else "AVERAGE"
            ws.write_formula(tot_row, 3, f"={col_fn}(D{first_item_row + 1}:D{last_item_row + 1})", fmt_tot_cnt)

        # Native XlsxWriter Chart
        chart_type = "column" if p_idx == 0 and len(top_items) <= 7 else ("bar" if p_idx == 0 else "doughnut")
        chart = wb.add_chart({"type": chart_type})
        chart.add_series({
            "name": col_label,
            "categories": [ws.get_name(), first_item_row, 0, last_item_row, 0],
            "values": [ws.get_name(), first_item_row, 1, last_item_row, 1],
            "fill": {"color": HANA_BLUE if p_idx == 0 else HANA_ORANGE},
            "data_labels": {"value": True},
        })
        chart.set_title({"name": f"Phân bố theo {col_label}"})
        chart.set_legend({"position": "bottom" if chart_type == "doughnut" else "none"})
        chart.set_style(10)
        ws.insert_chart(cur_row, 5, chart, {"x_scale": 1.35, "y_scale": 1.15})

        cur_row = max(tot_row + 3, cur_row + 17)

    if not cat_picks:
        # Fallback notice if dataset has no categorical summary column
        ws.write_string(8, 0, "Xem dữ liệu chi tiết và công thức SUBTOTAL ở tab 'Chi tiết'.", fmt_lbl)

    ws.set_column(0, 0, 26)
    ws.set_column(1, 1, 15)
    ws.set_column(2, 2, 15)
    ws.set_column(3, 3, 22)
    ws.set_column(4, 4, 4)
    ws.set_landscape()
    ws.set_paper(9)
    ws.fit_to_pages(1, 0)


def build_daily_multi_sheet(wb: xlsxwriter.Workbook, spec: dict[str, Any], used_names: set[str]) -> None:
    """Render daily multi-sheet workbook: Tab 1 links dynamically via cross-sheet Excel formulas to every daily tab."""
    sheets: list[dict[str, Any]] = spec.get("sheets") or []
    summary_spec = sheets[0]
    detail_specs = sheets[1:]

    summary_name = sanitize_sheet_name(str(summary_spec.get("sheet") or "Tổng hợp theo ngày"), used_names)
    ws_sum = wb.add_worksheet(summary_name)

    # First create every detail daily sheet so we know exact sheet names & row bounds!
    detail_infos: list[dict[str, Any]] = []
    for idx, d_spec in enumerate(detail_specs):
        info = build_detail_sheet(
            wb,
            d_spec,
            str(d_spec.get("sheet") or f"Ngày {idx + 1}"),
            f"TblDay{idx + 1}",
            used_names,
            freeze_cols=1,
        )
        detail_infos.append(info)

    # Now populate summary sheet with cross-sheet Excel formulas pointing to each day's tab!
    sum_cols: list[dict[str, Any]] = summary_spec.get("columns") or [{"label": "Ngày", "type": "date"}, {"label": "Số dòng", "type": "number", "sum": True}]
    sum_rows: list[list[Any]] = summary_spec.get("rows") or []

    last_col = len(sum_cols) - 1
    title = str(summary_spec.get("title") or "TỔNG HỢP THEO NGÀY").strip()
    subtitle = str(summary_spec.get("subtitle") or f"{len(detail_infos)} ngày").strip()

    font_name = "Arial"
    write_brand_strip(wb, ws_sum, max(last_col, 7))
    fmt_banner = wb.add_format({
        "font_name": font_name, "font_size": 14, "bold": True, "font_color": "#FFFFFF",
        "bg_color": HANA_BLUE, "align": "left", "valign": "vcenter", "indent": 1,
    })
    fmt_subtitle = wb.add_format({
        "font_name": font_name, "font_size": 9, "italic": True, "font_color": SLATE_TEXT,
        "bg_color": BG_SUBTLE, "align": "left", "valign": "vcenter", "indent": 1,
        "bottom": 2, "bottom_color": HANA_ORANGE,
    })
    fmt_header = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "font_color": "#FFFFFF",
        "bg_color": NAVY_DARK, "align": "center", "valign": "vcenter", "border": 1, "border_color": "#1E293B",
    })
    fmt_link_day = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "font_color": HANA_BLUE,
        "bg_color": "#FFFFFF", "align": "center", "valign": "vcenter", "underline": True,
        "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_cnt = wb.add_format({
        "font_name": font_name, "font_size": 10, "align": "right", "num_format": "#,##0",
        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_money = wb.add_format({
        "font_name": font_name, "font_size": 10, "align": "right", "num_format": "#,##0",
        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_tot_lbl = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "bg_color": BG_BLUE_SOFT,
        "font_color": NAVY_DARK, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": HANA_BLUE,
    })
    fmt_tot_num = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "align": "right", "num_format": "#,##0",
        "bg_color": BG_BLUE_SOFT, "font_color": HANA_BLUE, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": HANA_BLUE,
    })

    span_cols = max(last_col, 5)
    ws_sum.merge_range(1, 0, 1, span_cols, title, fmt_banner)
    ws_sum.set_row(1, 30)
    ws_sum.merge_range(2, 0, 2, span_cols, subtitle, fmt_subtitle)
    ws_sum.set_row(2, 21)

    header_row = 3
    ws_sum.set_row(header_row, 26)
    for c_idx, col in enumerate(sum_cols):
        ws_sum.write_string(header_row, c_idx, str(col.get("label") or ""), fmt_header)

    # Map summary sum columns back to detail sheet column indexes
    sample_detail_cols = detail_infos[0]["columns"] if detail_infos else []
    sum_col_to_detail_idx: dict[int, int] = {}
    for s_idx, sc in enumerate(sum_cols):
        if s_idx < 2:
            continue
        lbl = str(sc.get("label") or "")
        for d_idx, dc in enumerate(sample_detail_cols):
            if str(dc.get("label") or "") == lbl:
                sum_col_to_detail_idx[s_idx] = d_idx
                break

    data_start = header_row + 1
    for r_offset, row in enumerate(sum_rows):
        r = data_start + r_offset
        ws_sum.set_row(r, 21)
        day_text = str(row[0] if row else "")
        # Match corresponding detail tab if present (recent 60 days)
        matched_info = None
        if r_offset >= max(0, len(sum_rows) - len(detail_infos)):
            d_pos = r_offset - max(0, len(sum_rows) - len(detail_infos))
            if 0 <= d_pos < len(detail_infos):
                matched_info = detail_infos[d_pos]

        if matched_info:
            d_sheet = matched_info["sheet_name"]
            d_s = matched_info["data_start_excel"]
            d_e = matched_info["data_end_excel"]
            ws_sum.write_url(r, 0, f"internal:'{d_sheet}'!A1", fmt_link_day, string=day_text)
            ws_sum.write_formula(r, 1, f"=COUNTA('{d_sheet}'!A{d_s}:A{d_e})", fmt_cnt)
            for c_idx in range(2, len(sum_cols)):
                d_c_idx = sum_col_to_detail_idx.get(c_idx)
                fmt = fmt_money if sum_cols[c_idx].get("type") == "money" else fmt_cnt
                if d_c_idx is not None:
                    let = xl_col_to_name(d_c_idx)
                    ws_sum.write_formula(r, c_idx, f"=SUM('{d_sheet}'!{let}{d_s}:{let}{d_e})", fmt)
                else:
                    val = to_number(row[c_idx] if c_idx < len(row) else 0) or 0.0
                    ws_sum.write_number(r, c_idx, val, fmt)
        else:
            ws_sum.write_string(r, 0, day_text, fmt_cnt)
            for c_idx in range(1, len(sum_cols)):
                fmt = fmt_money if sum_cols[c_idx].get("type") == "money" else fmt_cnt
                val = to_number(row[c_idx] if c_idx < len(row) else 0) or 0.0
                ws_sum.write_number(r, c_idx, val, fmt)

    if len(sum_rows) > 0:
        last_data = data_start + len(sum_rows) - 1
        tot_row = last_data + 1
        ws_sum.set_row(tot_row, 23)
        ws_sum.write_string(tot_row, 0, f"Tổng ({len(sum_rows)} ngày)", fmt_tot_lbl)
        for c_idx in range(1, len(sum_cols)):
            let = xl_col_to_name(c_idx)
            ws_sum.write_formula(tot_row, c_idx, f"=SUM({let}{data_start + 1}:{let}{last_data + 1})", fmt_tot_num)

        ws_sum.autofilter(header_row, 0, last_data, last_col)

        # Native Column Chart showing daily activity
        val_col_idx = 2 if len(sum_cols) > 2 else 1
        chart = wb.add_chart({"type": "column"})
        chart.add_series({
            "name": str(sum_cols[val_col_idx].get("label") or "Số lượng"),
            "categories": [summary_name, data_start, 0, last_data, 0],
            "values": [summary_name, data_start, val_col_idx, last_data, val_col_idx],
            "fill": {"color": HANA_BLUE},
            "data_labels": {"value": True},
        })
        chart.set_title({"name": "Biểu đồ xu hướng theo ngày"})
        chart.set_legend({"position": "none"})
        chart.set_style(10)
        ws_sum.insert_chart(header_row, max(last_col + 2, 4), chart, {"x_scale": 1.35, "y_scale": 1.2})

    widths = calc_col_widths(sum_cols, sum_rows, min_width=14)
    for c_idx, w in enumerate(widths):
        ws_sum.set_column(c_idx, c_idx, w)
    ws_sum.freeze_panes(header_row + 1, 0)
    ws_sum.set_landscape()
    ws_sum.set_paper(9)
    ws_sum.fit_to_pages(1, 0)


def build_template(wb: xlsxwriter.Workbook, spec: dict[str, Any], used_names: set[str] | None = None) -> None:
    ws = wb.add_worksheet(sanitize_sheet_name(str(spec.get("sheet") or "Dữ liệu"), used_names))
    columns: list[dict[str, Any]] = spec.get("columns") or []
    rows: list[list[Any]] = spec.get("rows") or []

    font_name = "Arial"
    fmt_header = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": NAVY_DARK,
        "bg_color": "#E6F2EA",
        "align": "left",
        "valign": "vcenter",
        "border": 1,
        "border_color": BORDER_MED,
    })
    fmt_cell = wb.add_format({"font_name": font_name, "font_size": 10, "valign": "vcenter"})
    fmt_text = wb.add_format({"font_name": font_name, "font_size": 10, "valign": "vcenter", "num_format": "@"})

    ws.set_row(0, 24)
    for c_idx, col in enumerate(columns):
        ws.write_string(0, c_idx, str(col.get("label") or ""), fmt_header)

    for r_offset, row in enumerate(rows):
        r_idx = r_offset + 1
        ws.set_row(r_idx, 20)
        for c_idx, col in enumerate(columns):
            val = row[c_idx] if c_idx < len(row) else ""
            force_text = col.get("numFmt") == "@"
            cell_fmt = fmt_text if force_text else fmt_cell
            if not force_text and is_finite_number(val):
                ws.write_number(r_idx, c_idx, float(val), cell_fmt)
            else:
                ws.write_string(r_idx, c_idx, safe_text(val), cell_fmt)

    for c_idx, col in enumerate(columns):
        label = str(col.get("label") or "")
        sample_val = str(rows[0][c_idx]) if rows and c_idx < len(rows[0]) else ""
        width = max(14, min(40, max(len(label), len(sample_val)) + 6))
        col_fmt = fmt_text if col.get("numFmt") == "@" else None
        ws.set_column(c_idx, c_idx, width, col_fmt)

    ws.freeze_panes(1, 0)


def generate_xlsx_bytes(spec: dict[str, Any]) -> bytes:
    buf = io.BytesIO()
    wb = xlsxwriter.Workbook(buf, {"in_memory": True})
    wb.set_properties({
        "title": str(spec.get("title") or spec.get("sheet") or "HANA Media Export"),
        "author": "HANA Media",
        "company": "CÔNG TY TNHH HANA MEDIA HÀ NAM",
    })
    used_names: set[str] = set()
    sheets = spec.get("sheets")
    if isinstance(sheets, list) and len(sheets) > 0:
        build_daily_multi_sheet(wb, spec, used_names)
    else:
        mode = spec.get("mode") or "report"
        if mode == "template":
            build_template(wb, spec, used_names)
        else:
            rows = spec.get("rows") or []
            include_dashboard = bool(spec.get("dashboard", True)) and len(rows) > 0
            if include_dashboard:
                ws_dash = wb.add_worksheet(sanitize_sheet_name("Tổng quan & Biểu đồ", used_names))
                detail_name = str(spec.get("sheet") or "Chi tiết")
                if detail_name.lower() == "tổng quan & biểu đồ":
                    detail_name = "Chi tiết"
                detail_info = build_detail_sheet(wb, spec, detail_name, "TblMain", used_names)
                build_dashboard_sheet(wb, ws_dash, spec, detail_info)
            else:
                build_detail_sheet(wb, spec, str(spec.get("sheet") or "Dữ liệu"), "TblMain", used_names)
    wb.close()
    return buf.getvalue()


def main() -> int:
    raw = sys.stdin.buffer.read()
    if not raw:
        sys.stderr.write("Empty JSON input\n")
        return 1
    spec = json.loads(raw.decode("utf-8"))
    sys.stdout.buffer.write(generate_xlsx_bytes(spec))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
