// Kiểm thử Sales Intelligence trên CSDL thật: ba dòng tiền tách bạch (doanh số ký / nghiệm thu / thực thu), so sánh kỳ, công nợ + dòng tiền, phân quyền theo dữ liệu, trình tạo báo cáo có kiểm soát.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { DB_URL, expectError, makeQ, newClient, switchUser, U, type Q } from "./helpers";
import { activeContract, detail, type J } from "./sales-fixtures";

let c: pg.Client;
beforeAll(async () => {
  if (!DB_URL) throw new Error("Thiếu DATABASE_URL — xem README.");
  c = newClient();
  await c.connect();
});
afterAll(async () => {
  await c?.end();
});
async function scenario(fn: (q: Q, as: (u: string | null) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await fn(makeQ(c), (u) => switchUser(c, u));
  } finally {
    await c.query("rollback");
  }
}
const su = async (sql: string, params: unknown[] = []) => { await c.query("reset role"); await c.query("select set_config('request.jwt.claims', '', true)", []); return c.query(sql, params); };
const ex = async (q: Q, period = "month", cmp = "prev") => (await q("select bi_executive($1, null, null, $2) j", [period, cmp]))[0]!.j as J;

describe("Điều hành: doanh số ký ≠ nghiệm thu ≠ thực thu", () => {
  it("ba chỉ số tính từ ba nguồn khác nhau, không cộng lẫn; kỳ so sánh tính cùng công thức", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const before = await ex(q);
      const { ct } = await activeContract(q, as);
      const cd = await detail(q, ct);
      const value = Number(cd.row.initial_value);
      await q("select record_contract_acceptance($1, $2::jsonb)", [ct, JSON.stringify({ scope: "full", subject: "Toàn bộ", value: value / 2, confirmed_by_name: "Bà Lan" })]);
      await su("insert into public.incomes (org_id, occurred_on, amount, status) select id, current_date, 1234567, 'confirmed' from public.organizations limit 1");
      await su("insert into public.incomes (org_id, occurred_on, amount, status) select id, current_date, 999999, 'cancelled' from public.organizations limit 1"); // phiếu hủy không tính
      await as(U.leader);
      const after = await ex(q);
      expect(Number(after.current.bookings) - Number(before.current.bookings)).toBe(value); // doanh số ký
      expect(Number(after.current.accepted) - Number(before.current.accepted)).toBe(value / 2); // nghiệm thu một nửa
      expect(Number(after.current.cash) - Number(before.current.cash)).toBe(1234567); // thực thu độc lập với hai chỉ số trên
      expect(Number(after.current.new_contracts) - Number(before.current.new_contracts)).toBe(1);
      expect(Number(after.current.amendments)).toBe(Number(before.current.amendments));
      // cùng công thức cho kỳ trước / cùng kỳ năm trước: dữ liệu mới không rơi vào kỳ trước
      expect(Number(after.previous.bookings)).toBe(Number(before.previous.bookings));
      const yoy = await ex(q, "month", "yoy");
      expect(String(yoy.period.prev_from)).toBe(`${Number(String(yoy.period.from).slice(0, 4)) - 1}${String(yoy.period.from).slice(4)}`); // cùng ngày của năm trước
      // chuỗi theo tháng: tháng hiện tại khớp kỳ "month"
      const last = after.series[after.series.length - 1];
      expect(Number(last.bookings)).toBe(Number(after.current.bookings));
      expect(Number(last.cash)).toBe(Number(after.current.cash));
      // nghiệm thu khớp KPI hợp đồng (cùng sổ)
      const k = (await q("select contract_kpis() j"))[0]!.j as J;
      const all = await ex(q, "custom").catch(() => null);
      expect(all).toBeNull(); // custom cần ngày
      expect(Number(k.accepted_value)).toBeGreaterThanOrEqual(value / 2);
    });
  });

  it("kỳ không hợp lệ bị từ chối; người ngoài / không quyền BI bị chặn; kế toán không thấy giá vốn; trưởng nhóm không thấy tiền", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      await expectError(q("select bi_executive('custom', '2026-05-01', '2026-01-01')"), "không hợp lệ");
      await expectError(q("select bi_executive('custom', '2020-01-01', '2026-01-01')"), "800 ngày");
      await expectError(q("select bi_executive('weekly')"), "không hợp lệ");
      await as(U.ctv);
      await expectError(q("select bi_executive()"), "quyền");
      await as(U.truongnhom);
      const t = await ex(q);
      expect(t.fin_ok).toBe(false);
      expect(t.current.cash).toBeNull();
      expect(t.current.planned_profit).toBeNull();
      expect(t.snapshot.receivable).toBeNull();
      await expectError(q("select bi_ar()"), "tài chính");
      await expectError(q("select bi_cashflow()"), "tài chính");
      await as(U.ketoan);
      const k = await ex(q);
      expect(k.fin_ok).toBe(true);
      await as(U.outsider);
      expect(Number((await ex(q)).current.bookings)).toBe(0); // doanh nghiệp khác: không thấy dữ liệu của doanh nghiệp này
    });
  });
});

