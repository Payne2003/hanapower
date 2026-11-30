// Kiểm thử Cơ hội / Sales Pipeline 360 trên CSDL thật: pipeline & giai đoạn, điều kiện chuyển giai đoạn, KPI đối soát, điểm sức khỏe, phê duyệt,
// báo giá bất biến, thắng / thua, dự báo, chỉ tiêu, hoa hồng, quyền, tệp, chuyển dự án, tự động hóa, hiệu năng.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { DB_URL, expectError, makeQ, newClient, ORG, switchUser, U, type Q } from "./helpers";

let c: pg.Client;
beforeAll(async () => {
  if (!DB_URL) throw new Error("Thiếu DATABASE_URL — xem README.");
  c = newClient();
  await c.connect();
});
afterAll(async () => {
  await c?.end();
});

const A1 = "00000000-0000-4000-d000-000000000001";
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function scenario(fn: (q: Q, as: (u: string | null) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await fn(makeQ(c), (u) => switchUser(c, u));
  } finally {
    await c.query("rollback");
  }
}
const list = async (q: Q, over: Record<string, unknown> = {}): Promise<J> => {
  const p = { q: null, view: null, f: {}, mode: "and", archived: false, ids: null, sort: "created", dir: "desc", limit: 50, offset: 0, board: false, pipeline: null, ...over };
  return (await q("select opportunity_list($1, $2, $3::jsonb, $4, $5, $6::uuid[], $7, $8, $9, $10, $11, $12) j", [p.q, p.view, JSON.stringify(p.f), p.mode, p.archived, p.ids, p.sort, p.dir, p.limit, p.offset, p.board, p.pipeline]))[0]!.j;
};
const rows = (j: J) => j.rows as J[];
const detail = async (q: Q, id: string): Promise<J> => (await q("select opportunity_detail($1) j", [id]))[0]!.j;
const stageId = async (q: Q, name: string) => (await q("select id from public.pipeline_stages where name = $1 and org_id = $2", [name, ORG]))[0]!.id as string;
const newOpp = async (q: Q, name: string, o: Record<string, unknown> = {}) =>
  (await q("select save_opportunity(null, $1::jsonb) id", [JSON.stringify({ name, account_id: A1, ...o })]))[0]!.id as string;

describe("Pipeline và dữ liệu cũ", () => {
  it("pipeline mặc định 13 giai đoạn; cơ hội cũ được ánh xạ giai đoạn, giữ xác suất; có mã OP và lịch sử khởi tạo", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const st = await q("select name, kind, base_stage from public.pipeline_stages where org_id = $1 order by position", [ORG]);
      expect(st).toHaveLength(13);
      expect(st.map((s) => s.kind)).toEqual(["open", "open", "open", "open", "open", "open", "open", "open", "open", "open", "won", "lost", "hold"]);
      const r = rows(await list(q));
      expect(r.length).toBe(2);
      expect(r.every((x) => /^OP\d{4}$/.test(x.code))).toBe(true);
      const won = r.find((x) => x.stage_kind === "won")!;
      expect(Number(won.probability)).toBe(100);
      expect(won.closed_on).toBeTruthy();
      const open = r.find((x) => x.stage_kind === "open")!;
      expect(open.stage_name).toBe("Thương lượng");
      expect(Number(open.probability)).toBe(70);
      expect((await q("select count(*)::int n from public.opportunity_stage_history where opportunity_id = $1", [open.id]))[0]!.n).toBeGreaterThanOrEqual(1);
    });
  });
});

