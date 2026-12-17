#!/usr/bin/env python3
"""Generate executive-grade HANA Media .xlsx workbooks using Python + XlsxWriter.

Visual & functional architecture matching executive dashboard + 2-tier detail table:
  - Tab 1 ("Tổng quan & Biểu đồ"):
      * Navy executive banner (#1B365D) + period/record subtitle
      * 5 KPI summary cards powered by live Excel formulas (COUNTA, SUM, AVERAGE, MAX, COUNTIF)
        with pre-computed cached values so numbers show immediately on open
      * 4-chart executive grid:
          1. Doughnut chart: Phân bổ theo Giai đoạn / Trạng thái
          2. Horizontal Bar chart: Tiến độ (%) / giá trị các mục
          3. Clustered Column chart: Khối lượng công việc theo Nhân sự (Content vs Editor)
          4. 100% Stacked Bar chart: Tỷ lệ hoàn thiện 4 hạng mục tài nguyên Content
      * Formula calculation tables (COUNTIF / SUMIF / AVERAGEIF) cleanly formatted below charts
  - Tab 2 ("Chi tiết"):
      * Navy banner + subtitle
      * 2-tier color-coded grouped headers
      * Bold navy project codes, pastel status pills, dark teal Data Bar on % columns,
        Dropdown Data Validation, short clickable hyperlinks ("Mở Drive ↗", "Xem Video ↗")
      * Freeze header rows ONLY (never slices the top banner on horizontal scroll)
      * Dynamic SUBTOTAL(109/101/103) totals row with cached values + footer note
  - Multi-sheet daily mode (sheets=[...]):
      * Tab 1 ("Tổng hợp theo ngày") with cross-sheet =COUNTA(...) / =SUM(...) formulas
        (with cached values) + daily column trend chart
      * Styled individual tabs per day (2-tier grouped table, formulas, data bars, status pills)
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

NAVY_BANNER = "#1B365D"
NAVY_DARK = "#0F172A"
HANA_BLUE = "#0266EB"
HANA_ORANGE = "#FD780F"
HANA_RED = "#F90217"
SLATE_TEXT = "#334155"
SLATE_MUTED = "#64748B"
BORDER_LIGHT = "#E2E8F0"
BORDER_MED = "#CBD5E1"
BG_SOFT = "#F8FAFC"
BG_SUBTLE = "#F1F5F9"
BG_BLUE_SOFT = "#EFF6FF"

GROUP_THEMES: list[tuple[str, str]] = [
    ("#1B365D", "#2B4F8F"),  # 1. Navy
    ("#1D5E6B", "#267888"),  # 2. Teal
    ("#264170", "#3B5998"),  # 3. Slate Cobalt
    ("#1E6B4B", "#2E8560"),  # 4. Forest Green
    ("#6D28D9", "#7C3AED"),  # 5. Violet
]

STATUS_STYLES: list[tuple[list[str], str, str]] = [
    (
        [
            "Hoàn thành", "Đã đăng", "Đã duyệt", "Đã thanh toán", "Đã ghi nhận",
            "Đã nhận đủ", "Đã ký", "Đã bàn giao", "Thắng", "Đang hoạt động", "Có", "Đã chi trả",
        ],
        "#DCFCE7",
        "#166534",
    ),
    (
        ["Chờ duyệt", "Đã gửi", "Mới"],
        "#DBEAFE",
        "#1D4ED8",
    ),
    (
        ["Đang dựng", "Đang làm", "Đang triển khai", "Đang xử lý", "Chờ bàn giao", "Tạm dừng", "Chưa thanh toán", "Nháp", "Chờ xác nhận"],
        "#FEF3C7",
        "#B45309",
    ),
    (
        ["Cần sửa", "Cần bổ sung", "Chờ bổ sung", "Thiếu tài nguyên", "Đã hủy", "Từ chối", "Quá hạn", "Thua", "Ngừng hoạt động", "Không"],
        "#FEE2E2",
        "#B91C1C",
    ),
    (
        ["Chưa làm", "Chờ nhận", "Chưa đủ dữ liệu"],
        "#F1F5F9",
        "#475569",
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


def short_link_label(url: str, col_label: str = "") -> str:
    low = url.lower()
    if "drive.google.com" in low or "docs.google.com" in low:
        return "Mở Drive ↗"
    if "youtube.com" in low or "youtu.be" in low:
        return "Xem Video ↗"
    if "bản dựng" in col_label.lower():
        return "Bản dựng ↗"
    return "Mở link ↗"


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


def col_numbers(rows: list[list[Any]], col_idx: int) -> list[float]:
    out: list[float] = []
    for r in rows:
        if col_idx < len(r):
            n = to_number(r[col_idx])
            if n is not None:
                out.append(n)
    return out


def count_non_empty(rows: list[list[Any]], col_idx: int) -> int:
    c = 0
    for r in rows:
        if col_idx < len(r) and r[col_idx] is not None and str(r[col_idx]).strip() != "":
            c += 1
    return c


def count_matching(rows: list[list[Any]], col_idx: int, targets: set[str]) -> int:
    c = 0
    for r in rows:
        if col_idx < len(r) and str(r[col_idx] or "").strip() in targets:
            c += 1
    return c


def auto_assign_groups(columns: list[dict[str, Any]]) -> list[tuple[str, int, int, int]]:
    if not columns:
        return [("1. THÔNG TIN", 0, 0, 0)]

    def infer_group(col: dict[str, Any]) -> str:
        explicit = str(col.get("group") or "").strip()
        if explicit:
            return explicit
        lbl = str(col.get("label") or "").lower()
        ctype = str(col.get("type") or "text")
        if any(k in lbl for k in ("nguồn thật", "video ai", "kịch bản", "sơ đồ", "tài nguyên", "content")):
            if "phụ trách" not in lbl:
                return "2. GIAI ĐOẠN CONTENT"
        if any(k in lbl for k in ("editor", "bàn giao", "giai đoạn", "tiến độ", "bản dựng", "bổ sung", "sửa", "xác nhận")):
            return "3. GIAI ĐOẠN DỰNG VIDEO (EDIT)"
        if any(k in lbl for k in ("hạn đăng", "ngày đăng", "video đã đăng")):
            return "4. PHÁT HÀNH"
        if ctype == "money" or any(k in lbl for k in ("tiền", "lương", "phụ cấp", "thưởng", "bảo hiểm", "thuế", "khấu trừ", "thực nhận", "giá", "doanh thu", "lợi nhuận", "chi phí", "giá vốn", "phải thu", "phải trả")):
            return "2. TÀI CHÍNH & GIÁ TRỊ"
        if ctype == "pct" or any(k in lbl for k in ("trạng thái", "duyệt", "thanh toán", "mức độ", "ưu tiên", "xác suất", "dự báo", "kỳ vọng")):
            return "3. TIẾN ĐỘ & TRẠNG THÁI"
        if ctype in ("date", "datetime") or any(k in lbl for k in ("ngân hàng", "tài khoản", "phòng ban", "phụ trách", "người", "ghi chú", "ngày", "hạn", "link")):
            return "4. THỜI GIAN & PHỤ TRÁCH"
        return "1. THÔNG TIN CHUNG"

    spans: list[tuple[str, int, int, int]] = []
    theme_map: dict[str, int] = {}
    cur_grp = infer_group(columns[0])
    start = 0
    for idx in range(1, len(columns)):
        grp = infer_group(columns[idx])
        if grp != cur_grp:
            t_idx = theme_map.setdefault(cur_grp, len(theme_map) % len(GROUP_THEMES))
            spans.append((cur_grp, start, idx - 1, t_idx))
            cur_grp = grp
            start = idx
    t_idx = theme_map.setdefault(cur_grp, len(theme_map) % len(GROUP_THEMES))
    spans.append((cur_grp, start, len(columns) - 1, t_idx))
    return spans


def calc_col_widths(
    columns: list[dict[str, Any]],
    rows: list[list[Any]],
    min_width: int = 12,
    max_width: int = 40,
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
                s = f"{int(round(float(val))):,}" + ("%" if col_type == "pct" else "")
            elif is_http_url(val):
                s = short_link_label(str(val), label)
            else:
                s = str(val)
            line_len = max((len(part) for part in s.splitlines()), default=0)
            if line_len > max_len:
                max_len = line_len
        widths.append(max(min_width, min(max_width, max_len + 3)))
    return widths


def match_status_style(val: str) -> tuple[str, str] | None:
    s = val.strip()
    if not s:
        return None
    for labels, bg, fg in STATUS_STYLES:
        if s in labels:
            return bg, fg
    return None


def apply_status_formatting(
    wb: xlsxwriter.Workbook,
    ws: Any,
    first_row: int,
    last_row: int,
    col_idx: int,
    distinct_vals: list[str],
) -> None:
    for labels, bg, fg in STATUS_STYLES:
        fmt = wb.add_format({"bg_color": bg, "font_color": fg, "bold": True, "align": "center", "valign": "vcenter"})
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
    known = sorted({v for v in distinct_vals if match_status_style(v) is not None})
    if 2 <= len(known) <= 12:
        ws.data_validation(
            first_row,
            col_idx,
            last_row,
            col_idx,
            {"validate": "list", "source": known},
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
        vals = [
            str(r[c_idx]).strip()
            for r in rows
            if c_idx < len(r) and r[c_idx] is not None and str(r[c_idx]).strip() and not is_http_url(r[c_idx])
        ]
        if not vals:
            continue
        counts = Counter(vals)
        unique_cnt = len(counts)
        if unique_cnt < 1 or unique_cnt > 15:
            continue
        score = 12 if "giai đoạn" in low or "trạng thái" in low else (9 if any(k in low for k in CATEGORY_KEYWORDS) else 1)
        if 2 <= unique_cnt <= 8:
            score += 4
        elif unique_cnt == 1:
            score -= 2
        candidates.append((score, c_idx, label, counts.most_common(10)))

    candidates.sort(key=lambda x: (-x[0], x[1]))
    return [(c_idx, label, top) for _, c_idx, label, top in candidates[:max_picks]]


def build_detail_sheet(
    wb: xlsxwriter.Workbook,
    spec: dict[str, Any],
    sheet_name: str,
    used_names: set[str],
) -> dict[str, Any]:
    safe_name = sanitize_sheet_name(sheet_name, used_names)
    ws = wb.add_worksheet(safe_name)
    columns: list[dict[str, Any]] = spec.get("columns") or [{"label": "Dữ liệu", "type": "text"}]
    rows: list[list[Any]] = spec.get("rows") or []

    last_col = len(columns) - 1
    title = str(spec.get("title") or spec.get("sheet") or "BẢNG THEO DÕI CHI TIẾT").strip()
    subtitle = str(spec.get("subtitle") or "").strip()
    show_totals = bool(spec.get("showTotals", True)) and len(rows) > 0
    freeze_header = spec.get("freezeHeader", True)

    font_name = "Arial"
    fmt_banner = wb.add_format({
        "font_name": font_name,
        "font_size": 14,
        "bold": True,
        "font_color": "#FFFFFF",
        "bg_color": NAVY_BANNER,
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
        "bottom": 1,
        "bottom_color": BORDER_MED,
    })

    group_spans = auto_assign_groups(columns)
    group_hdr_formats = [
        wb.add_format({
            "font_name": font_name, "font_size": 10, "bold": True, "font_color": "#FFFFFF",
            "bg_color": dark, "align": "center", "valign": "vcenter", "border": 1, "border_color": "#FFFFFF",
        })
        for dark, _ in GROUP_THEMES
    ]
    sub_hdr_formats = [
        wb.add_format({
            "font_name": font_name, "font_size": 10, "bold": True, "font_color": "#FFFFFF",
            "bg_color": mid, "align": "center", "valign": "vcenter", "text_wrap": True, "border": 1, "border_color": "#FFFFFF",
        })
        for _, mid in GROUP_THEMES
    ]

    col_to_theme: dict[int, int] = {}
    for _, s_c, e_c, t_idx in group_spans:
        for c_i in range(s_c, e_c + 1):
            col_to_theme[c_i] = t_idx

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
            "bold_code": wb.add_format({**base, "align": "center", "bold": True, "font_color": NAVY_BANNER}),
            "text_raw": wb.add_format({**base, "align": "left", "num_format": "@"}),
            "center": wb.add_format({**base, "align": "center"}),
            "money": wb.add_format({**base, "align": "right", "num_format": "#,##0"}),
            "number": wb.add_format({**base, "align": "right", "num_format": "#,##0"}),
            "number_dec": wb.add_format({**base, "align": "right", "num_format": "#,##0.0"}),
            "days": wb.add_format({**base, "align": "right", "num_format": "#,##0"}),
            "pct": wb.add_format({**base, "align": "center", "bold": True, "num_format": '0"%"'}),
            "pct_dec": wb.add_format({**base, "align": "center", "bold": True, "num_format": '0.0"%"'}),
            "link": wb.add_format({**base, "align": "center", "font_color": HANA_BLUE, "underline": True, "bold": True}),
        }

    styles_even = make_cell_formats("#FFFFFF")
    styles_odd = make_cell_formats(BG_SOFT)

    status_fmt_cache: dict[tuple[str, str], Any] = {}

    def get_status_fmt(bg: str, fg: str) -> Any:
        key = (bg, fg)
        if key not in status_fmt_cache:
            status_fmt_cache[key] = wb.add_format({
                "font_name": font_name, "font_size": 9.5, "bold": True,
                "font_color": fg, "bg_color": bg, "align": "center", "valign": "vcenter",
                "border": 1, "border_color": BORDER_LIGHT,
            })
        return status_fmt_cache[key]

    fmt_total_label = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "font_color": NAVY_DARK,
        "bg_color": BG_BLUE_SOFT, "align": "left", "valign": "vcenter",
        "top": 2, "top_color": NAVY_BANNER, "bottom": 2, "bottom_color": NAVY_BANNER,
        "left": 1, "right": 1, "left_color": BORDER_MED, "right_color": BORDER_MED,
    })
    fmt_total_money = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "font_color": HANA_BLUE,
        "bg_color": BG_BLUE_SOFT, "align": "right", "valign": "vcenter", "num_format": "#,##0",
        "top": 2, "top_color": NAVY_BANNER, "bottom": 2, "bottom_color": NAVY_BANNER,
        "left": 1, "right": 1, "left_color": BORDER_MED, "right_color": BORDER_MED,
    })
    fmt_total_number = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "font_color": NAVY_DARK,
        "bg_color": BG_BLUE_SOFT, "align": "right", "valign": "vcenter", "num_format": "#,##0",
        "top": 2, "top_color": NAVY_BANNER, "bottom": 2, "bottom_color": NAVY_BANNER,
        "left": 1, "right": 1, "left_color": BORDER_MED, "right_color": BORDER_MED,
    })
    fmt_total_pct = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "font_color": "#166534",
        "bg_color": BG_BLUE_SOFT, "align": "center", "valign": "vcenter", "num_format": '0.0"%"',
        "top": 2, "top_color": NAVY_BANNER, "bottom": 2, "bottom_color": NAVY_BANNER,
        "left": 1, "right": 1, "left_color": BORDER_MED, "right_color": BORDER_MED,
    })
    fmt_footer_note = wb.add_format({
        "font_name": font_name, "font_size": 9, "italic": True, "font_color": SLATE_MUTED, "valign": "vcenter",
    })

    # Row 0: Navy Banner
    if last_col > 0:
        ws.merge_range(0, 0, 0, last_col, title, fmt_banner)
    else:
        ws.write_string(0, 0, title, fmt_banner)
    ws.set_row(0, 32)

    # Row 1: Subtitle
    sub_text = subtitle or f"Tích hợp Dropdown chọn trạng thái, Data Bar thanh tiến độ, Link rút gọn & công thức tổng hợp tự động ({len(rows)} dòng)"
    if last_col > 0:
        ws.merge_range(1, 0, 1, last_col, sub_text, fmt_subtitle)
    else:
        ws.write_string(1, 0, sub_text, fmt_subtitle)
    ws.set_row(1, 20)

    # Row 2: Tier-1 Group Headers
    group_row = 2
    ws.set_row(group_row, 24)
    for grp_name, s_c, e_c, t_idx in group_spans:
        fmt_g = group_hdr_formats[t_idx]
        if e_c > s_c:
            ws.merge_range(group_row, s_c, group_row, e_c, grp_name, fmt_g)
        else:
            ws.write_string(group_row, s_c, grp_name, fmt_g)

    # Row 3: Tier-2 Column Headers
    header_row = 3
    ws.set_row(header_row, 28)
    for c_idx, col in enumerate(columns):
        t_idx = col_to_theme.get(c_idx, 0)
        ws.write_string(header_row, c_idx, str(col.get("label") or ""), sub_hdr_formats[t_idx])

    data_start_row = header_row + 1
    row_idx = data_start_row
    col_distinct: list[set[str]] = [set() for _ in columns]

    for r_offset, row in enumerate(rows):
        palette = styles_even if r_offset % 2 == 0 else styles_odd
        ws.set_row(row_idx, 24)
        for c_idx, col in enumerate(columns):
            val = row[c_idx] if c_idx < len(row) else ""
            col_type = str(col.get("type") or "text")
            force_text = col.get("numFmt") == "@"
            lbl = str(col.get("label") or "")

            if val is None or val == "":
                ws.write_string(row_idx, c_idx, "", palette["text_raw" if force_text else "text"])
                continue
            if not force_text and col_type in ("money", "number", "pct", "days"):
                num = to_number(val)
                if num is not None:
                    is_int = abs(num - round(num)) < 1e-9
                    if col_type == "pct":
                        fmt = palette["pct" if is_int else "pct_dec"]
                    elif col_type == "number":
                        fmt = palette["number" if is_int else "number_dec"]
                    else:
                        fmt = palette[col_type]
                    ws.write_number(row_idx, c_idx, num, fmt)
                    continue
            if not force_text and is_http_url(val):
                url_str = str(val)
                ws.write_url(row_idx, c_idx, url_str, palette["link"], string=short_link_label(url_str, lbl))
                continue

            text_val = safe_text(val)
            col_distinct[c_idx].add(text_val)
            st = None if force_text else match_status_style(text_val)
            if st:
                ws.write_string(row_idx, c_idx, text_val, get_status_fmt(st[0], st[1]))
                continue

            if lbl.lower().startswith("mã ") or lbl.lower() == "mã":
                ws.write_string(row_idx, c_idx, text_val, palette["bold_code"])
                continue

            style_key = (
                "text_raw"
                if force_text
                else ("center" if col_type in ("date", "datetime", "bool") else "text")
            )
            ws.write_string(row_idx, c_idx, text_val, palette[style_key])
        row_idx += 1

    data_end_row = row_idx - 1
    total_row_idx: int | None = None

    if len(rows) > 0:
        ws.autofilter(header_row, 0, data_end_row, last_col)

        if show_totals:
            total_row_idx = data_end_row + 1
            ws.set_row(total_row_idx, 26)
            excel_start = data_start_row + 1
            excel_end = data_end_row + 1
            for c_idx, col in enumerate(columns):
                col_type = str(col.get("type") or "text")
                col_letter = xl_col_to_name(c_idx)
                lbl_upper = str(col.get("label") or "").upper()
                if c_idx == 0 and lbl_upper != "STT":
                    ws.write_string(total_row_idx, c_idx, f"Tổng ({len(rows)} dòng)", fmt_total_label)
                elif c_idx == 0:
                    cnt_val = count_non_empty(rows, 0)
                    ws.write_formula(total_row_idx, c_idx, f"SUBTOTAL(103,{col_letter}{excel_start}:{col_letter}{excel_end})", fmt_total_number, cnt_val)
                elif c_idx == 1 and str(columns[0].get("label") or "").upper() == "STT":
                    ws.write_string(total_row_idx, c_idx, f"Tổng ({len(rows)} dòng)", fmt_total_label)
                elif col.get("sum") or col_type == "money":
                    nums = col_numbers(rows, c_idx)
                    sum_val = sum(nums) if nums else 0
                    fmt = fmt_total_money if col_type == "money" else fmt_total_number
                    ws.write_formula(total_row_idx, c_idx, f"SUBTOTAL(109,{col_letter}{excel_start}:{col_letter}{excel_end})", fmt, sum_val)
                elif col_type == "pct":
                    nums = col_numbers(rows, c_idx)
                    avg_val = (sum(nums) / len(nums)) if nums else 0
                    ws.write_formula(total_row_idx, c_idx, f"SUBTOTAL(101,{col_letter}{excel_start}:{col_letter}{excel_end})", fmt_total_pct, avg_val)
                else:
                    ws.write_string(total_row_idx, c_idx, "", fmt_total_label)

        # Conditional formatting: Data Bars, Status Pills & Dropdown Validation
        for c_idx, col in enumerate(columns):
            col_type = str(col.get("type") or "text")
            if col_type == "pct":
                ws.conditional_format(
                    data_start_row, c_idx, data_end_row, c_idx,
                    {"type": "data_bar", "bar_color": "#1D5E6B", "min_type": "num", "min_value": 0, "max_type": "num", "max_value": 100},
                )
            elif col_type == "money":
                ws.conditional_format(
                    data_start_row, c_idx, data_end_row, c_idx,
                    {"type": "data_bar", "bar_color": "#3B82F6"},
                )
            elif col_type in ("text", "badge", "bool"):
                distinct = list(col_distinct[c_idx])
                if any(match_status_style(v) is not None for v in distinct):
                    apply_status_formatting(wb, ws, data_start_row, data_end_row, c_idx, distinct)

        note_row = (total_row_idx if total_row_idx is not None else data_end_row) + 2
        ws.write_string(
            note_row,
            0,
            "Ghi chú: File Excel tích hợp sẵn Dropdown chọn trạng thái, Data Bar thanh tiến độ, Link rút gọn & công thức SUBTOTAL tổng hợp tự động.",
            fmt_footer_note,
        )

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

    # Freeze ONLY rows (never split columns vertically so top banner never gets sliced!)
    if freeze_header:
        ws.freeze_panes(header_row + 1, 0)

    ws.repeat_rows(group_row, header_row)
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
    """Populate Sheet 1 ('Tổng quan & Biểu đồ') matching the executive 5-card + 4-chart layout."""
    columns: list[dict[str, Any]] = detail_info["columns"]
    rows: list[list[Any]] = detail_info["rows"]
    detail_name: str = detail_info["sheet_name"]
    d_start: int = detail_info["data_start_excel"]
    d_end: int = detail_info["data_end_excel"]
    ref = f"'{detail_name}'"

    title = str(spec.get("title") or spec.get("sheet") or "BÁO CÁO TỔNG HỢP").strip()
    subtitle = str(spec.get("subtitle") or f"Tổng hợp tự động từ bảng dữ liệu ({len(rows)} bản ghi)").strip()

    font_name = "Arial"
    fmt_banner = wb.add_format({
        "font_name": font_name, "font_size": 15, "bold": True, "font_color": "#FFFFFF",
        "bg_color": NAVY_BANNER, "align": "left", "valign": "vcenter", "indent": 1,
    })
    fmt_subtitle = wb.add_format({
        "font_name": font_name, "font_size": 9.5, "font_color": "#E2E8F0",
        "bg_color": NAVY_BANNER, "align": "left", "valign": "vcenter", "indent": 1,
    })
    fmt_sec = wb.add_format({
        "font_name": font_name, "font_size": 10.5, "bold": True, "font_color": NAVY_BANNER,
        "bottom": 2, "bottom_color": HANA_BLUE, "valign": "vcenter",
    })
    fmt_tbl_hdr = wb.add_format({
        "font_name": font_name, "font_size": 9.5, "bold": True, "font_color": "#FFFFFF",
        "bg_color": NAVY_BANNER, "align": "center", "valign": "vcenter", "border": 1, "border_color": "#FFFFFF",
    })
    fmt_lbl = wb.add_format({
        "font_name": font_name, "font_size": 9.5, "font_color": NAVY_DARK, "bg_color": "#FFFFFF",
        "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_cnt = wb.add_format({
        "font_name": font_name, "font_size": 9.5, "align": "right", "num_format": "#,##0",
        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_pct = wb.add_format({
        "font_name": font_name, "font_size": 9.5, "align": "right", "num_format": "0.0%",
        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_money = wb.add_format({
        "font_name": font_name, "font_size": 9.5, "align": "right", "num_format": "#,##0",
        "bg_color": "#FFFFFF", "valign": "vcenter", "border": 1, "border_color": BORDER_LIGHT,
    })
    fmt_tot_lbl = wb.add_format({
        "font_name": font_name, "font_size": 9.5, "bold": True, "bg_color": BG_BLUE_SOFT,
        "font_color": NAVY_DARK, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": NAVY_BANNER,
    })
    fmt_tot_num = wb.add_format({
        "font_name": font_name, "font_size": 9.5, "bold": True, "align": "right", "num_format": "#,##0",
        "bg_color": BG_BLUE_SOFT, "font_color": NAVY_BANNER, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": NAVY_BANNER,
    })
    fmt_tot_pct = wb.add_format({
        "font_name": font_name, "font_size": 9.5, "bold": True, "align": "right", "num_format": "0.0%",
        "bg_color": BG_BLUE_SOFT, "font_color": NAVY_DARK, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": NAVY_BANNER,
    })

    # Banner across A1:O2
    ws.merge_range(0, 0, 0, 14, title, fmt_banner)
    ws.set_row(0, 30)
    ws.merge_range(1, 0, 1, 14, subtitle, fmt_subtitle)
    ws.set_row(1, 19)
    ws.set_row(2, 8)

    ws.set_row(3, 18)
    ws.set_row(4, 30)
    ws.set_row(5, 16)
    ws.set_row(6, 10)

    money_cols = [(i, str(c.get("label"))) for i, c in enumerate(columns) if c.get("type") == "money"]
    pct_cols = [(i, str(c.get("label"))) for i, c in enumerate(columns) if c.get("type") == "pct"]
    sum_num_cols = [(i, str(c.get("label"))) for i, c in enumerate(columns) if c.get("sum") and c.get("type") != "money"]
    stage_col = next(((i, str(c.get("label"))) for i, c in enumerate(columns) if "giai đoạn" in str(c.get("label")).lower() or "trạng thái" in str(c.get("label")).lower()), None)

    id_col_idx = 2 if len(columns) > 2 and str(columns[0].get("label") or "").upper() == "STT" else 0
    id_col_let = xl_col_to_name(id_col_idx)
    total_cnt = count_non_empty(rows, id_col_idx)

    # Tuple: (title, formula, cached_value, num_format, accent_color, hint)
    kpi_cards: list[tuple[str, str, float, str, str, str]] = [
        ("TỔNG BẢN GHI", f"=COUNTA({ref}!{id_col_let}{d_start}:{id_col_let}{d_end})", total_cnt, "#,##0", "#1B365D", "100% đang theo dõi"),
    ]

    if stage_col and len(pct_cols) > 0:
        st_idx = stage_col[0]
        st_let = xl_col_to_name(st_idx)
        p_idx = pct_cols[0][0]
        p_let = xl_col_to_name(p_idx)
        done_cnt = count_matching(rows, st_idx, {"Đã đăng", "Hoàn thành"})
        wip_cnt = count_matching(rows, st_idx, {"Đang dựng", "Chờ duyệt"})
        p_nums = col_numbers(rows, p_idx)
        avg_pct = (sum(p_nums) / len(p_nums)) if p_nums else 0.0
        kpi_cards.append(("ĐÃ ĐĂNG PHÁT HÀNH", f'=COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Đã đăng")+COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Hoàn thành")', done_cnt, "#,##0", "#1E5B45", "Tự động theo trạng thái"))
        kpi_cards.append(("ĐANG DỰNG / CHỜ DUYỆT", f'=COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Đang dựng")+COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Chờ duyệt")', wip_cnt, "#,##0", "#1D6F72", "Sẵn sàng lên lịch"))
        kpi_cards.append((f"{pct_cols[0][1].upper()} TB", f"=IFERROR(AVERAGE({ref}!{p_let}{d_start}:{p_let}{d_end}),0)", avg_pct, '0.0"%"', "#2B4C7E", "Hiệu suất toàn đội"))
        if len(sum_num_cols) >= 2:
            s1_idx, s2_idx = sum_num_cols[0][0], sum_num_cols[1][0]
            s1, s2 = xl_col_to_name(s1_idx), xl_col_to_name(s2_idx)
            s_val = sum(col_numbers(rows, s1_idx)) + sum(col_numbers(rows, s2_idx))
            kpi_cards.append(("LƯỢT SỬA & BỔ SUNG", f"=SUM({ref}!{s1}{d_start}:{s1}{d_end})+SUM({ref}!{s2}{d_start}:{s2}{d_end})", s_val, "#,##0", "#C25E00", "Tổng số lượt phát sinh"))
        elif sum_num_cols:
            s1_idx = sum_num_cols[0][0]
            s1 = xl_col_to_name(s1_idx)
            s_val = sum(col_numbers(rows, s1_idx))
            kpi_cards.append((sum_num_cols[0][1].upper(), f"=SUM({ref}!{s1}{d_start}:{s1}{d_end})", s_val, "#,##0", "#C25E00", "Tổng cộng"))
    elif money_cols:
        m_idx = money_cols[0][0]
        m_let = xl_col_to_name(m_idx)
        m_nums = col_numbers(rows, m_idx)
        m_sum = sum(m_nums)
        m_avg = (m_sum / len(m_nums)) if m_nums else 0.0
        m_max = max(m_nums) if m_nums else 0.0
        kpi_cards.append((f"TỔNG {money_cols[0][1].upper()}", f"=SUM({ref}!{m_let}{d_start}:{m_let}{d_end})", m_sum, "#,##0", "#1E5B45", "Tổng giá trị lũy kế"))
        kpi_cards.append(("TRUNG BÌNH / DÒNG", f"=IFERROR(AVERAGE({ref}!{m_let}{d_start}:{m_let}{d_end}),0)", m_avg, "#,##0", "#1D6F72", "Bình quân bản ghi"))
        kpi_cards.append(("GIÁ TRỊ CAO NHẤT", f"=MAX({ref}!{m_let}{d_start}:{m_let}{d_end})", m_max, "#,##0", "#2B4C7E", "Mức cao nhất"))
        if len(money_cols) > 1:
            m2_idx = money_cols[1][0]
            m2_let = xl_col_to_name(m2_idx)
            kpi_cards.append((f"TỔNG {money_cols[1][1].upper()}", f"=SUM({ref}!{m2_let}{d_start}:{m2_let}{d_end})", sum(col_numbers(rows, m2_idx)), "#,##0", "#C25E00", "Chỉ số tài chính thứ 2"))
        elif stage_col:
            st_idx = stage_col[0]
            st_let = xl_col_to_name(st_idx)
            ok_cnt = count_matching(rows, st_idx, {"Đã duyệt", "Hoàn thành", "Đã ký", "Đã thanh toán"})
            kpi_cards.append(("ĐÃ DUYỆT / HOÀN THÀNH", f'=COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Đã duyệt")+COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Hoàn thành")+COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Đã ký")+COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Đã thanh toán")', ok_cnt, "#,##0", "#C25E00", "Số dòng hoàn tất"))
    else:
        for s_idx, s_lbl in sum_num_cols[:3]:
            s_let = xl_col_to_name(s_idx)
            kpi_cards.append((f"TỔNG {s_lbl.upper()}", f"=SUM({ref}!{s_let}{d_start}:{s_let}{d_end})", sum(col_numbers(rows, s_idx)), "#,##0", "#1E5B45", "Tổng số liệu"))
        if stage_col and len(kpi_cards) < 5:
            st_idx = stage_col[0]
            st_let = xl_col_to_name(st_idx)
            ok_cnt = count_matching(rows, st_idx, {"Hoàn thành", "Đang hoạt động"})
            kpi_cards.append(("HOÀN THÀNH / HOẠT ĐỘNG", f'=COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Hoàn thành")+COUNTIF({ref}!{st_let}{d_start}:{st_let}{d_end},"Đang hoạt động")', ok_cnt, "#,##0", "#C25E00", "Tự động theo trạng thái"))

    for idx, (c_title, c_formula, c_cached, c_fmt, accent, c_hint) in enumerate(kpi_cards[:5]):
        c1 = idx * 3
        c2 = c1 + 1
        fmt_top = wb.add_format({
            "font_name": font_name, "font_size": 8.5, "bold": True, "font_color": SLATE_MUTED,
            "bg_color": "#FFFFFF", "align": "center", "valign": "vcenter",
            "top": 5, "top_color": accent, "left": 1, "right": 1, "left_color": BORDER_LIGHT, "right_color": BORDER_LIGHT,
        })
        fmt_val = wb.add_format({
            "font_name": font_name, "font_size": 17, "bold": True, "font_color": accent,
            "bg_color": "#FFFFFF", "align": "center", "valign": "vcenter", "num_format": c_fmt,
            "left": 1, "right": 1, "left_color": BORDER_LIGHT, "right_color": BORDER_LIGHT,
        })
        fmt_bot = wb.add_format({
            "font_name": font_name, "font_size": 8, "font_color": SLATE_MUTED,
            "bg_color": "#FFFFFF", "align": "center", "valign": "vcenter",
            "bottom": 1, "bottom_color": BORDER_LIGHT, "left": 1, "right": 1, "left_color": BORDER_LIGHT, "right_color": BORDER_LIGHT,
        })
        ws.merge_range(3, c1, 3, c2, c_title, fmt_top)
        ws.merge_range(4, c1, 4, c2, "", fmt_val)
        ws.write_formula(4, c1, c_formula, fmt_val, c_cached)
        ws.merge_range(5, c1, 5, c2, c_hint, fmt_bot)

    dash_name = ws.get_name()
    calc_row = 42
    ws.merge_range(calc_row, 0, calc_row, 9, "BẢNG TÍNH TOÁN CÔNG THỨC TỰ ĐỘNG (COUNTIF / SUMIF / AVERAGEIF)", fmt_sec)
    ws.set_row(calc_row, 22)
    calc_row += 1

    cat_picks = pick_category_columns(columns, rows, max_picks=2)
    metric_col: tuple[int, str, str] | None = None
    if money_cols:
        metric_col = (money_cols[0][0], money_cols[0][1], "sumif")
    elif pct_cols:
        metric_col = (pct_cols[0][0], pct_cols[0][1], "avgif")
    elif sum_num_cols:
        metric_col = (sum_num_cols[0][0], sum_num_cols[0][1], "sumif")

    # Chart 1 (Top-Left at A8): Doughnut
    if cat_picks:
        col_idx, col_label, top_items = cat_picks[0]
        dim_let = xl_col_to_name(col_idx)
        ws.write_string(calc_row, 0, col_label, fmt_tbl_hdr)
        ws.write_string(calc_row, 1, "Số lượng", fmt_tbl_hdr)
        ws.write_string(calc_row, 2, "Tỷ trọng (%)", fmt_tbl_hdr)
        if metric_col:
            ws.write_string(calc_row, 3, f"{'Tổng' if metric_col[2] == 'sumif' else 'TB'} {metric_col[1]}", fmt_tbl_hdr)
        first_r = calc_row + 1
        last_r = first_r + len(top_items) - 1
        tot_r = last_r + 1
        sum_top_cnt = sum(cnt for _, cnt in top_items)
        metric_vals_list: list[float] = []
        for offset, (val_str, cnt_val) in enumerate(top_items):
            r = first_r + offset
            rx = r + 1
            ws.write_string(r, 0, safe_text(val_str), fmt_lbl)
            ws.write_formula(r, 1, f"=COUNTIF({ref}!${dim_let}${d_start}:${dim_let}${d_end}, A{rx})", fmt_cnt, cnt_val)
            pct_v = (cnt_val / sum_top_cnt) if sum_top_cnt else 0.0
            ws.write_formula(r, 2, f"=IF($B${tot_r + 1}=0, 0, B{rx}/$B${tot_r + 1})", fmt_pct, pct_v)
            if metric_col:
                m_idx, _, m_op = metric_col
                m_let = xl_col_to_name(m_idx)
                fn = "SUMIF" if m_op == "sumif" else "AVERAGEIF"
                matching_nums = [
                    n for row in rows
                    if col_idx < len(row) and str(row[col_idx] or "").strip() == val_str
                    and m_idx < len(row) and (n := to_number(row[m_idx])) is not None
                ]
                cached_m = sum(matching_nums) if m_op == "sumif" else ((sum(matching_nums) / len(matching_nums)) if matching_nums else 0.0)
                metric_vals_list.append(cached_m)
                ws.write_formula(r, 3, f"=IFERROR({fn}({ref}!${dim_let}${d_start}:${dim_let}${d_end}, A{rx}, {ref}!${m_let}${d_start}:${m_let}${d_end}), 0)", fmt_money if columns[m_idx].get("type") == "money" else fmt_cnt, cached_m)
        ws.write_string(tot_r, 0, "Tổng cộng", fmt_tot_lbl)
        ws.write_formula(tot_r, 1, f"=SUM(B{first_r + 1}:B{last_r + 1})", fmt_tot_num, sum_top_cnt)
        ws.write_formula(tot_r, 2, f"=SUM(C{first_r + 1}:C{last_r + 1})", fmt_tot_pct, 1.0 if sum_top_cnt else 0.0)
        if metric_col:
            tot_m = sum(metric_vals_list) if metric_col[2] == "sumif" else ((sum(metric_vals_list) / len(metric_vals_list)) if metric_vals_list else 0.0)
            ws.write_formula(tot_r, 3, f"={'SUM' if metric_col[2] == 'sumif' else 'AVERAGE'}(D{first_r + 1}:D{last_r + 1})", fmt_tot_num, tot_m)

        ch1 = wb.add_chart({"type": "doughnut"})
        palette_pts = [
            {"fill": {"color": "#1E5B45"}},
            {"fill": {"color": "#0266EB"}},
            {"fill": {"color": "#FD780F"}},
            {"fill": {"color": "#DC2626"}},
            {"fill": {"color": "#94A3B8"}},
            {"fill": {"color": "#7C3AED"}},
            {"fill": {"color": "#0F766E"}},
        ]
        ch1.add_series({
            "name": col_label,
            "categories": [dash_name, first_r, 0, last_r, 0],
            "values": [dash_name, first_r, 1, last_r, 1],
            "points": palette_pts[:len(top_items)],
            "data_labels": {"percentage": True, "font": {"color": "#FFFFFF", "bold": True, "size": 9}},
        })
        ch1.set_title({"name": f"Phân bổ theo {col_label}", "name_font": {"size": 11, "bold": True, "color": NAVY_BANNER}})
        ch1.set_legend({"position": "right"})
        ch1.set_hole_size(52)
        ws.insert_chart("A8", ch1, {"x_scale": 1.15, "y_scale": 1.05})
        calc_row = tot_r + 2

    # Chart 2 (Top-Right at F8): Horizontal Bar Chart
    item_label_col = next(
        (i for i, c in enumerate(columns) if any(k in str(c.get("label")).lower() for k in ("tên", "họ tên", "dự án", "khách hàng", "nhóm", "mã")) and str(c.get("label")).upper() != "STT"),
        0,
    )
    bar_metric = pct_cols[0] if pct_cols else (money_cols[0] if money_cols else (sum_num_cols[0] if sum_num_cols else None))
    if bar_metric and len(rows) > 0:
        b_idx, b_lbl = bar_metric
        max_bars = min(10, len(rows))
        ch2 = wb.add_chart({"type": "bar"})
        ch2.add_series({
            "name": b_lbl,
            "categories": [detail_name, d_start - 1, item_label_col, d_start - 1 + max_bars - 1, item_label_col],
            "values": [detail_name, d_start - 1, b_idx, d_start - 1 + max_bars - 1, b_idx],
            "fill": {"color": "#1D6F72"},
            "data_labels": {"value": True},
        })
        ch2.set_title({"name": f"{b_lbl} (Top {max_bars} dòng đầu)", "name_font": {"size": 11, "bold": True, "color": NAVY_BANNER}})
        ch2.set_legend({"position": "none"})
        ch2.set_x_axis({"major_gridlines": {"visible": True, "line": {"color": BORDER_LIGHT}}})
        ch2.set_y_axis({"reverse": True})
        ws.insert_chart("F8", ch2, {"x_scale": 1.55, "y_scale": 1.05})

    # Chart 3 (Bottom-Left at A24): Workload by Owner
    owner_cols = [
        (i, str(c.get("label")))
        for i, c in enumerate(columns)
        if any(k in str(c.get("label")).lower() for k in ("content phụ trách", "editor", "phụ trách", "nhân viên", "họ tên", "phòng ban"))
    ]
    if owner_cols:
        people_set: list[str] = []
        seen_p: set[str] = set()
        for c_i, _ in owner_cols[:2]:
            for r in rows:
                v = str(r[c_i] if c_i < len(r) else "").strip()
                if v and v not in seen_p:
                    seen_p.add(v)
                    people_set.append(v)
        people_set = people_set[:10]
        if people_set:
            ws.write_string(calc_row, 0, "Nhân sự / Nhóm", fmt_tbl_hdr)
            for s_i, (_, s_lbl) in enumerate(owner_cols[:2]):
                ws.write_string(calc_row, 1 + s_i, s_lbl, fmt_tbl_hdr)
            p_first = calc_row + 1
            p_last = p_first + len(people_set) - 1
            for off, p_name in enumerate(people_set):
                r = p_first + off
                rx = r + 1
                ws.write_string(r, 0, safe_text(p_name), fmt_lbl)
                for s_i, (o_idx, _) in enumerate(owner_cols[:2]):
                    o_let = xl_col_to_name(o_idx)
                    c_val = count_matching(rows, o_idx, {p_name})
                    ws.write_formula(r, 1 + s_i, f"=COUNTIF({ref}!${o_let}${d_start}:${o_let}${d_end}, A{rx})", fmt_cnt, c_val)
            ch3 = wb.add_chart({"type": "column"})
            for s_i, (_, s_lbl) in enumerate(owner_cols[:2]):
                ch3.add_series({
                    "name": s_lbl,
                    "categories": [dash_name, p_first, 0, p_last, 0],
                    "values": [dash_name, p_first, 1 + s_i, p_last, 1 + s_i],
                    "fill": {"color": NAVY_BANNER if s_i == 0 else "#1D6F72"},
                    "data_labels": {"value": True},
                })
            ch3.set_title({"name": "Phân bổ khối lượng công việc theo Nhân sự", "name_font": {"size": 11, "bold": True, "color": NAVY_BANNER}})
            ch3.set_legend({"position": "top"})
            ws.insert_chart("A24", ch3, {"x_scale": 1.15, "y_scale": 1.05})
            calc_row = p_last + 2

    # Chart 4 (Bottom-Right at F24): 100% Stacked Bar for Content resource items
    item_cols = [
        (i, str(c.get("label")))
        for i, c in enumerate(columns)
        if any(k in str(c.get("label")).lower() for k in ("nguồn thật", "video ai", "kịch bản", "sơ đồ"))
    ]
    if item_cols:
        ws.write_string(calc_row, 0, "Hạng mục", fmt_tbl_hdr)
        statuses = [("Hoàn thành", "#1E5B45"), ("Đang làm", "#FD780F"), ("Chưa làm", "#DC2626")]
        for s_i, (s_lbl, _) in enumerate(statuses):
            ws.write_string(calc_row, 1 + s_i, s_lbl, fmt_tbl_hdr)
        i_first = calc_row + 1
        i_last = i_first + len(item_cols) - 1
        for off, (c_i, c_lbl) in enumerate(item_cols):
            r = i_first + off
            c_let = xl_col_to_name(c_i)
            ws.write_string(r, 0, c_lbl, fmt_lbl)
            for s_i, (s_lbl, _) in enumerate(statuses):
                c_val = count_matching(rows, c_i, {s_lbl})
                ws.write_formula(r, 1 + s_i, f'=COUNTIF({ref}!${c_let}${d_start}:${c_let}${d_end}, "{s_lbl}")', fmt_cnt, c_val)
        ch4 = wb.add_chart({"type": "bar", "subtype": "percent_stacked"})
        for s_i, (s_lbl, s_col) in enumerate(statuses):
            ch4.add_series({
                "name": s_lbl,
                "categories": [dash_name, i_first, 0, i_last, 0],
                "values": [dash_name, i_first, 1 + s_i, i_last, 1 + s_i],
                "fill": {"color": s_col},
                "data_labels": {"percentage": True, "font": {"color": "#FFFFFF", "bold": True, "size": 9}},
            })
        ch4.set_title({"name": "Tỷ lệ hoàn thiện 4 hạng mục tài nguyên Content", "name_font": {"size": 11, "bold": True, "color": NAVY_BANNER}})
        ch4.set_legend({"position": "bottom"})
        ws.insert_chart("F24", ch4, {"x_scale": 1.55, "y_scale": 1.05})
    elif len(cat_picks) > 1:
        col_idx, col_label, top_items = cat_picks[1]
        dim_let = xl_col_to_name(col_idx)
        ws.write_string(calc_row, 0, col_label, fmt_tbl_hdr)
        ws.write_string(calc_row, 1, "Số lượng", fmt_tbl_hdr)
        c2_first = calc_row + 1
        c2_last = c2_first + len(top_items) - 1
        for off, (val_str, cnt_val) in enumerate(top_items):
            r = c2_first + off
            ws.write_string(r, 0, safe_text(val_str), fmt_lbl)
            ws.write_formula(r, 1, f"=COUNTIF({ref}!${dim_let}${d_start}:${dim_let}${d_end}, A{r + 1})", fmt_cnt, cnt_val)
        ch4 = wb.add_chart({"type": "bar"})
        ch4.add_series({
            "name": col_label,
            "categories": [dash_name, c2_first, 0, c2_last, 0],
            "values": [dash_name, c2_first, 1, c2_last, 1],
            "fill": {"color": HANA_ORANGE},
            "data_labels": {"value": True},
        })
        ch4.set_title({"name": f"Phân tích theo {col_label}", "name_font": {"size": 11, "bold": True, "color": NAVY_BANNER}})
        ch4.set_legend({"position": "none"})
        ws.insert_chart("F24", ch4, {"x_scale": 1.55, "y_scale": 1.05})

    for idx in range(15):
        if idx in (2, 5, 8, 11):
            ws.set_column(idx, idx, 3)
        elif idx == 0:
            ws.set_column(idx, idx, 24)
        else:
            ws.set_column(idx, idx, 14)

    ws.hide_gridlines(2)
    ws.set_landscape()
    ws.set_paper(9)
    ws.fit_to_pages(1, 0)


def build_daily_multi_sheet(wb: xlsxwriter.Workbook, spec: dict[str, Any], used_names: set[str]) -> None:
    sheets: list[dict[str, Any]] = spec.get("sheets") or []
    summary_spec = sheets[0]
    detail_specs = sheets[1:]

    summary_name = sanitize_sheet_name(str(summary_spec.get("sheet") or "Tổng hợp theo ngày"), used_names)
    ws_sum = wb.add_worksheet(summary_name)

    detail_infos: list[dict[str, Any]] = []
    for idx, d_spec in enumerate(detail_specs):
        info = build_detail_sheet(
            wb,
            d_spec,
            str(d_spec.get("sheet") or f"Ngày {idx + 1}"),
            used_names,
        )
        detail_infos.append(info)

    sum_cols: list[dict[str, Any]] = summary_spec.get("columns") or [{"label": "Ngày", "type": "date"}, {"label": "Số dòng", "type": "number", "sum": True}]
    sum_rows: list[list[Any]] = summary_spec.get("rows") or []

    last_col = len(sum_cols) - 1
    title = str(summary_spec.get("title") or "TỔNG HỢP THEO NGÀY").strip()
    subtitle = str(summary_spec.get("subtitle") or f"Liên kết công thức tự động qua {len(detail_infos)} ngày chi tiết").strip()

    font_name = "Arial"
    fmt_banner = wb.add_format({
        "font_name": font_name, "font_size": 14, "bold": True, "font_color": "#FFFFFF",
        "bg_color": NAVY_BANNER, "align": "left", "valign": "vcenter", "indent": 1,
    })
    fmt_subtitle = wb.add_format({
        "font_name": font_name, "font_size": 9, "italic": True, "font_color": "#E2E8F0",
        "bg_color": NAVY_BANNER, "align": "left", "valign": "vcenter", "indent": 1,
    })
    fmt_header = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "font_color": "#FFFFFF",
        "bg_color": "#1D5E6B", "align": "center", "valign": "vcenter", "border": 1, "border_color": "#FFFFFF",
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
        "font_color": NAVY_DARK, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": NAVY_BANNER,
    })
    fmt_tot_num = wb.add_format({
        "font_name": font_name, "font_size": 10, "bold": True, "align": "right", "num_format": "#,##0",
        "bg_color": BG_BLUE_SOFT, "font_color": HANA_BLUE, "border": 1, "border_color": BORDER_MED, "top": 2, "top_color": NAVY_BANNER,
    })

    span_cols = max(last_col, 9)
    ws_sum.merge_range(0, 0, 0, span_cols, title, fmt_banner)
    ws_sum.set_row(0, 30)
    ws_sum.merge_range(1, 0, 1, span_cols, subtitle, fmt_subtitle)
    ws_sum.set_row(1, 19)
    ws_sum.set_row(2, 8)

    header_row = 3
    ws_sum.set_row(header_row, 26)
    for c_idx, col in enumerate(sum_cols):
        ws_sum.write_string(header_row, c_idx, str(col.get("label") or ""), fmt_header)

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
    col_totals = [0.0 for _ in sum_cols]
    for r_offset, row in enumerate(sum_rows):
        r = data_start + r_offset
        ws_sum.set_row(r, 22)
        day_text = str(row[0] if row else "")
        matched_info = None
        if r_offset >= max(0, len(sum_rows) - len(detail_infos)):
            d_pos = r_offset - max(0, len(sum_rows) - len(detail_infos))
            if 0 <= d_pos < len(detail_infos):
                matched_info = detail_infos[d_pos]

        if matched_info:
            d_sheet = matched_info["sheet_name"]
            d_s = matched_info["data_start_excel"]
            d_e = matched_info["data_end_excel"]
            cnt_val = count_non_empty(matched_info["rows"], 0)
            col_totals[1] += cnt_val
            ws_sum.write_url(r, 0, f"internal:'{d_sheet}'!A1", fmt_link_day, string=day_text)
            ws_sum.write_formula(r, 1, f"=COUNTA('{d_sheet}'!A{d_s}:A{d_e})", fmt_cnt, cnt_val)
            for c_idx in range(2, len(sum_cols)):
                d_c_idx = sum_col_to_detail_idx.get(c_idx)
                fmt = fmt_money if sum_cols[c_idx].get("type") == "money" else fmt_cnt
                if d_c_idx is not None:
                    let = xl_col_to_name(d_c_idx)
                    s_val = sum(col_numbers(matched_info["rows"], d_c_idx))
                    col_totals[c_idx] += s_val
                    ws_sum.write_formula(r, c_idx, f"=SUM('{d_sheet}'!{let}{d_s}:{let}{d_e})", fmt, s_val)
                else:
                    val = to_number(row[c_idx] if c_idx < len(row) else 0) or 0.0
                    col_totals[c_idx] += val
                    ws_sum.write_number(r, c_idx, val, fmt)
        else:
            ws_sum.write_string(r, 0, day_text, fmt_cnt)
            for c_idx in range(1, len(sum_cols)):
                fmt = fmt_money if sum_cols[c_idx].get("type") == "money" else fmt_cnt
                val = to_number(row[c_idx] if c_idx < len(row) else 0) or 0.0
                col_totals[c_idx] += val
                ws_sum.write_number(r, c_idx, val, fmt)

    if len(sum_rows) > 0:
        last_data = data_start + len(sum_rows) - 1
        tot_row = last_data + 1
        ws_sum.set_row(tot_row, 24)
        ws_sum.write_string(tot_row, 0, f"Tổng ({len(sum_rows)} ngày)", fmt_tot_lbl)
        for c_idx in range(1, len(sum_cols)):
            let = xl_col_to_name(c_idx)
            ws_sum.write_formula(tot_row, c_idx, f"=SUM({let}{data_start + 1}:{let}{last_data + 1})", fmt_tot_num, col_totals[c_idx])

        ws_sum.autofilter(header_row, 0, last_data, last_col)

        val_col_idx = 2 if len(sum_cols) > 2 else 1
        chart = wb.add_chart({"type": "column"})
        chart.add_series({
            "name": str(sum_cols[val_col_idx].get("label") or "Số lượng"),
            "categories": [summary_name, data_start, 0, last_data, 0],
            "values": [summary_name, data_start, val_col_idx, last_data, val_col_idx],
            "fill": {"color": NAVY_BANNER},
            "data_labels": {"value": True},
        })
        chart.set_title({"name": "Biểu đồ xu hướng theo ngày", "name_font": {"size": 11, "bold": True, "color": NAVY_BANNER}})
        chart.set_legend({"position": "none"})
        ws_sum.insert_chart(header_row, max(last_col + 2, 5), chart, {"x_scale": 1.4, "y_scale": 1.2})

    widths = calc_col_widths(sum_cols, sum_rows, min_width=15)
    for c_idx, w in enumerate(widths):
        ws_sum.set_column(c_idx, c_idx, w)
    ws_sum.freeze_panes(header_row + 1, 0)
    ws_sum.hide_gridlines(2)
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
                detail_info = build_detail_sheet(wb, spec, detail_name, used_names)
                build_dashboard_sheet(wb, ws_dash, spec, detail_info)
            else:
                build_detail_sheet(wb, spec, str(spec.get("sheet") or "Dữ liệu"), used_names)
    wb.close()
    return buf.getvalue()

import hashlib
import hmac
import os
import time
from http.server import BaseHTTPRequestHandler


def verify_signature(ts_raw: str, sig_raw: str, body: bytes) -> bool:
    secret = (os.environ.get("EXCEL_HMAC_SECRET") or os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not secret or not ts_raw or not sig_raw:
        return False
    try:
        ts = int(ts_raw)
    except ValueError:
        return False
    if abs(int(time.time()) - ts) > 180:
        return False
    msg = f"{ts}.".encode("utf-8") + body
    expected = hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig_raw.strip().lower())


class handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        payload = json.dumps({
            "ok": True,
            "engine": "python-xlsxwriter",
            "xlsxwriter": getattr(xlsxwriter, "__version__", "unknown"),
        }).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self) -> None:
        try:
            length = int(self.headers.get("content-length") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > 25 * 1024 * 1024:
            self.send_response(400)
            self.end_headers()
            self.wfile.write(b"Invalid payload length")
            return

        body = self.rfile.read(length)
        ts_hdr = self.headers.get("x-hana-ts") or ""
        sig_hdr = self.headers.get("x-hana-sig") or ""
        if not verify_signature(ts_hdr, sig_hdr, body):
            self.send_response(403)
            self.end_headers()
            self.wfile.write(b"Forbidden")
            return

        try:
            spec = json.loads(body.decode("utf-8"))
            xlsx_bytes = generate_xlsx_bytes(spec)
        except Exception as exc:
            self.send_response(500)
            self.end_headers()
            self.wfile.write(str(exc).encode("utf-8"))
            return

        self.send_response(200)
        self.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
        self.send_header("Content-Length", str(len(xlsx_bytes)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(xlsx_bytes)
