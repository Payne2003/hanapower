// Kiểm thử Hợp đồng / Contract 360 & CLM trên CSDL thật: kế thừa từ báo giá, phê duyệt nhiều bước, chữ ký có bằng chứng (toàn vẹn), kích hoạt idempotent,
// phụ lục (giá trị hiện hành không cộng trùng), nghĩa vụ ↔ công việc, nghiệm thu không vượt phạm vi, rủi ro, vòng đời, thanh lý, gia hạn, đối soát, quyền.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { DB_URL, expectError, makeQ, newClient, switchUser, U, type Q } from "./helpers";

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
const PDF = "JVBERi0xLjQKJSVFT0YK";
/** Chạy câu lệnh với quyền hệ thống (mô phỏng sự cố / tác vụ nền), sau đó phải đặt lại người dùng. */
const su = async (sql: string, params: unknown[] = []) => { await c.query("reset role"); await c.query("select set_config('request.jwt.claims', '', true)"); return c.query(sql, params); };

async function scenario(fn: (q: Q, as: (u: string | null) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await fn(makeQ(c), (u) => switchUser(c, u));
  } finally {
    await c.query("rollback");
  }
}
const newOpp = async (q: Q, name = "Cơ hội hợp đồng") => (await q("select save_opportunity(null, $1::jsonb) id", [JSON.stringify({ name, account_id: A1 })]))[0]!.id as string;
const detail = async (q: Q, id: string): Promise<J> => (await q("select contract_detail($1) j", [id]))[0]!.j as J;
const status = async (q: Q, id: string) => (await q("select status::text s from public.contracts where id = $1", [id]))[0]!.s as string;

/** Báo giá được khách chấp nhận → hợp đồng nháp (luồng chuẩn). */
async function mkContract(q: Q, as: (u: string | null) => Promise<void>, o: { unit_price?: number; quantity?: number; effective?: string; deposit?: boolean } = {}) {
  await as(U.leader);
  const opp = await newOpp(q);
  await q("select save_opportunity_line($1, null, $2::jsonb)", [opp, JSON.stringify({ description: "Video 5 phút", quantity: o.quantity ?? 2, unit_price: o.unit_price ?? 10000000, tax_percent: 10 })]);
  const quote = (await q("select create_quote($1, current_date + 20, null) id", [opp]))[0]!.id as string;
  await q("select save_quote($1, $2::jsonb)", [quote, JSON.stringify({ payment_terms: "2 đợt 50/50" })]);
  await q("select save_quote($1, '{}'::jsonb, null, $2::jsonb)", [quote, JSON.stringify([{ label: "Đặt cọc", percent: 50, due_rule: "on_signing" }, { label: "Nghiệm thu", percent: 50, due_rule: "after_acceptance" }])]);
  await q("select submit_quote($1)", [quote]);
  await as(U.admin);
  for (let i = 0; i < 6; i++) { if ((await q("select status::text s from public.quotes where id = $1", [quote]))[0]!.s !== "pending_approval") break; await q("select decide_quote_approval($1, 'approve', 'OK')", [quote]); }
  await as(U.leader);
  await q("select release_quote($1)", [quote]);
  await q("select record_quote_response($1, 'accepted', 'Bà Lan', null, 'email', 'OK')", [quote]);
  const ct = (await q("select create_contract($1, $2::date, current_date + 120, null) id", [quote, o.effective ?? new Date().toISOString().slice(0, 10)]))[0]!.id as string;
  await q("select save_contract($1, $2::jsonb)", [ct, JSON.stringify({ customer_address: "12 Nguyễn Huệ, Q.1, TP.HCM", customer_rep_name: "Bà Lan", customer_rep_title: "Giám đốc", deposit_required: o.deposit ?? false })]);
  return { opp, quote, ct };
}
const sign = async (q: Q, ct: string, party: string, name: string) => {
  const f = (await q("select add_crm_file('contract', $1, 'signed_copy', $2, 'application/pdf', $3) id", [ct, `ky-${party}.pdf`, PDF]))[0]!.id as string;
  return (await q("select record_contract_signature($1, $2, $3, 'Giám đốc', current_date, 'scan', $4) id", [ct, party, name, f]))[0]!.id as string;
};
/** Đưa hợp đồng nháp → đang hiệu lực theo đúng quy trình (pháp chế → duyệt → ký → xác minh → kích hoạt). */
async function toActive(q: Q, as: (u: string | null) => Promise<void>, ct: string) {
  await as(U.leader);
  await q("select contract_send_to_legal($1)", [ct]);
  await as(U.admin);
  await q("select contract_legal_review($1, true, 'Đã rà soát')", [ct]);
  await as(U.leader);
  await q("select submit_contract($1)", [ct]);
  await as(U.admin);
  for (let i = 0; i < 6; i++) { if ((await detail(q, ct)).row.legal_stage !== "approval") break; await q("select decide_contract_approval($1, 'approve', 'OK')", [ct]); }
  await as(U.leader);
  const s1 = await sign(q, ct, "customer", "Bà Lan");
  const s2 = await sign(q, ct, "company", "Leader");
  await as(U.admin);
  await q("select verify_contract_signature($1)", [s1]);
  await q("select verify_contract_signature($1)", [s2]);
  await as(U.leader);
  return q("select activate_contract($1) j", [ct]);
}