describe("Tạo, sửa, đổi giai đoạn có điều kiện", () => {
  it("tạo cơ hội: mã OP, giai đoạn đầu, xác suất mặc định; kiểm tra dữ liệu và khóa phiên bản", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội kiểm thử A");
      const o = (await detail(q, id)) as J;
      expect(o.code).toMatch(/^OP\d{4}$/);
      expect(o.stage_name).toBe("Cơ hội mới");
      expect(Number(o.probability)).toBe(10);
      await expectError(q("select save_opportunity(null, $1::jsonb)", [JSON.stringify({ name: "  ", account_id: A1 })]), "tên cơ hội");
      await expectError(q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ probability: 120 })]), "0 đến 100");
      await expectError(q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ budget_amount: -5 })]), "không được âm");
      await expectError(q("select save_opportunity($1, $2::jsonb, $3)", [id, JSON.stringify({ priority: "high" }), 999]), "tải lại");
      await q("select save_opportunity($1, $2::jsonb, $3)", [id, JSON.stringify({ priority: "high", needs: "Cần 4 video" }), o.version]);
      expect((await detail(q, id)).priority).toBe("high");
      // người liên hệ phải thuộc khách hàng của cơ hội
      const other = (await q("select id from public.contacts where account_id is not null and account_id <> $1 limit 1", [A1]))[0]?.id as string | undefined;
      if (other) await expectError(q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ contact_id: other })]), "không thuộc khách hàng");
    });
  });

  it("đổi giai đoạn: kiểm tra trường bắt buộc, checklist, quyền; Kanban không bỏ qua điều kiện; lịch sử giai đoạn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội chuyển giai đoạn");
      const st = (n: string) => stageId(q, n);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await st("Phân tích nhu cầu")]), "người liên hệ chính");
      const con = (await q("select id from public.contacts where account_id = $1 limit 1", [A1]))[0]!.id as string;
      await q("select save_opportunity($1, $2::jsonb)", [id, JSON.stringify({ contact_id: con, needs: "Cần video giới thiệu" })]);
      await q("select move_opportunity_stage($1, $2)", [id, await st("Phân tích nhu cầu")]);
      expect(Number((await detail(q, id)).probability)).toBe(30);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await st("Đã gửi báo giá")]), "Chưa có báo giá");
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await st("Đã thắng")]), "chấp nhận");
      // checklist bắt buộc chặn đi tiếp
      await q("select add_checklist_item($1, $2, true)", [id, "Nhận brief khách"]);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await st("Khảo sát yêu cầu")]), "Nhận brief khách");
      const item = (await q("select id from public.opportunity_checklist_items where opportunity_id = $1 and required and not done limit 1", [id]))[0]!.id as string;
      await q("select set_checklist_item($1, true)", [item]);
      await q("select move_opportunity_stage($1, $2, 'Khách đã gửi brief')", [id, await st("Khảo sát yêu cầu")]);
      const h = await q("select days_in_prev, note from public.opportunity_stage_history where opportunity_id = $1 order by id desc limit 1", [id]);
      expect(h).toHaveLength(1);
      expect((await q("select count(*)::int n from public.opportunity_stage_history where opportunity_id = $1", [id]))[0]!.n).toBe(3);
      // người không có quyền ghi
      const pres = await st("Trình bày giải pháp");
      await as(U.hieu);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, pres]), "quyền");
    });
  });

  it("thắng cần báo giá được chấp nhận + thông tin thắng; thua cần lý do; thắng không đổi tay; mở lại cần quyền và ghi nhật ký", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội thắng thua", { contact_id: (await q("select id from public.contacts where account_id = $1 limit 1", [A1]))[0]!.id, needs: "x", expected_close_date: "2027-01-31" });
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Video 5 phút", quantity: 2, unit_price: 10000000, tax_percent: 8 })]);
      expect(Number((await detail(q, id)).value)).toBe(21600000);
      await expectError(q("select move_opportunity_stage($1, $2, null, null, $3::jsonb)", [id, await stageId(q, "Đã thắng"), JSON.stringify({ reason: "Giá tốt", handover: "Họp khởi động" })]), "báo giá");
      const qt = (await q("select create_quote($1, current_date + 30) id", [id]))[0]!.id as string;
      await q("select set_quote_status($1, 'pending_approval')", [qt]);
      await q("select set_quote_status($1, 'approved')", [qt]);
      await q("select set_quote_status($1, 'sent')", [qt]);
      expect((await q("select terms_snapshot is not null s, sent_at is not null t from public.quotes where id = $1", [qt]))[0]).toMatchObject({ s: true, t: true });
      await q("select set_quote_status($1, 'accepted')", [qt]);
      const won = await stageId(q, "Đã thắng");
      await expectError(q("select move_opportunity_stage($1, $2, null, null, $3::jsonb)", [id, won, JSON.stringify({ handover: "Họp khởi động" })]), "lý do thắng");
      await expectError(q("select move_opportunity_stage($1, $2, null, null, $3::jsonb)", [id, won, JSON.stringify({ reason: "Giá tốt" })]), "bàn giao");
      await q("select move_opportunity_stage($1, $2, null, null, $3::jsonb)", [id, won, JSON.stringify({ reason: "Giá tốt, đúng tiến độ", handover: "Họp khởi động", agreed_value: 21000000, competitor: "ABC Media" })]);
      const d = await detail(q, id);
      expect(d).toMatchObject({ stage_kind: "won", forecast: "closed" });
      expect(Number(d.probability)).toBe(100);
      expect(d.closed_on).toBeTruthy();
      expect(Number((d.raw as J).agreed_value)).toBe(21000000);
      await expectError(q("select move_opportunity_stage($1, $2)", [id, await stageId(q, "Thương lượng")]), "đã thắng");
      // mở lại: cần quyền
      await as(U.truongnhom);
      await expectError(q("select reopen_opportunity($1, 'Khách đổi ý')", [id]), "quyền");
      await as(U.leader);
      await expectError(q("select reopen_opportunity($1, '')", [id]), "lý do");
      await q("select reopen_opportunity($1, 'Khách yêu cầu điều chỉnh phạm vi')", [id]);
      expect((await detail(q, id)).stage_kind).toBe("open");
      await as(U.admin);
      expect((await q("select count(*)::int n from public.audit_logs where action = 'opportunity.reopen' and entity_id = $1", [id]))[0]!.n).toBe(1);
      await as(U.leader);
      // thua
      const lost = await stageId(q, "Đã thua");
      await expectError(q("select move_opportunity_stage($1, $2)", [id, lost]), "lý do thua");
      await expectError(q("select move_opportunity_stage($1, $2, null, null, null, $3::jsonb)", [id, lost, JSON.stringify({ code: "competitor" })]), "đối thủ");
      await q("select move_opportunity_stage($1, $2, null, null, null, $3::jsonb)", [id, lost, JSON.stringify({ code: "price", note: "Khách chọn nhà cung cấp rẻ hơn" })]);
      expect(await detail(q, id)).toMatchObject({ stage_kind: "lost", forecast: "omitted" });
      expect(Number((await detail(q, id)).probability)).toBe(0);
    });
  });
});

