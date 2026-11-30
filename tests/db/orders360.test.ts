// Kiểm thử Đơn hàng / Order 360 trên CSDL thật: phân bổ không vượt cam kết (idempotent), xác nhận, WBS ↔ công việc, QC, chỉnh sửa, bàn giao, nghiệm thu (sổ chung với hợp đồng, không cộng trùng),
// tạm dừng / hủy / hoàn thành, liên kết video, chi phí, nguồn lực, KPI, quyền.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { DB_URL, expectError, makeQ, newClient, switchUser, U, type Q } from "./helpers";
import { activeContract, detail, orderDetail, type J } from "./sales-fixtures";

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
const status = async (q: Q, id: string) => (await q("select status::text s from public.orders where id = $1", [id]))[0]!.s as string;
const su = async (sql: string, params: unknown[] = []) => { await c.query("reset role"); await c.query("select set_config('request.jwt.claims', '', true)", []); return c.query(sql, params); };
const due = () => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

/** Đơn hàng đã xác nhận và phân công, sẵn sàng sản xuất. */
async function readyOrder(q: Q, as: (u: string | null) => Promise<void>, o: Parameters<typeof activeContract>[2] = {}) {
  const { ct } = await activeContract(q, as, o);
  await as(U.leader);
  const ord = (await q("select create_order_from_contract($1, null, $2) id", [ct, due()]))[0]!.id as string;
  await q("select order_confirm($1)", [ord]);
  const d = await orderDetail(q, ord);
  for (const i of d.items) await q("select order_assign_item($1, $2, null)", [i.id, U.hieu]);
  await q("select order_generate_wbs($1)", [ord]);
  return { ct, ord };
}
/** Đưa dòng đến trạng thái chờ khách duyệt: làm xong WBS sản xuất, đạt QC. */
async function toReview(q: Q, as: (u: string | null) => Promise<void>, ord: string, itemId: string) {
  await as(U.leader);
  await q("select order_item_status($1, 'in_production')", [itemId]);
  const d = await orderDetail(q, ord);
  for (const w of d.wbs.filter((x: J) => x.order_item_id === itemId)) await q("select set_order_wbs_status($1, 'done')", [w.id]);
  await q("select order_item_status($1, 'qc')", [itemId]);
  for (const k of (await orderDetail(q, ord)).qc.filter((x: J) => x.order_item_id === itemId)) await q("select order_qc_set($1, 'passed')", [k.id]);
  await q("select order_item_status($1, 'review')", [itemId]);
}