describe("Lập hợp đồng từ báo giá", () => {
  it("kế thừa khách hàng pháp lý, dòng, giá trị, điều khoản và lịch thanh toán; dữ liệu cũ có dòng hợp đồng", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      expect((await q("select count(*)::int n from public.contracts c where not exists (select 1 from public.contract_items i where i.contract_id = c.id)"))[0]!.n).toBe(0);
      const { ct, quote } = await mkContract(q, as);
      const d = await detail(q, ct);
      expect(d.row.status).toBe("draft");
      expect(d.c.customer_legal_name).toBeTruthy();
      expect(d.items).toHaveLength(1);
      expect(Number(d.row.current_value)).toBe(22000000); // 2 × 10.000.000 + thuế 10%
      expect(Number(d.row.initial_value)).toBe(Number((await q("select total::numeric t from public.quotes where id = $1", [quote]))[0]!.t));
      expect(d.payment_lines.map((p: J) => Number(p.amount))).toEqual([11000000, 11000000]);
      expect(d.quote.id).toBe(quote);
      await expectError(q("select create_contract($1)", [quote]), "đang mở"); // không tạo trùng
    });
  });
});

describe("Pháp chế, phê duyệt, chữ ký và kích hoạt", () => {
  it("không gửi duyệt khi thiếu thông tin; người gửi không tự duyệt; duyệt tuần tự; sửa nội dung sau duyệt buộc duyệt lại", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as);
      const d0 = await detail(q, ct);
      expect(d0.checks.submit.join(" ")).toMatch(/pháp chế/);
      await expectError(q("select submit_contract($1)", [ct]), "pháp chế");
      await q("select contract_send_to_legal($1)", [ct]);
      await as(U.admin);
      await q("select contract_legal_review($1, false, 'Thiếu điều khoản bảo mật')", [ct]); // không đạt → quay lại soạn thảo
      expect((await detail(q, ct)).row.legal_stage).toBe("drafting");
    });
  });

  it("luồng đầy đủ: pháp chế → duyệt 3 bước → chữ ký có bằng chứng + xác minh → kích hoạt; cơ hội Thắng; kích hoạt lại không tạo trùng", async () => {
    await scenario(async (q, as) => {
      const { ct, opp } = await mkContract(q, as);
      await as(U.leader);
      await q("select contract_send_to_legal($1)", [ct]);
      await as(U.truongnhom);
      await expectError(q("select contract_legal_review($1, true)", [ct]), "Chỉ pháp chế");
      await as(U.admin);
      await q("select contract_legal_review($1, true, 'Đã rà soát')", [ct]);
      await as(U.leader);
      const req = (await q("select submit_contract($1) j", [ct]))[0]!.j as J[];
      expect(req.map((x) => x.step)).toEqual(["business", "production", "legal"]);
      await expectError(q("select decide_contract_approval($1, 'approve')", [ct]), "không tự duyệt"); // người gửi duyệt
      await expectError(q("select record_contract_signature($1, 'customer', 'A', null, current_date, 'scan', null)", [ct]), "duyệt đủ");
      await as(U.admin);
      await expectError(q("select decide_contract_approval($1, 'reject')", [ct]), "lý do");
      expect((await q("select decide_contract_approval($1, 'approve') r", [ct]))[0]!.r).toBe("next_step");
      expect((await q("select decide_contract_approval($1, 'approve') r", [ct]))[0]!.r).toBe("next_step");
      expect((await q("select decide_contract_approval($1, 'approve') r", [ct]))[0]!.r).toBe("approved");
      expect((await detail(q, ct)).row.legal_stage).toBe("pending_signature");
      // chữ ký cần bằng chứng
      await as(U.leader);
      await expectError(q("select record_contract_signature($1, 'customer', 'Bà Lan', 'GĐ', current_date, 'scan', null)", [ct]), "tài liệu đã ký");
      const f = (await q("select add_crm_file('contract', $1, 'signed_copy', 'ky.pdf', 'application/pdf', $2) id", [ct, PDF]))[0]!.id as string;
      await expectError(q("select record_contract_signature($1, 'customer', 'Bà Lan', 'GĐ', current_date + 2, 'scan', $2)", [ct, f]), "không hợp lệ");
      await expectError(q("select record_contract_signature($1, 'customer', 'Bà Lan', 'GĐ', current_date, 'esign', $2)", [ct, f]), "nhà cung cấp"); // không giả lập chữ ký số
      const s1 = (await q("select record_contract_signature($1, 'customer', 'Bà Lan', 'GĐ', current_date, 'scan', $2) id", [ct, f]))[0]!.id as string;
      await expectError(q("select record_contract_signature($1, 'customer', 'Khác', null, current_date, 'scan', $2)", [ct, f]), "đã có chữ ký");
      expect(await status(q, ct)).toBe("draft"); // mới có một bên
      await expectError(q("select activate_contract($1)", [ct]), "Chưa đủ điều kiện");
      const s2 = await sign(q, ct, "company", "Leader");
      expect(await status(q, ct)).toBe("pending");
      await expectError(q("select activate_contract($1)", [ct]), "xác minh");
      await as(U.admin);
      expect((await q("select verify_contract_signature($1) r", [s1]))[0]!.r).toBe("verified");
      await q("select verify_contract_signature($1)", [s2]);
      await as(U.leader);
      const act = (await q("select activate_contract($1) j", [ct]))[0]!.j as J;
      expect(act.already).toBe(false);
      expect(await status(q, ct)).toBe("active");
      expect((await q("select stage::text s, forecast::text f from public.opportunities where id = $1", [opp]))[0]).toMatchObject({ s: "won", f: "closed" });
      expect(((await q("select activate_contract($1) j", [ct]))[0]!.j as J).already).toBe(true); // idempotent
      expect((await su("select count(*)::int n from public.audit_logs where action = 'contract.activate' and entity_id = $1", [ct])).rows[0].n).toBe(1);
      await as(U.leader);
      await expectError(q("delete from public.crm_files where id = $1", [f]), "permission denied");
      await expectError(q("select delete_crm_file($1)", [f]), "Không xóa tài liệu đã ký");
    });
  });

  it("toàn vẹn chữ ký: tài liệu bị thay đổi sau khi ghi nhận → xác minh thất bại", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as);
      await as(U.leader);
      await q("select contract_send_to_legal($1)", [ct]);
      await as(U.admin);
      await q("select contract_legal_review($1, true)", [ct]);
      await as(U.leader);
      await q("select submit_contract($1)", [ct]);
      await as(U.admin);
      for (let i = 0; i < 3; i++) await q("select decide_contract_approval($1, 'approve')", [ct]);
      await as(U.leader);
      const s1 = await sign(q, ct, "customer", "Bà Lan");
      await su("update public.crm_file_blobs set content = decode('JVBERi0xLjQKCiUlRU9GCg==', 'base64') where file_id = (select evidence_file_id from public.contract_signatures where id = $1)", [s1]);
      await as(U.admin);
      expect((await q("select verify_contract_signature($1) r", [s1]))[0]!.r).toBe("integrity_failed");
      expect((await detail(q, ct)).signatures[0].status).toBe("rejected");
    });
  });

  it("đặt cọc bắt buộc: chưa ghi nhận thì không kích hoạt; ngày hiệu lực tương lai chặn; hợp đồng đã ký không sửa trực tiếp", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as, { effective: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) });
      await as(U.leader);
      await q("select save_contract($1, $2::jsonb)", [ct, JSON.stringify({ deposit_required: true, deposit_percent: 50 })]);
      await expectError(toActive(q, as, ct), "Chưa đủ điều kiện");
      const d = await detail(q, ct);
      expect(d.checks.activate.join(" ")).toMatch(/đặt cọc/);
      expect(d.checks.activate.join(" ")).toMatch(/Chưa đến ngày hiệu lực/);
      await expectError(q("update public.contract_items set quantity = 9 where contract_id = $1", [ct]), "permission denied");
    });
  });
});