describe("Công nợ và dòng tiền", () => {
  it("tuổi nợ chia nhóm khớp tổng; công nợ chỉ từ mốc đã nghiệm thu chưa thu; dòng tiền tách có căn cứ / theo lịch / giả định", async () => {
    await scenario(async (q, as) => {
      const { ct } = await activeContract(q, as);
      await as(U.leader);
      const proj = (await q("select create_project_from_contract($1, $2) id", [ct, U.leader]))[0]!.id as string;
      const ar0 = (await q("select bi_ar() j"))[0]!.j as J;
      const cf0 = (await q("select bi_cashflow(8) j"))[0]!.j as J;
      expect(cf0.forecast).toHaveLength(8);
      const sched0 = cf0.forecast.reduce((s: number, w: J) => s + Number(w.scheduled), 0);
      // chưa nghiệm thu mốc → không phải công nợ; lịch thanh toán (theo lịch) có tiền
      const total0 = Number(ar0.total);
      await su("update public.project_milestones set acceptance = 'accepted', accepted_at = now() - interval '45 days', due_date = current_date - 40 where project_id = $1", [proj]);
      await as(U.ketoan);
      const ar = (await q("select bi_ar() j"))[0]!.j as J;
      const v = Number((await detail(q, ct)).row.current_value);
      expect(Number(ar.total) - total0).toBe(v);
      expect(ar.buckets.reduce((s: number, b: J) => s + Number(b.amount), 0)).toBe(Number(ar.total)); // nhóm tuổi nợ cộng đúng tổng
      expect(Number(ar.buckets.find((b: J) => b.key === "d31_60").amount)).toBeGreaterThanOrEqual(v); // quá hạn 40 ngày
      expect(ar.by_customer.length).toBeGreaterThan(0);
      const cf = (await q("select bi_cashflow(8) j"))[0]!.j as J;
      expect(Number(cf.forecast[0].evidenced)).toBeGreaterThanOrEqual(v); // quá hạn → tuần đầu
      const sched = cf.forecast.reduce((s: number, w: J) => s + Number(w.scheduled), 0);
      expect(sched).toBeLessThanOrEqual(sched0); // mốc đã nghiệm thu thì lịch thanh toán không đếm lại (không cộng trùng)
      expect(cf.definitions.assumed).toMatch(/Giả định/);
      // thu tiền → công nợ giảm
      await su("update public.project_milestones set payment = 'paid', paid_at = now() where project_id = $1", [proj]);
      await as(U.ketoan);
      expect(Number(((await q("select bi_ar() j"))[0]!.j as J).total)).toBe(total0);
    });
  });
});

describe("Phân tích khách hàng / sản phẩm / sản xuất / nhân viên", () => {
  it("top khách hàng, tập trung, sản phẩm, đơn hàng đúng hạn; nhân viên chỉ thấy phạm vi được xem", async () => {
    await scenario(async (q, as) => {
      const { ct } = await activeContract(q, as);
      await as(U.leader);
      const value = Number((await detail(q, ct)).row.initial_value);
      const cu = (await q("select bi_customers('month') j"))[0]!.j as J;
      expect(cu.top[0].bookings).toBeGreaterThanOrEqual(value);
      expect(cu.top5_share).toBeLessThanOrEqual(100);
      const pr = (await q("select bi_products('month') j"))[0]!.j as J;
      expect(pr.by_product.length).toBeGreaterThan(1);
      expect(Number(pr.total)).toBeGreaterThanOrEqual(value);
      expect(pr.cost_ok).toBe(true);
      expect(JSON.stringify(pr.by_product)).toMatch(/"margin_pct":\d/); // leader có quyền giá vốn → có biên lợi nhuận
      const sp = (await q("select bi_sales_people('month') j"))[0]!.j as J;
      expect(sp.people.find((p: J) => p.id === U.leader).bookings).toBeGreaterThanOrEqual(value);
      const pd = (await q("select bi_production('quarter') j"))[0]!.j as J;
      expect(pd.wip).toBeGreaterThanOrEqual(0);
      await as(U.truongnhom);
      const pr2 = (await q("select bi_products('month') j"))[0]!.j as J;
      expect(pr2.cost_ok).toBe(false);
      expect(JSON.stringify(pr2.by_product)).not.toMatch(/"margin_pct":\d/); // không có quyền giá vốn → không có biên
    });
  });
});