describe("Phân bổ từ hợp đồng", () => {
  it("phân bổ toàn bộ số lượng còn lại; idempotent theo khóa; không phân bổ vượt cam kết giữa nhiều đơn; hợp đồng chưa hiệu lực bị chặn", async () => {
    await scenario(async (q, as) => {
      const { ct } = await activeContract(q, as);
      const cd = await detail(q, ct);
      const [v] = cd.items as [J, J];
      // đơn 1: 2/3 video
      const o1 = (await q("select create_order_from_contract($1, $2::jsonb, $3, null, 'khoa-1') id", [ct, JSON.stringify([{ contract_item_id: v.id, quantity: 2 }]), due()]))[0]!.id as string;
      expect((await q("select create_order_from_contract($1, $2::jsonb, $3, null, 'khoa-1') id", [ct, JSON.stringify([{ contract_item_id: v.id, quantity: 2 }]), due()]))[0]!.id).toBe(o1); // gửi lại: không tạo thêm
      expect((await q("select count(*)::int n from public.orders where request_key = 'khoa-1'"))[0]!.n).toBe(1);
      // đơn 2: xin 2 video nữa → vượt (chỉ còn 1)
      await expectError(q("select create_order_from_contract($1, $2::jsonb)", [ct, JSON.stringify([{ contract_item_id: v.id, quantity: 2 }])]), "vượt số lượng cam kết");
      expect((await q("select count(*)::int n from public.orders where contract_id = $1", [ct]))[0]!.n).toBe(1); // đơn lỗi không để lại bản ghi
      // đơn 2: tự phân bổ toàn bộ phần còn lại (1 video + 2 thumbnail)
      const o2 = (await q("select create_order_from_contract($1) id", [ct]))[0]!.id as string;
      const d2 = await orderDetail(q, o2);
      expect(d2.items.map((i: J) => Number(i.quantity)).sort()).toEqual([1, 2]);
      // tổng giá trị hai đơn = giá trị hợp đồng (không thiếu / thừa)
      const tot = (await q("select sum(total)::numeric s from public.orders where contract_id = $1", [ct]))[0]!.s;
      expect(Number(tot)).toBe(Number(cd.row.current_value));
      await expectError(q("select create_order_from_contract($1)", [ct]), "phân bổ hết");
      // hủy đơn 1 → giải phóng số lượng
      await q("select order_cancel($1, 'Khách đổi kế hoạch')", [o1]);
      const o3 = (await q("select create_order_from_contract($1, $2::jsonb) id", [ct, JSON.stringify([{ contract_item_id: v.id, quantity: 2 }])]))[0]!.id as string;
      expect(o3).toBeTruthy();
    });
  });

  it("hợp đồng nháp không tạo được đơn; người không có quyền bị chặn; create_order cũ vẫn dùng được", async () => {
    await scenario(async (q, as) => {
      const { mkContract } = await import("./sales-fixtures");
      const { ct: draft } = await mkContract(q, as);
      await expectError(q("select create_order_from_contract($1)", [draft]), "đang hiệu lực");
      const { ct } = await activeContract(q, as);
      await as(U.ketoan);
      await expectError(q("select create_order_from_contract($1)", [ct]), "quyền");
      await as(U.leader);
      const o = (await q("select create_order($1) id", [ct]))[0]!.id as string; // đường cũ
      await q("select set_order_status($1, 'active')", [o]);
      expect(await status(q, o)).toBe("active");
      await expectError(q("select set_order_status($1, 'quality_check')", [o]), "suy ra");
    });
  });
});

