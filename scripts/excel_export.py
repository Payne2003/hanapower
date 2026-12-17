#!/usr/bin/env python3
"""Generate styled HANA Media .xlsx workbooks using XlsxWriter.

Reads a UTF-8 JSON specification from stdin and writes raw .xlsx bytes to stdout.
Supports two modes:
  - "report": Banner title, subtitle, styled table header, autofilter, freeze panes,
              typed columns (money/number/pct/days/date/datetime/bool/badge/text),
              formula-injection protection, auto-fit widths, and optional =SUM() totals.
  - "template": Clean import template with Row 1 headers, sample row, and @ text format
                for phone / tax_code / date-of-birth columns.
"""

from __future__ import annotations

import io
import json
import math
import sys
from typing import Any

import xlsxwriter
from xlsxwriter.utility import xl_col_to_name

FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r", "\n")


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
    max_width: int = 42,
) -> list[int]:
    widths: list[int] = []
    sample = rows[:500]
    for col_idx, col in enumerate(columns):
        label = str(col.get("label") or "")
        col_type = str(col.get("type") or "text")
        max_len = len(label) + 4  # room for autofilter arrow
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
            # Use longest line if multiline
            line_len = max((len(part) for part in s.splitlines()), default=0)
            if line_len > max_len:
                max_len = line_len
        widths.append(max(min_width, min(max_width, max_len + 3)))
    return widths


def build_report(wb: xlsxwriter.Workbook, spec: dict[str, Any], used_names: set[str] | None = None) -> None:
    ws = wb.add_worksheet(sanitize_sheet_name(str(spec.get("sheet") or "Dữ liệu"), used_names))
    columns: list[dict[str, Any]] = spec.get("columns") or []
    rows: list[list[Any]] = spec.get("rows") or []
    if not columns:
        columns = [{"label": "Dữ liệu", "type": "text"}]

    last_col = len(columns) - 1
    title = str(spec.get("title") or spec.get("sheet") or "Báo cáo dữ liệu").strip()
    subtitle = str(spec.get("subtitle") or "").strip()
    show_totals = bool(spec.get("showTotals")) and len(rows) > 0
    freeze_header = spec.get("freezeHeader", True)
    auto_filter = spec.get("autoFilter", True) and len(rows) > 0

    font_name = "Arial"

    fmt_banner = wb.add_format({
        "font_name": font_name,
        "font_size": 13,
        "bold": True,
        "font_color": "#FFFFFF",
        "bg_color": "#0266EB",
        "align": "left",
        "valign": "vcenter",
        "indent": 1,
    })
    fmt_subtitle = wb.add_format({
        "font_name": font_name,
        "font_size": 9,
        "italic": True,
        "font_color": "#334155",
        "bg_color": "#F1F5F9",
        "align": "left",
        "valign": "vcenter",
        "indent": 1,
        "bottom": 1,
        "bottom_color": "#CBD5E1",
    })
    fmt_header = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": "#FFFFFF",
        "bg_color": "#0F172A",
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
            "font_color": "#0F172A",
            "bg_color": bg,
            "valign": "vcenter",
            "border": 1,
            "border_color": "#E2E8F0",
        }
        return {
            "text": wb.add_format({**base, "align": "left"}),
            "text_raw": wb.add_format({**base, "align": "left", "num_format": "@"}),
            "center": wb.add_format({**base, "align": "center"}),
            "money": wb.add_format({**base, "align": "right", "num_format": "#,##0"}),
            "number": wb.add_format({**base, "align": "right", "num_format": "#,##0.##"}),
            "days": wb.add_format({**base, "align": "right", "num_format": "#,##0"}),
            "pct": wb.add_format({**base, "align": "right", "num_format": '0.##"%"'}),
        }

    styles_even = make_cell_formats("#FFFFFF")
    styles_odd = make_cell_formats("#F8FAFC")

    fmt_total_label = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": "#0F172A",
        "bg_color": "#EFF6FF",
        "align": "left",
        "valign": "vcenter",
        "top": 2,
        "top_color": "#0266EB",
        "bottom": 2,
        "bottom_color": "#0266EB",
        "left": 1,
        "right": 1,
        "left_color": "#CBD5E1",
        "right_color": "#CBD5E1",
    })
    fmt_total_money = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": "#0266EB",
        "bg_color": "#EFF6FF",
        "align": "right",
        "valign": "vcenter",
        "num_format": "#,##0",
        "top": 2,
        "top_color": "#0266EB",
        "bottom": 2,
        "bottom_color": "#0266EB",
        "left": 1,
        "right": 1,
        "left_color": "#CBD5E1",
        "right_color": "#CBD5E1",
    })
    fmt_total_number = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": "#0F172A",
        "bg_color": "#EFF6FF",
        "align": "right",
        "valign": "vcenter",
        "num_format": "#,##0.##",
        "top": 2,
        "top_color": "#0266EB",
        "bottom": 2,
        "bottom_color": "#0266EB",
        "left": 1,
        "right": 1,
        "left_color": "#CBD5E1",
        "right_color": "#CBD5E1",
    })

    row_idx = 0
    if last_col > 0:
        ws.merge_range(row_idx, 0, row_idx, last_col, title, fmt_banner)
    else:
        ws.write(row_idx, 0, title, fmt_banner)
    ws.set_row(row_idx, 28)
    row_idx += 1

    if subtitle:
        if last_col > 0:
            ws.merge_range(row_idx, 0, row_idx, last_col, subtitle, fmt_subtitle)
        else:
            ws.write(row_idx, 0, subtitle, fmt_subtitle)
        ws.set_row(row_idx, 20)
        row_idx += 1

    header_row = row_idx
    ws.set_row(header_row, 26)
    for c_idx, col in enumerate(columns):
        ws.write_string(header_row, c_idx, str(col.get("label") or ""), fmt_header)
    row_idx += 1

    data_start_row = row_idx
    for r_offset, row in enumerate(rows):
        palette = styles_even if r_offset % 2 == 0 else styles_odd
        ws.set_row(row_idx, 21)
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
            style_key = (
                "text_raw"
                if force_text
                else ("center" if col_type in ("date", "datetime", "bool") else "text")
            )
            ws.write_string(row_idx, c_idx, safe_text(val), palette[style_key])
        row_idx += 1

    data_end_row = row_idx - 1

    if show_totals:
        has_sum_col = any(bool(col.get("sum")) for col in columns)
        if has_sum_col:
            ws.set_row(row_idx, 24)
            excel_start = data_start_row + 1
            excel_end = data_end_row + 1
            for c_idx, col in enumerate(columns):
                if c_idx == 0:
                    ws.write_string(row_idx, c_idx, f"Tổng ({len(rows)} dòng)", fmt_total_label)
                elif col.get("sum"):
                    col_letter = xl_col_to_name(c_idx)
                    col_type = str(col.get("type") or "number")
                    fmt = fmt_total_money if col_type == "money" else fmt_total_number
                    ws.write_formula(row_idx, c_idx, f"=SUM({col_letter}{excel_start}:{col_letter}{excel_end})", fmt)
                else:
                    ws.write_string(row_idx, c_idx, "", fmt_total_label)
            row_idx += 1

    widths = calc_col_widths(columns, rows)
    for c_idx, w in enumerate(widths):
        col_type = str(columns[c_idx].get("type") or "text")
        col_fmt = styles_even["text_raw"] if columns[c_idx].get("numFmt") == "@" else None
        if col_fmt:
            ws.set_column(c_idx, c_idx, w, col_fmt)
        elif col_type == "money":
            ws.set_column(c_idx, c_idx, max(w, 15))
        else:
            ws.set_column(c_idx, c_idx, w)

    if freeze_header:
        ws.freeze_panes(header_row + 1, 0)
    if auto_filter:
        ws.autofilter(header_row, 0, data_end_row, last_col)

    ws.set_landscape()
    ws.set_paper(9)  # A4
    ws.fit_to_pages(1, 0)