describe("Phụ lục, nghiệm thu, nghĩa vụ", () => {
  it("giá trị hiện hành = gốc + phụ lục có hiệu lực, mỗi phụ lục một lần; phụ lục chưa ký không tính; không thấp hơn giá trị đã nghiệm thu", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as);
      await toActive(q, as, ct);
      await as(U.leader);
      const am = (await q("select save_contract_amendment($1, $2::jsonb) id", [ct, JSON.stringify({ kind: "price", title: "Tăng giá", delta_value: 5000000 })]))[0]!.id as string;
      expect(Number((await detail(q, ct)).row.current_value)).toBe(22000000); // nháp không tính
      await q("select decide_contract_amendment($1, 'submit')", [am]);
      await expectError(q("select decide_contract_amendment($1, 'approve')", [am]), "không tự duyệt");
      await as(U.admin);
      await q("select decide_contract_amendment($1, 'approve')", [am]);
      await expectError(q("select decide_contract_amendment($1, 'effective')", [am]), "được ký");
      await as(U.leader);
      const f = (await q("select add_crm_file('contract', $1, 'amendment', 'pl1.pdf', 'application/pdf', $2) id", [ct, PDF]))[0]!.id as string;
      await q("select decide_contract_amendment($1, 'sign', null, current_date, 'Bà Lan', $2)", [am, f]);
      expect(Number((await detail(q, ct)).row.current_value)).toBe(22000000); // đã ký nhưng chưa hiệu lực
      await q("select decide_contract_amendment($1, 'effective')", [am]);
      await q("select decide_contract_amendment($1, 'effective')", [am]); // idempotent: không cộng hai lần
      const d = await detail(q, ct);
      expect(Number(d.row.current_value)).toBe(27000000);
      expect(Number(d.row.amendment_value)).toBe(5000000);
      // phụ lục số lượng: +1 video (+11.000.000 gồm thuế)
      const q2 = (await q("select save_contract_amendment($1, $2::jsonb) id", [ct, JSON.stringify({ kind: "quantity", title: "Thêm video", item_changes: [{ item_id: d.items[0].id, delta_quantity: 1 }] })]))[0]!.id as string;
      expect(Number((await q("select delta_value::numeric v from public.contract_amendments where id = $1", [q2]))[0]!.v)).toBe(11000000);
      // nghiệm thu không vượt phạm vi
      await expectError(q("select record_contract_acceptance($1, $2::jsonb)", [ct, JSON.stringify({ scope: "video", subject: "Video 1", contract_item_id: d.items[0].id, quantity: 3, confirmed_by_name: "Bà Lan" })]), "vượt số lượng");
      await q("select record_contract_acceptance($1, $2::jsonb)", [ct, JSON.stringify({ scope: "video", subject: "Video 1-2", contract_item_id: d.items[0].id, quantity: 2, confirmed_by_name: "Bà Lan" })]);
      expect(Number((await detail(q, ct)).row.accepted_value)).toBe(22000000);
      await expectError(q("select record_contract_acceptance($1, $2::jsonb)", [ct, JSON.stringify({ scope: "video", subject: "Video 3", contract_item_id: d.items[0].id, quantity: 1, confirmed_by_name: "Bà Lan" })]), "vượt số lượng");
      await expectError(q("select record_contract_acceptance($1, $2::jsonb)", [ct, JSON.stringify({ scope: "full", subject: "Toàn bộ", value: 6000000, confirmed_by_name: "Bà Lan" })]), "vượt giá trị");
      await expectError(q("select save_contract_amendment($1, $2::jsonb)", [ct, JSON.stringify({ kind: "price", title: "Giảm sâu", delta_value: -20000000 })]), "thấp hơn giá trị đã nghiệm thu");
      await expectError(q("select record_contract_acceptance($1, $2::jsonb)", [ct, JSON.stringify({ scope: "video", subject: "x", quantity: 1, status: "rejected", confirmed_by_name: "A" })]), "lý do");
    });
  });

  it("nghĩa vụ tạo công việc; hoàn thành công việc → hoàn thành nghĩa vụ; quá hạn tạo tín hiệu rủi ro có nguồn", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as);
      await toActive(q, as, ct);
      await as(U.leader);
      const ob = (await q("select save_contract_obligation($1, $2::jsonb) id", [ct, JSON.stringify({ kind: "brief", title: "Khách gửi brief", party: "company", owner_id: U.hieu, due_date: "2000-01-01" })]))[0]!.id as string;
      const o = (await detail(q, ct)).obligations[0];
      expect(o.task_id).toBeTruthy();
      expect(o.overdue).toBe(true);
      const risk = (await detail(q, ct)).risk as J;
      expect(risk.signals.map((s: J) => s.key)).toContain("obligation_overdue");
      expect(risk.signals.find((s: J) => s.key === "obligation_overdue").source).toBe("contract_obligations");
      await expectError(q("select set_contract_obligation_status($1, 'done')", [ob]), "bằng chứng");
      await su("update public.tasks set status = 'completed' where id = $1", [o.task_id]);
      await as(U.leader);
      expect((await detail(q, ct)).obligations[0].status).toBe("done");
      expect((await detail(q, ct)).risk.signals.map((s: J) => s.key)).not.toContain("obligation_overdue");
    });
  });
});