describe("Xác nhận, kế hoạch và sản xuất", () => {
  it("xác nhận cần hạn giao; WBS idempotent + công việc liên kết; hoàn thành công việc → đầu việc xong; chặn sản xuất khi thiếu người phụ trách", async () => {
    await scenario(async (q, as) => {
      const { ct } = await activeContract(q, as);
      await as(U.leader);
      const ord = (await q("select create_order_from_contract($1) id", [ct]))[0]!.id as string;
      await expectError(q("select order_confirm($1)", [ord]), "hạn giao");
      await expectError(q("select order_generate_wbs($1)", [ord]), "xác nhận đơn hàng");
      await q("select save_order($1, $2::jsonb)", [ord, JSON.stringify({ due_date: due(), priority: "high" })]);
      await q("select order_confirm($1)", [ord]);
      expect(await status(q, ord)).toBe("active");
      const items = (await orderDetail(q, ord)).items as J[];
      await expectError(q("select order_item_status($1, 'in_production')", [items[0]!.id]), "phụ trách");
      await q("select order_assign_item($1, $2, null)", [items[0]!.id, U.hieu]);
      expect((await q("select order_generate_wbs($1) n", [ord]))[0]!.n).toBe(2); // 2 dòng chưa có kế hoạch
      expect((await q("select order_generate_wbs($1) n", [ord]))[0]!.n).toBe(0); // lập lại: không tạo trùng
      const d = await orderDetail(q, ord);
      expect(d.wbs).toHaveLength(10);
      expect(d.qc).toHaveLength(8);
      expect(Number(d.row.progress)).toBe(0);
      expect(await status(q, ord)).toBe("active"); // dòng 2 chưa có người phụ trách → chưa sẵn sàng
      await q("select order_assign_item($1, $2, null)", [items[1]!.id, U.phong]);
      expect(await status(q, ord)).toBe("ready");
      const w1 = (d.wbs as J[]).find((w) => w.order_item_id === items[0]!.id && w.task_id)!; // dòng 1 có người phụ trách lúc lập WBS → có công việc liên kết
      expect(w1).toBeTruthy();
      await su("update public.tasks set status = 'completed' where id = $1", [w1.task_id]);
      await as(U.leader);
      const d2 = await orderDetail(q, ord);
      expect((d2.wbs as J[]).find((w) => w.id === w1.id)!.status).toBe("done");
      expect(Number(d2.row.progress)).toBeGreaterThan(0);
      await expectError(q("select delete_order_wbs($1)", [w1.id]), "đã hoàn thành");
      await expectError(q("select save_order_wbs($1, $2::jsonb)", [ord, JSON.stringify({ name: "Trễ hạn", kind: "post", planned_end: "2099-01-01" })]), "sau hạn giao");
    });
  });

  it("chuỗi sản xuất: không sang QC khi còn việc; không gửi khách khi QC chưa đạt; QC không đạt quay lại sản xuất; trạng thái đơn suy ra từ dòng", async () => {
    await scenario(async (q, as) => {
      const { ord } = await readyOrder(q, as);
      const items = (await orderDetail(q, ord)).items as J[];
      expect(await status(q, ord)).toBe("ready");
      await q("select order_item_status($1, 'in_production')", [items[0]!.id]);
      expect(await status(q, ord)).toBe("in_production");
      await expectError(q("select order_item_status($1, 'qc')", [items[0]!.id]), "chưa hoàn thành");
      for (const w of ((await orderDetail(q, ord)).wbs as J[]).filter((x) => x.order_item_id === items[0]!.id)) await q("select set_order_wbs_status($1, 'done')", [w.id]);
      await q("select order_item_status($1, 'qc')", [items[0]!.id]);
      await expectError(q("select order_item_status($1, 'review')", [items[0]!.id]), "chưa đạt");
      const checks = ((await orderDetail(q, ord)).qc as J[]).filter((x) => x.order_item_id === items[0]!.id);
      await expectError(q("select order_qc_set($1, 'failed')", [checks[0]!.id]), "lý do");
      await q("select order_qc_set($1, 'failed', 'Âm thanh nhiễu')", [checks[0]!.id]);
      expect(((await orderDetail(q, ord)).items as J[]).find((i) => i.id === items[0]!.id)!.status).toBe("in_production"); // không đạt → quay lại sản xuất
      await q("select order_item_status($1, 'qc')", [items[0]!.id]);
      for (const k of checks) await q("select order_qc_set($1, 'passed')", [k.id]);
      await q("select order_item_status($1, 'review')", [items[0]!.id]);
      expect(await status(q, ord)).toBe("customer_review");
      await as(U.hieu);
      await expectError(q("select order_qc_set($1, 'passed')", [checks[0]!.id]), "quyền"); // người sản xuất không tự xác nhận chất lượng
    });
  });
});