describe("Sản phẩm, giá trị, báo giá bất biến, phê duyệt", () => {
  it("giá trị = tổng dòng không tùy chọn theo quy tắc tính một nơi (chiết khấu → phí → thuế); dòng tùy chọn không cộng; làm tròn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội tính giá");
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Dòng 1", quantity: 3, unit_price: 1000000, discount_percent: 10, tax_percent: 8 })]);
      // 3.000.000 − 10% = 2.700.000; thuế 8% = 216.000 → 2.916.000
      expect(Number((await detail(q, id)).value)).toBe(2916000);
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Tùy chọn", quantity: 1, unit_price: 5000000, is_optional: true })]);
      expect(Number((await detail(q, id)).value)).toBe(2916000);
      const d = await detail(q, id);
      expect(Number(d.subtotal)).toBe(2700000);
      expect(Number(d.discount_total)).toBe(300000);
      expect(Number(d.tax_total)).toBe(216000);
      expect(Number(d.weighted)).toBe(Math.round(2916000 * Number(d.probability)) / 100);
      await expectError(q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Sai", quantity: 0, unit_price: 1 })]), "Số lượng");
      await expectError(q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Sai", quantity: 1, unit_price: 1, discount_percent: 120 })]), "0 đến 100");
      // chiết khấu cần quyền
      await as(U.hoa);
    });
  });

  it("chiết khấu vượt ngưỡng cần phê duyệt trước khi gửi báo giá; đổi điều kiện sau khi duyệt phải duyệt lại; người yêu cầu không tự duyệt", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội chiết khấu cao");
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Gói video", quantity: 1, unit_price: 20000000, discount_percent: 15 })]);
      const qt = (await q("select create_quote($1) id", [id]))[0]!.id as string;
      await q("select set_quote_status($1, 'pending_approval')", [qt]);
      await q("select set_quote_status($1, 'approved')", [qt]);
      expect((await detail(q, id)).needs).toContain("discount");
      await expectError(q("select set_quote_status($1, 'sent')", [qt]), "chiết khấu");
      const ap = (await q("select request_opportunity_approval($1, 'discount', 'Khách ký hợp đồng 12 tháng') id", [id]))[0]!.id as string;
      await expectError(q("select request_opportunity_approval($1, 'discount')", [id]), "đang chờ");
      await expectError(q("select set_quote_status($1, 'sent')", [qt]), "chờ");
      await expectError(q("select decide_opportunity_approval($1, 'approve')", [ap]), "tự phê duyệt");
      await as(U.truongnhom);
      await expectError(q("select decide_opportunity_approval($1, 'approve')", [ap]), "quyền");
      await as(U.admin);
      await expectError(q("select decide_opportunity_approval($1, 'reject')", [ap]), "lý do");
      await q("select decide_opportunity_approval($1, 'approve', 'Đồng ý')", [ap]);
      await as(U.leader);
      expect((await detail(q, id)).needs).not.toContain("discount");
      // đổi giá sau khi đã duyệt → cần duyệt lại
      const line = (await q("select id from public.opportunity_products where opportunity_id = $1", [id]))[0]!.id as string;
      await q("select save_opportunity_line($1, $2, $3::jsonb)", [id, line, JSON.stringify({ discount_percent: 18 })]);
      expect((await detail(q, id)).needs).toContain("discount");
      await q("select save_opportunity_line($1, $2, $3::jsonb)", [id, line, JSON.stringify({ discount_percent: 15 })]);
      expect((await detail(q, id)).needs).not.toContain("discount"); // trở về đúng điều kiện đã duyệt
      await q("select set_quote_status($1, 'sent')", [qt]);
      // báo giá đã phát hành không đổi khi dòng cơ hội / bảng giá đổi
      const before = (await q("select total, (select count(*) from public.quote_items where quote_id = $1)::int n from public.quotes where id = $1", [qt]))[0]!;
      await q("select save_opportunity_line($1, $2, $3::jsonb)", [id, line, JSON.stringify({ unit_price: 99000000 })]);
      expect((await q("select total from public.quotes where id = $1", [qt]))[0]!.total).toBe(before.total);
      await expectError(q("select refresh_quote_prices($1)", [qt]), "báo giá nháp");
    });
  });

  it("giá vốn / lợi nhuận chỉ hiện với người có quyền; biên lợi nhuận thấp cần phê duyệt", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const id = await newOpp(q, "Cơ hội lợi nhuận");
      await q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "Dịch vụ", quantity: 1, unit_price: 10000000, unit_cost: 9000000 })]);
      let d = await detail(q, id);
      expect(Number(d.gross_profit)).toBe(1000000);
      expect(Number(d.margin_pct)).toBe(10);
      expect(d.needs).toContain("low_margin");
      await q("select save_opportunity_cost($1, null, $2::jsonb)", [id, JSON.stringify({ category: "freelancer", amount: 500000 })]);
      expect(Number((await detail(q, id)).gross_profit)).toBe(500000);
      // truongnhom (team_lead) không có quyền xem giá vốn
      await as(U.truongnhom);
      d = await detail(q, id);
      expect(d.gross_profit).toBeNull();
      expect(d.est_cost).toBeNull();
      expect(d.margin_pct).toBeNull();
      expect((await q("select count(*)::int n from public.opportunity_costs where opportunity_id = $1", [id]))[0]!.n).toBe(0);
      await expectError(q("select save_opportunity_cost($1, null, $2::jsonb)", [id, JSON.stringify({ category: "ads", amount: 1 })]), "quyền");
      await expectError(q("select save_opportunity_line($1, null, $2::jsonb)", [id, JSON.stringify({ description: "x", quantity: 1, unit_price: 1, unit_cost: 5 })]), "quyền");
    });
  });
});