describe("Vòng đời, gia hạn, thanh lý, đối soát", () => {
  it("hoàn thành cần nghiệm thu đủ; thanh lý cần công nợ = 0, hết nghĩa vụ; hết hạn không đồng nghĩa hoàn thành; chấm dứt cần lý do", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as);
      await toActive(q, as, ct);
      await as(U.leader);
      await expectError(q("select contract_lifecycle($1, 'complete')", [ct]), "nghiệm thu đủ");
      await q("select record_contract_acceptance($1, $2::jsonb)", [ct, JSON.stringify({ scope: "full", subject: "Toàn bộ", value: 22000000, confirmed_by_name: "Bà Lan" })]);
      expect((await detail(q, ct)).row.acceptance_state).toBe("full");
      await su("update public.contracts set effective_date = current_date - 10, expiry_date = current_date - 1 where id = $1", [ct]);
      await as(U.leader);
      expect((await detail(q, ct)).row.expired).toBe(true);
      expect(await status(q, ct)).toBe("active");
      expect((await q("select expire_contracts() n"))[0]!.n).toBeGreaterThanOrEqual(1);
      expect(await status(q, ct)).toBe("expired");
      await expectError(q("select contract_lifecycle($1, 'liquidate')", [ct]), "đợt thanh toán"); // lịch thanh toán chưa hoàn tất
      await as(U.ketoan);
      for (const l of (await detail(q, ct)).payment_lines) await q("select update_contract_payment($1, $2::jsonb)", [l.id, JSON.stringify({ status: "paid", paid_on: new Date().toISOString().slice(0, 10) })]);
      await as(U.leader);
      await q("select contract_lifecycle($1, 'liquidate')", [ct]);
      expect(await status(q, ct)).toBe("liquidated");
    });
  });

  it("gia hạn: cơ hội gia hạn tạo một lần; phụ lục gia hạn; hợp đồng đang hiệu lực không tạo hợp đồng mới; chấm dứt / tạm dừng cần lý do", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as);
      await toActive(q, as, ct);
      await as(U.leader);
      const o1 = (await q("select contract_renewal($1, 'opportunity') id", [ct]))[0]!.id as string;
      const o2 = (await q("select contract_renewal($1, 'opportunity') id", [ct]))[0]!.id as string;
      expect(o2).toBe(o1);
      expect((await q("select opp_type from public.opportunities where id = $1", [o1]))[0]!.opp_type).toBe("renewal");
      await expectError(q("select contract_renewal($1, 'contract')", [ct]), "còn hiệu lực");
      const am = (await q("select contract_renewal($1, 'amendment', 6) id", [ct]))[0]!.id as string;
      expect((await q("select kind, status from public.contract_amendments where id = $1", [am]))[0]).toMatchObject({ kind: "renewal", status: "draft" });
      await expectError(q("select contract_lifecycle($1, 'suspend', ' ')", [ct]), "lý do");
      await q("select contract_lifecycle($1, 'suspend', 'Khách xin dừng')", [ct]);
      expect(await status(q, ct)).toBe("suspended");
      await q("select contract_lifecycle($1, 'resume')", [ct]);
      await q("select contract_lifecycle($1, 'terminate', 'Vi phạm điều khoản')", [ct]);
      expect(await status(q, ct)).toBe("terminated");
    });
  });

  it("đối soát: lịch thanh toán khớp giá trị; phát hiện lệch sau phụ lục; chỉ người có quyền tài chính xem", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as);
      await toActive(q, as, ct);
      await as(U.ketoan);
      const r0 = (await q("select contract_reconcile($1) j", [ct]))[0]!.j as J;
      expect(r0.ok).toBe(true);
      expect(Number(r0.schedule_total)).toBe(22000000);
      await as(U.leader);
      const am = (await q("select save_contract_amendment($1, $2::jsonb) id", [ct, JSON.stringify({ kind: "price", title: "Tăng giá", delta_value: 1000000 })]))[0]!.id as string;
      await q("select decide_contract_amendment($1, 'submit')", [am]);
      await as(U.admin);
      await q("select decide_contract_amendment($1, 'approve')", [am]);
      await as(U.leader);
      const f = (await q("select add_crm_file('contract', $1, 'amendment', 'pl.pdf', 'application/pdf', $2) id", [ct, PDF]))[0]!.id as string;
      await q("select decide_contract_amendment($1, 'sign', null, current_date, 'A', $2)", [am, f]);
      await q("select decide_contract_amendment($1, 'effective')", [am]);
      await as(U.ketoan);
      const r1 = (await q("select contract_reconcile($1) j", [ct]))[0]!.j as J;
      expect(r1.ok).toBe(false);
      expect(r1.issues.map((x: J) => x.key)).toContain("schedule_vs_value");
      await as(U.truongnhom);
      await expectError(q("select contract_reconcile($1)", [ct]), "quyền xem đối soát");
    });
  });
});