describe("Bàn giao và nghiệm thu (sổ chung với hợp đồng)", () => {
  it("bàn giao theo số lượng; nghiệm thu không vượt bàn giao; ghi một lần vào sổ hợp đồng; giá trị nghiệm thu đơn = hợp đồng; hoàn thành đơn", async () => {
    await scenario(async (q, as) => {
      const { ct, ord } = await readyOrder(q, as);
      const items = (await orderDetail(q, ord)).items as J[];
      const v = items.find((i) => Number(i.quantity) === 3)!;
      await expectError(q("select record_order_delivery($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 1, url: "https://x.test/v" })]), "gửi khách duyệt");
      await toReview(q, as, ord, v.id);
      await expectError(q("select record_order_delivery($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 1 })]), "liên kết");
      await expectError(q("select record_order_delivery($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 4, url: "https://x.test/v" })]), "vượt số lượng");
      await q("select record_order_delivery($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 2, url: "https://x.test/v1" })]);
      expect(((await orderDetail(q, ord)).items as J[]).find((i) => i.id === v.id)!.status).toBe("review"); // mới bàn giao một phần
      await expectError(q("select accept_order_item($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 3, confirmed_by_name: "Bà Lan" })]), "vượt số lượng đã bàn giao");
      await as(U.truongnhom);
      await expectError(q("select accept_order_item($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 1, confirmed_by_name: "Bà Lan" })]), "quyền");
      await as(U.leader);
      await q("select accept_order_item($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 2, confirmed_by_name: "Bà Lan" })]);
      const ac = await q("select quantity::numeric q, value::numeric v, order_item_id from public.contract_acceptances where contract_id = $1", [ct]);
      expect(ac).toHaveLength(1); // một sổ duy nhất, ghi một lần
      expect(ac[0]!.order_item_id).toBe(v.id);
      expect(Number(ac[0]!.v)).toBe(22000000); // 2/3 của 3 × 10.000.000 + thuế 10% = 33.000.000
      await q("select record_order_delivery($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 1, url: "https://x.test/v2" })]);
      expect(((await orderDetail(q, ord)).items as J[]).find((i) => i.id === v.id)!.status).toBe("delivered");
      await q("select accept_order_item($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 1, confirmed_by_name: "Bà Lan" })]);
      await expectError(q("select accept_order_item($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 1, confirmed_by_name: "Bà Lan" })]), "đã được bàn giao");
      expect(((await orderDetail(q, ord)).items as J[]).find((i) => i.id === v.id)!.status).toBe("accepted");
      const t = items.find((i) => i.id !== v.id)!;
      await toReview(q, as, ord, t.id);
      expect(await status(q, ord)).toBe("partial_delivery"); // dòng 1 đã nghiệm thu, dòng 2 mới chờ khách duyệt
      await q("select record_order_delivery($1, $2::jsonb)", [t.id, JSON.stringify({ quantity: 2, url: "https://x.test/t" })]);
      expect(await status(q, ord)).toBe("delivered"); // mọi dòng đã bàn giao / nghiệm thu
      await q("select accept_order_item($1, $2::jsonb)", [t.id, JSON.stringify({ quantity: 2, confirmed_by_name: "Bà Lan" })]);
      expect(await status(q, ord)).toBe("accepted");
      const od = await orderDetail(q, ord);
      expect(Number(od.row.accepted_value)).toBe(Number(od.row.total)); // nghiệm thu đủ giá trị đơn
      expect(Number((await detail(q, ct)).row.accepted_value)).toBe(Number(od.row.accepted_value)); // hợp đồng thấy cùng số — không cộng trùng
      await q("select order_complete($1)", [ord]);
      expect(await status(q, ord)).toBe("completed");
      await expectError(q("select save_order($1, '{\"priority\":\"low\"}'::jsonb)", [ord]), "đã đóng");
    });
  });

  it("hủy bàn giao: khôi phục trạng thái dòng; không hủy khi đã nghiệm thu quá phần còn lại", async () => {
    await scenario(async (q, as) => {
      const { ord } = await readyOrder(q, as);
      const v = ((await orderDetail(q, ord)).items as J[]).find((i) => Number(i.quantity) === 3)!;
      await toReview(q, as, ord, v.id);
      await q("select record_order_delivery($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 3, url: "https://x.test/all" })]);
      expect(((await orderDetail(q, ord)).items as J[]).find((i) => i.id === v.id)!.status).toBe("delivered");
      const dl = (await orderDetail(q, ord)).deliveries[0]!.id as string;
      await q("select accept_order_item($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 1, confirmed_by_name: "Bà Lan" })]);
      await expectError(q("select reject_order_delivery($1, 'Sai file')", [dl]), "nghiệm thu vượt");
    });
  });
});

describe("Chỉnh sửa theo yêu cầu khách", () => {
  it("đếm theo dòng, vượt cam kết thì đánh dấu phát sinh; xử lý xong phải QC lại; không ghi nhận khi chưa gửi khách", async () => {
    await scenario(async (q, as) => {
      const { ord } = await readyOrder(q, as, { revision_limit: 1 });
      const v = ((await orderDetail(q, ord)).items as J[]).find((i) => Number(i.quantity) === 3)!;
      await expectError(q("select add_order_revision($1, 'Bà Lan', 'Đổi nhạc nền')", [v.id]), "chờ khách duyệt");
      await toReview(q, as, ord, v.id);
      const r1 = (await q("select add_order_revision($1, 'Bà Lan', 'Đổi nhạc nền', null) id", [v.id]))[0]!.id as string;
      expect(await status(q, ord)).toBe("revision");
      await expectError(q("select resolve_order_revision($1, 'done')", [r1]), "kết quả");
      await q("select resolve_order_revision($1, 'done', 'Đã thay nhạc')", [r1]);
      let it = ((await orderDetail(q, ord)).items as J[]).find((i) => i.id === v.id)!;
      expect(it.status).toBe("qc"); // chỉnh sửa xong → kiểm tra chất lượng lại
      expect(Number(it.qc_blocking)).toBeGreaterThan(0); // mục QC được đặt lại
      for (const k of ((await orderDetail(q, ord)).qc as J[]).filter((x) => x.order_item_id === v.id)) await q("select order_qc_set($1, 'passed')", [k.id]);
      await q("select order_item_status($1, 'review')", [v.id]);
      const r2 = (await q("select add_order_revision($1, 'Bà Lan', 'Đổi phụ đề', null) id", [v.id]))[0]!.id as string;
      const rv = ((await orderDetail(q, ord)).revisions as J[]);
      expect(rv.find((r) => r.id === r1)!.chargeable).toBe(false);
      expect(rv.find((r) => r.id === r2)!.chargeable).toBe(true); // lần 2 > cam kết 1 lần
      await q("select resolve_order_revision($1, 'rejected', 'Ngoài phạm vi, cần phụ lục')", [r2]);
      it = ((await orderDetail(q, ord)).items as J[]).find((i) => i.id === v.id)!;
      expect(it.status).toBe("review"); // bị từ chối → quay lại chờ khách duyệt
    });
  });
});

describe("Tạm dừng, hủy, phân bổ lại", () => {
  it("tạm dừng cần lý do và khôi phục đúng trạng thái; không hủy khi đã bàn giao; sửa phân bổ không dưới số đã bàn giao", async () => {
    await scenario(async (q, as) => {
      const { ord } = await readyOrder(q, as);
      const v = ((await orderDetail(q, ord)).items as J[]).find((i) => Number(i.quantity) === 3)!;
      await expectError(q("select order_hold($1, ' ')", [ord]), "lý do");
      await q("select order_hold($1, 'Khách hoãn')", [ord]);
      expect(await status(q, ord)).toBe("on_hold");
      await expectError(q("select order_item_status($1, 'in_production')", [v.id]), "tạm dừng");
      await q("select order_hold($1, null, true)", [ord]);
      expect(await status(q, ord)).toBe("ready");
      await toReview(q, as, ord, v.id);
      await q("select record_order_delivery($1, $2::jsonb)", [v.id, JSON.stringify({ quantity: 2, url: "https://x.test" })]);
      await expectError(q("select order_cancel($1, 'Hủy thử')", [ord]), "bàn giao");
      await expectError(q("select order_set_items($1, $2::jsonb)", [ord, JSON.stringify([{ contract_item_id: v.contract_item_id, quantity: 1 }])]), "thấp hơn");
      await q("select order_set_items($1, $2::jsonb)", [ord, JSON.stringify([{ contract_item_id: v.contract_item_id, quantity: 2 }])]);
      expect(Number(((await orderDetail(q, ord)).items as J[]).find((i) => i.id === v.id)!.quantity)).toBe(2);
    });
  });
});

describe("Video, nguồn lực, chi phí, KPI, quyền", () => {
  it("tạo / gắn video từ dòng (dùng lại mô-đun Video), mỗi video một dòng; chi phí gắn video tính vào đơn, không cộng trùng với chi phí dự án", async () => {
    await scenario(async (q, as) => {
      const { ord } = await readyOrder(q, as);
      const items = (await orderDetail(q, ord)).items as J[];
      const vid = (await q("select order_item_video($1, 'create') id", [items[0]!.id]))[0]!.id as string;
      expect(vid).toBeTruthy();
      expect(((await orderDetail(q, ord)).items as J[])[0]!.video.code).toMatch(/^D\d+/);
      await expectError(q("select order_item_video($1, 'link', $2)", [items[1]!.id, vid]), "đã gắn");
      await expectError(q("select order_item_video($1, 'create') id", [items[0]!.id]), "đã có video");
      // chi phí gắn video (đã duyệt) → chi phí đơn hàng
      await su(`insert into public.expenses (org_id, occurred_on, video_id, amount, approval, payment) select org_id, current_date, $1, 1500000, 'approved', 'unpaid' from public.videos where id = $1`, [vid]);
      await as(U.leader);
      const od = await orderDetail(q, ord);
      expect(Number(od.row.cost)).toBe(1500000);
      expect(Number(od.cost.project_cost_unallocated)).toBe(0);
      await q("select order_item_video($1, 'unlink')", [items[0]!.id]);
      expect(Number((await orderDetail(q, ord)).row.cost ?? 0)).toBe(0); // không gắn video → không tính vào đơn
    });
  });

  it("kế hoạch nguồn lực + tải công việc; KPI khớp danh sách; ẩn giá vốn / lợi nhuận khi không có quyền; Metric Registry; người ngoài không thấy", async () => {
    await scenario(async (q, as) => {
      const { ord } = await readyOrder(q, as);
      await expectError(q("select save_order_resource($1, $2::jsonb)", [ord, JSON.stringify({ user_id: U.hieu, planned_hours: 0, start_date: "2026-12-01", end_date: "2026-12-05" })]), "lớn hơn 0");
      await q("select save_order_resource($1, $2::jsonb)", [ord, JSON.stringify({ user_id: U.hieu, role: "Dựng phim", planned_hours: 40, start_date: new Date().toISOString().slice(0, 10), end_date: due() })]);
      const w = (await q("select order_workload() j"))[0]!.j as J;
      expect(w.users.find((u: J) => u.user_id === U.hieu).hours).toBeGreaterThan(0);
      expect(w.capacity_hours_per_day).toBe(8);
      const k = (await q("select order_kpis() j"))[0]!.j as J;
      const l = (await q("select order_list(null, null, '{}'::jsonb, 'and', 'created', 'desc', 100, 0) j"))[0]!.j as J;
      expect(Number(l.total)).toBe(Number(k.total));
      expect(Number(l.counts.active)).toBe(Number(k.in_progress) - Number(l.counts.in_production));
      expect(Number(k.planned_profit)).toBeGreaterThan(0);
      expect((await q("select count(*)::int n from public.metric_definitions where domain = 'order'"))[0]!.n).toBe(19);
      await as(U.truongnhom);
      const k2 = (await q("select order_kpis() j"))[0]!.j as J;
      expect(k2.planned_profit).toBeNull();
      expect(((await q("select order_list() j"))[0]!.j as J).rows[0].planned_cost).toBeNull();
      await as(U.ctv);
      await expectError(q("select order_list() j"), "quyền xem đơn hàng");
      await as(U.outsider);
      expect(await q("select id from public.orders")).toHaveLength(0);
      expect(await q("select id from public.order_items")).toHaveLength(0);
    });
  });

  it("dữ liệu cũ: đơn hàng có sẵn mang dòng tổng hợp, không tính vào phân bổ của hợp đồng", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const legacy = await q("select o.id, o.total::numeric t, count(i.id)::int n, bool_and(i.legacy) l, sum(i.amount)::numeric a from public.orders o join public.order_items i on i.order_id = o.id group by o.id, o.total");
      expect(legacy.length).toBeGreaterThan(0);
      for (const r of legacy) { expect(r.n).toBeGreaterThanOrEqual(1); expect(Number(r.a)).toBe(Number(r.t)); }
      const d = await orderDetail(q, legacy[0]!.id as string);
      expect(d.row.legacy).toBe(true);
    });
  });
});