def build_template(wb: xlsxwriter.Workbook, spec: dict[str, Any], used_names: set[str] | None = None) -> None:
    ws = wb.add_worksheet(sanitize_sheet_name(str(spec.get("sheet") or "Dữ liệu"), used_names))
    columns: list[dict[str, Any]] = spec.get("columns") or []
    rows: list[list[Any]] = spec.get("rows") or []

    font_name = "Arial"
    fmt_header = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "bold": True,
        "font_color": "#0F172A",
        "bg_color": "#E6F2EA",
        "align": "left",
        "valign": "vcenter",
        "border": 1,
        "border_color": "#CBD5E1",
    })
    fmt_cell = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "valign": "vcenter",
    })
    fmt_text = wb.add_format({
        "font_name": font_name,
        "font_size": 10,
        "valign": "vcenter",
        "num_format": "@",
    })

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


def main() -> int:
    raw = sys.stdin.buffer.read()
    if not raw:
        sys.stderr.write("Empty JSON input\n")
        return 1
    spec = json.loads(raw.decode("utf-8"))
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
        for sheet_spec in sheets:
            sheet_mode = sheet_spec.get("mode") or spec.get("mode") or "report"
            if sheet_mode == "template":
                build_template(wb, sheet_spec, used_names)
            else:
                build_report(wb, sheet_spec, used_names)
    else:
        mode = spec.get("mode") or "report"
        if mode == "template":
            build_template(wb, spec, used_names)
        else:
            build_report(wb, spec, used_names)
    wb.close()
    sys.stdout.buffer.write(buf.getvalue())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