describe("Trình tạo báo cáo có kiểm soát", () => {
  it("chỉ nguồn / chiều / chỉ số trong danh sách trắng; không chèn SQL; kết quả khớp danh sách; chỉ số cần quyền bị chặn", async () => {
    await scenario(async (q, as) => {
      const { ct } = await activeContract(q, as);
      await as(U.leader);
      const src = (await q("select bi_report_sources() j"))[0]!.j as J[];
      expect(src.map((s) => s.key).sort()).toEqual(["contracts", "opportunities", "orders", "quotes"]);
      const sum = (await q("select bi_report_run('contracts', array['status'], $1::jsonb) j", [JSON.stringify([{ key: "current_value", agg: "sum" }, { key: "count" }])]))[0]!.j as J;
      const list = (await q("select contract_list(null, null, '{}'::jsonb, 'and', 'created', 'desc', 1, 0) j"))[0]!.j as J;
      expect(sum.rows.reduce((s: number, r: J) => s + Number(r.m1), 0)).toBe(Number(list.total)); // tổng số bản ghi khớp danh sách
      const act = sum.rows.find((r: J) => r.d1 === "active");
      expect(Number(act.m0)).toBeGreaterThanOrEqual(Number((await detail(q, ct)).row.current_value));
      // lọc theo chiều + tham số hóa: giá trị độc hại chỉ là một chuỗi so khớp
      const inj = (await q("select bi_report_run('contracts', array['status'], $1::jsonb, $2::jsonb) j", [JSON.stringify([{ key: "count" }]), JSON.stringify({ dim_status: "x' or '1'='1" })]))[0]!.j as J;
      expect(inj.rows).toHaveLength(0);
      await expectError(q("select bi_report_run('contracts; drop table x', array['status'], '[{\"key\":\"count\"}]'::jsonb)"), "Nguồn dữ liệu không hợp lệ");
      await expectError(q("select bi_report_run('contracts', array['status; drop table x'], '[{\"key\":\"count\"}]'::jsonb)"), "không thuộc nguồn");
      await expectError(q("select bi_report_run('contracts', array['status'], '[{\"key\":\"current_value\",\"agg\":\"sum); drop\"}]'::jsonb)"), "Phép tính");
      await expectError(q("select bi_report_run('contracts', array['status'], '[{\"key\":\"1) union select\"}]'::jsonb)"), "không thuộc nguồn");
      await expectError(q("select bi_report_run('contracts', array['status'], '[{\"key\":\"count\"}]'::jsonb, '{\"x\":\"1\"}'::jsonb)"), "không hợp lệ");
      await expectError(q("select bi_report_run('contracts', array['status'], '[]'::jsonb)"), "ít nhất một chỉ số");
      await expectError(q("select bi_report_run('contracts', array['status','owner_name','dept_name'], '[{\"key\":\"count\"}]'::jsonb)"), "tối đa 2");
      // nguồn khác
      const od = (await q("select bi_report_run('opportunities', array['stage_name'], $1::jsonb) j", [JSON.stringify([{ key: "value", agg: "sum" }, { key: "weighted", agg: "sum" }])]))[0]!.j as J;
      expect(od.columns).toHaveLength(3);
      expect((await su("select count(*)::int n from public.audit_logs where action = 'report.run'")).rows[0].n).toBeGreaterThan(0); // mỗi lần chạy báo cáo được ghi nhật ký
      await as(U.leader);
      // quyền: ẩn chỉ số giá vốn; trưởng nhóm không có quyền dùng trình tạo báo cáo
      expect(src.find((s) => s.key === "contracts")!.measures.map((m: J) => m.key)).toEqual(expect.arrayContaining(["receivable", "planned_profit"])); // quản lý có quyền tài chính + giá vốn
      // thu hồi quyền giá vốn của vai trò quản lý → chỉ số giá vốn / lợi nhuận bị ẩn và bị chặn khi chạy
      await su("delete from public.role_permissions where role = 'manager' and permission = 'contracts.view_cost'");
      await as(U.leader);
      const s0 = (await q("select bi_report_sources() j"))[0]!.j as J[];
      expect(s0.find((s) => s.key === "contracts")!.measures.map((m: J) => m.key)).not.toContain("planned_profit");
      await expectError(q("select bi_report_run('contracts', array['status'], '[{\"key\":\"planned_profit\",\"agg\":\"sum\"}]'::jsonb)"), "quyền xem chỉ số");
      await as(U.ketoan);
      await expectError(q("select bi_report_sources()"), "quyền dùng trình tạo báo cáo"); // chỉ vai trò được cấp sales.report_builder
      await expectError(q("select bi_report_run('contracts', array['status'], '[{\"key\":\"count\"}]'::jsonb)"), "quyền dùng trình tạo báo cáo");
      await as(U.truongnhom);
      await expectError(q("select bi_report_sources()"), "quyền dùng trình tạo báo cáo");
    });
  });

  it("Metric Registry có đủ chỉ số báo cáo điều hành, mỗi chỉ số có công thức và nguồn", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const m = await q("select code, formula, source from public.metric_definitions where code like 'sales.%'");
      expect(m.length).toBeGreaterThanOrEqual(12);
      for (const r of m) { expect(String(r.formula).length).toBeGreaterThan(3); expect(String(r.source).length).toBeGreaterThan(1); }
    });
  });
});