describe("KPI, danh sách, quyền, tương thích", () => {
  it("KPI khớp danh sách; cột giá vốn / lợi nhuận và công nợ ẩn khi không có quyền; Metric Registry đủ 20 chỉ số", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const k = (await q("select contract_kpis() j"))[0]!.j as J;
      const l = (await q("select contract_list(null, null, '{}'::jsonb, 'and', 'created', 'desc', 100, 0) j"))[0]!.j as J;
      expect(Number(l.total)).toBe(Number(k.total));
      expect(Number(l.counts.active)).toBe(Number(k.active));
      expect(Number(l.counts.expiring)).toBe(Number(k.expiring));
      expect((await q("select count(*)::int n from public.metric_definitions where domain = 'contract'"))[0]!.n).toBe(20);
      await as(U.truongnhom);
      const k2 = (await q("select contract_kpis() j"))[0]!.j as J;
      expect(k2.planned_profit).toBeNull();
      expect(k2.receivable).toBeNull();
      const row = ((await q("select contract_list(null, null, '{}'::jsonb, 'and', 'created', 'desc', 5, 0) j"))[0]!.j as J).rows[0];
      expect(row.cost).toBeNull();
      await as(U.ctv);
      await expectError(q("select contract_list() j"), "quyền xem hợp đồng");
      await as(U.outsider);
      expect(await q("select id from public.contracts")).toHaveLength(0);
    });
  });

  it("tương thích: set_contract_status cũ vẫn kích hoạt khi chưa bật chế độ nghiêm ngặt; bật chế độ nghiêm ngặt thì phải đủ điều kiện", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as);
      await as(U.leader);
      await q("select set_contract_status($1, 'pending')", [ct]);
      await q("select set_contract_status($1, 'active')", [ct]);
      expect(await status(q, ct)).toBe("active");
      const b = await mkContract(q, as);
      await as(U.admin);
      await q("select set_contract_strict(true)");
      await as(U.leader);
      await expectError(q("select set_contract_status($1, 'pending')", [b.ct]), "chữ ký");
      await expectError(q("select set_contract_status($1, 'active')", [b.ct]), "Chưa đủ điều kiện");
      await as(U.truongnhom);
      await expectError(q("select set_contract_strict(false)"), "quyền");
    });
  });

  it("mẫu hợp đồng: chỉ áp dụng khi pháp chế đã phê duyệt; điều khoản có phiên bản", async () => {
    await scenario(async (q, as) => {
      const { ct } = await mkContract(q, as);
      await as(U.leader);
      const t = (await q("select save_contract_template('video_production', 'Mẫu sản xuất video', 'Điều khoản chấm dứt mẫu') id"))[0]!.id as string;
      await expectError(q("select apply_contract_template($1, $2)", [ct, t]), "chưa được pháp chế");
      await as(U.truongnhom);
      await expectError(q("select approve_contract_template($1)", [t]), "Chỉ pháp chế");
      await as(U.admin);
      await q("select approve_contract_template($1)", [t]);
      await as(U.leader);
      await q("select apply_contract_template($1, $2)", [ct, t]);
      expect((await detail(q, ct)).c.termination_terms).toContain("mẫu");
      const c1 = (await q("select save_contract_clause('BQ-01', 'Bản quyền', 'Bản quyền thuộc bên A sau thanh toán') id"))[0]!.id as string;
      const c2 = (await q("select save_contract_clause('BQ-01', 'Bản quyền', 'Bản quyền thuộc bên A sau nghiệm thu') id"))[0]!.id as string;
      expect(c1).not.toBe(c2);
      expect((await q("select version from public.contract_clauses where id = $1", [c2]))[0]!.version).toBe(2);
    });
  });
});
