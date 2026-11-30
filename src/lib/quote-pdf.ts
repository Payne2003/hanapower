import "server-only";
import { vndInWords } from "@/lib/vn-words";
import { dmy, infoBox, letterhead, MUTED, newDoc, num, pageNumbers, paragraph, signatures, table, totals, vnd, left, width, type Col, type OrgInfo } from "@/lib/pdf-common";

export type QuotePdfData = {
  org: OrgInfo;
  quote: { code: string; version: number; created_at: string; expiry_date?: string | null; subtotal: number; tax_amount: number; total: number; note?: string | null; recipient_name?: string | null; billing_address?: string | null; status?: string; scope_of_work?: string | null; acceptance_criteria?: string | null; payment_terms?: string | null; delivery_days?: number | null; revision_limit?: number | null; discount_total?: number };
  customer: { name: string; tax_code?: string | null };
  opportunity: string;
  items: { position: number; description: string; unit?: string | null; quantity: number; unit_price: number; discount_percent?: number; fee_percent: number; tax_percent: number; amount: number }[];
  payments?: { label: string; percent: number; amount: number; due: string }[];
  signer?: string | null;
};

const COLS: Col[] = [
  { k: "stt", t: "STT", w: 30, a: "center" }, { k: "desc", t: "Nội dung", w: 136, a: "left" }, { k: "unit", t: "ĐVT", w: 36, a: "center" },
  { k: "qty", t: "SL", w: 30, a: "right" }, { k: "price", t: "Đơn giá", w: 72, a: "right" }, { k: "disc", t: "CK", w: 32, a: "right" }, { k: "fee", t: "Phí", w: 32, a: "right" },
  { k: "tax", t: "Thuế", w: 32, a: "right" }, { k: "amt", t: "Thành tiền", w: 95, a: "right", strong: true },
];
const PAY_COLS: Col[] = [{ k: "lb", t: "Đợt thanh toán", w: 200, a: "left" }, { k: "pc", t: "Tỷ lệ", w: 60, a: "right" }, { k: "due", t: "Điều kiện", w: 150, a: "left" }, { k: "am", t: "Số tiền", w: 105, a: "right", strong: true }];

/** Báo giá PDF khổ A4, tiếng Việt (font Be Vietnam Pro nhúng trong tệp). */
export function renderQuotePdf(d: QuotePdfData): Promise<Buffer> {
  const { doc, done } = newDoc(`Báo giá ${d.quote.code}`, d.org.name);
  letterhead(doc, d.org, "BÁO GIÁ", [`Số: ${d.quote.code}${d.quote.version > 1 ? ` (phiên bản ${d.quote.version})` : ""}`, `Ngày: ${dmy(d.quote.created_at)}`, `Hiệu lực đến: ${dmy(d.quote.expiry_date)}`]);
  if (d.quote.status && ["draft", "pending_approval", "approved"].includes(d.quote.status)) doc.font("regular").fontSize(9).fillColor(MUTED).text("BẢN NHÁP — CHƯA PHÁT HÀNH CHO KHÁCH HÀNG", left(doc), doc.y, { width: width(doc), align: "center" });
  infoBox(doc, [["Kính gửi", d.customer.name], ["Người nhận", d.quote.recipient_name], ["Địa chỉ", d.quote.billing_address], ["Mã số thuế", d.customer.tax_code], ["Nội dung", d.opportunity]]);
  table(doc, COLS, d.items.map((it, i) => ({
    stt: String(i + 1), desc: it.description, unit: it.unit ?? "", qty: num(it.quantity), price: vnd(it.unit_price), disc: it.discount_percent ? `${num(it.discount_percent)}%` : "—",
    fee: it.fee_percent ? `${num(it.fee_percent)}%` : "—", tax: it.tax_percent ? `${num(it.tax_percent)}%` : "—", amt: vnd(it.amount),
  })));
  totals(doc, [...(d.quote.discount_total ? [["Đã trừ chiết khấu", vnd(d.quote.discount_total)] as [string, string]] : []), ["Tạm tính", vnd(d.quote.subtotal)], ["Thuế", vnd(d.quote.tax_amount)], ["Tổng cộng", vnd(d.quote.total), true]]);
  doc.font("regular").fontSize(9).fillColor(MUTED).text(`Bằng chữ: ${vndInWords(d.quote.total)}.`, left(doc), doc.y + 4, { width: width(doc) });
  doc.y += 12;
  if (d.quote.scope_of_work) paragraph(doc, "Phạm vi công việc", d.quote.scope_of_work);
  if (d.quote.acceptance_criteria) paragraph(doc, "Tiêu chí nghiệm thu", d.quote.acceptance_criteria);
  if (d.quote.delivery_days) paragraph(doc, "Thời gian thực hiện", `${d.quote.delivery_days} ngày kể từ ngày hợp đồng có hiệu lực${d.quote.revision_limit !== null && d.quote.revision_limit !== undefined ? `; bao gồm tối đa ${d.quote.revision_limit} lần chỉnh sửa` : ""}.`);
  if (d.payments?.length) { doc.moveDown(0.5); table(doc, PAY_COLS, d.payments.map((p) => ({ lb: p.label, pc: `${num(p.percent)}%`, due: p.due, am: vnd(p.amount) }))); }
  if (d.quote.payment_terms) paragraph(doc, "Điều khoản thanh toán", d.quote.payment_terms);
  if (d.quote.note) paragraph(doc, "Ghi chú", d.quote.note);
  paragraph(doc, "Điều khoản", `Báo giá có hiệu lực đến ${dmy(d.quote.expiry_date)}. Giá đã bao gồm thuế như bảng trên. Điều kiện thanh toán và tiến độ thực hiện theo hợp đồng được hai bên thống nhất.`);
  if (d.org.bank_info) paragraph(doc, "Thông tin thanh toán", d.org.bank_info);
  signatures(doc, [{ title: "ĐẠI DIỆN KHÁCH HÀNG" }, { title: "ĐẠI DIỆN CÔNG TY", name: d.signer }]);
  pageNumbers(doc, `${d.org.name} · ${d.quote.code}`);
  doc.end();
  return done;
}
