// HANA Connect mở rộng: tệp/ghi âm, thăm dò, thẻ bản ghi, hiện diện/đang gõ/đã xem, quản trị, lưu giữ, xuất dữ liệu.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { DB_URL, expectError, makeQ, newClient, setIdentity, switchUser, U, V, type Q } from "./helpers";

let c: pg.Client;
beforeAll(async () => { if (!DB_URL) throw new Error("Thiếu DATABASE_URL"); c = newClient(); await c.connect(); });
afterAll(async () => { await c?.end(); });
let cur: string | null = null;
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const su = async (sql: string, params: unknown[] = []) => { await c.query("reset role"); try { return (await c.query(sql, params)).rows as J[]; } finally { await setIdentity(c, cur); } };
async function scenario(fn: (q: Q, as: (u: string | null) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try { await fn(makeQ(c), async (u) => { cur = u; await switchUser(c, u); }); } finally { await c.query("rollback"); }
}
let n = 0; const cid = () => `ext-${Date.now()}-${++n}-xxxxxxxx`;
const PDF = "JVBERi0xLjQKJSVFT0YK"; // %PDF-1.4 …
const PNG_AS_PDF = "iVBORw0KGgo=";
const group = async (q: Q, members: string[], name = "Nhóm mở rộng") => (await q("select chat_create('group', $1, null, $2::uuid[]) id", [name, members]))[0]!.id as string;
const msgs = async (q: Q, conv: string) => ((await q("select chat_messages($1, null, null, 50, null) j", [conv]))[0]!.j as J).messages as J[];

describe("Tệp & ghi âm", () => {
  it("Tải tệp hợp lệ, gửi kèm tin, thành viên tải xuống được; người ngoài không", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      const f = (await q("select chat_add_file($1, 'bao-gia.pdf', 'application/pdf', $2) j", [conv, PDF]))[0]!.j as J;
      expect(f.size).toBeGreaterThan(0);
      await q("select chat_send($1, $2, '📎 bao-gia.pdf', null, null, $3::jsonb)", [conv, cid(), JSON.stringify({ type: "file", id: f.id, name: "gia-mao-danh.exe", mime: "x" })]);
      const m = (await msgs(q, conv)).find((x) => x.entity)!;
      expect(m.entity).toMatchObject({ type: "file", name: "bao-gia.pdf", mime: "application/pdf" }); // dựng lại từ dữ liệu thật, không tin máy khách
      await as(U.hieu);
      expect(((await q("select chat_get_file($1) j", [f.id]))[0]!.j as J).b64).toBe(PDF);
      await as(U.phong);
      await expectError(q("select chat_get_file($1)", [f.id]), /Không tìm thấy/);
      await expectError(q("select chat_add_file($1, 'x.pdf', 'application/pdf', $2)", [conv, PDF]), /Không tìm thấy/);
    });
  });
  it("Từ chối MIME lạ, nội dung không khớp, tệp lớn; không đính tệp của người khác; gỡ thành viên thì mất quyền tải", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      await expectError(q("select chat_add_file($1, 'a.html', 'text/html', $2)", [conv, PDF]), /không được hỗ trợ/);
      await expectError(q("select chat_add_file($1, 'a.pdf', 'application/pdf', $2)", [conv, PNG_AS_PDF]), /không khớp/);
      await expectError(q("select chat_add_file($1, 'a.pdf', 'application/pdf', '')", [conv]), /1 byte/);
      const big = Buffer.alloc(8388609, 1).toString("base64");
      await expectError(q("select chat_add_file($1, 'big.txt', 'text/plain', $2)", [conv, big]), /8 MB/);
      const voice = (await q("select chat_add_file($1, 'ghi-am.webm', 'audio/webm;codecs=opus', $2) j", [conv, Buffer.from("GkXfo0AgQoaBAUL3gQ", "base64").toString("base64")]))[0]!.j as J;
      expect(voice.mime).toBe("audio/webm");
      await q("select chat_send($1, $2, '🎤 Tin nhắn thoại', null, null, $3::jsonb)", [conv, cid(), JSON.stringify({ type: "file", id: voice.id })]);
      await as(U.hieu);
      const mine = (await q("select chat_add_file($1, 'h.pdf', 'application/pdf', $2) j", [conv, PDF]))[0]!.j as J;
      await as(U.leader);
      await expectError(q("select chat_send($1, $2, 'mượn tệp', null, null, $3::jsonb)", [conv, cid(), JSON.stringify({ type: "file", id: mine.id })]), /không hợp lệ/);
      await q("select chat_member_remove($1, $2)", [conv, U.hieu]);
      await as(U.hieu);
      await expectError(q("select chat_get_file($1)", [voice.id]), /Không tìm thấy/);
    });
  });
});

describe("Thăm dò ý kiến", () => {
  it("Bình chọn đơn/đa lựa chọn, ẩn danh, đóng thăm dò, người ngoài không thấy", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu, U.duy]);
      await expectError(q("select chat_poll_create($1, 'Chọn?', array['Chỉ một'])", [conv]), /2 đến 10/);
      const p = (await q("select chat_poll_create($1, 'Họp lúc nào?', array['9h','14h','16h']) j", [conv]))[0]!.j as J;
      expect((await msgs(q, conv)).find((m) => m.entity?.type === "poll")!.entity.id).toBe(p.poll_id);
      const get = async () => (await q("select chat_poll_get($1) j", [p.poll_id]))[0]!.j as J;
      let o = (await get()).options as J[];
      await as(U.hieu);
      await q("select chat_poll_vote($1, $2)", [p.poll_id, o[0]!.id]);
      await q("select chat_poll_vote($1, $2)", [p.poll_id, o[1]!.id]); // đơn lựa chọn: thay phiếu
      o = (await get()).options as J[];
      expect(o.map((x) => x.votes)).toEqual([0, 1, 0]);
      expect(o[1]!.mine).toBe(true);
      expect(JSON.stringify(await get())).not.toContain("Hiếu"); // ẩn danh
      await q("select chat_poll_vote($1, $2)", [p.poll_id, o[1]!.id]); // bấm lại = bỏ phiếu
      expect(((await get()).options as J[]).map((x) => x.votes)).toEqual([0, 0, 0]);
      await as(U.phong);
      await expectError(q("select chat_poll_get($1)", [p.poll_id]), /Không tìm thấy/);
      await as(U.hieu);
      await expectError(q("select chat_poll_close($1)", [p.poll_id]), /Chỉ người tạo/);
      await as(U.leader);
      await q("select chat_poll_close($1)", [p.poll_id]);
      await as(U.duy);
      await expectError(q("select chat_poll_vote($1, $2)", [p.poll_id, o[0]!.id]), /đã đóng/);
    });
  });
  it("Thăm dò nhiều lựa chọn cho phép chọn nhiều", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      const p = (await q("select chat_poll_create($1, 'Món nào?', array['A','B'], true) j", [conv]))[0]!.j as J;
      const o = ((await q("select chat_poll_get($1) j", [p.poll_id]))[0]!.j as J).options as J[];
      await q("select chat_poll_vote($1, $2)", [p.poll_id, o[0]!.id]); await q("select chat_poll_vote($1, $2)", [p.poll_id, o[1]!.id]);
      expect((((await q("select chat_poll_get($1) j", [p.poll_id]))[0]!.j as J).options as J[]).map((x) => x.votes)).toEqual([1, 1]);
    });
  });
});

describe("Thẻ bản ghi theo quyền người xem", () => {
  it("Chia sẻ khách hàng/video: người có quyền thấy thẻ; người không có quyền xem thì không chia sẻ được", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      const acc = (await su("select id from public.accounts where deleted_at is null limit 1"))[0]!.id as string;
      await q("select chat_share_record($1, 'account', $2, 'Khách này cần theo dõi')", [conv, acc]);
      const card = (await msgs(q, conv)).find((m) => m.entity?.type === "record")!;
      expect(card.entity).toMatchObject({ kind: "account", id: acc });
      expect(((await q("select chat_card('account', $1) j", [acc]))[0]!.j as J).href).toBe(`/tai-khoan/${acc}`);
      await as(U.hieu); // nội dung viên không có quyền CRM
      expect((await q("select chat_card('account', $1) j", [acc]))[0]!.j).toBeNull();
      await expectError(q("select chat_share_record($1, 'account', $2)", [conv, acc]), /không có quyền xem/);
      expect((await q("select chat_card('video', $1) j", [V(1)]))[0]!.j).not.toBeUndefined();
      await expectError(q("select chat_card('xyz', $1)", [acc]), /không hợp lệ/);
    });
  });
});

describe("Hiện diện, đang gõ, đã xem", () => {
  it("Online qua nhịp tim, ẩn được; đang gõ không hiện cho chính mình; đã xem theo từng người", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = (await q("select chat_open_direct($1) id", [U.hieu]))[0]!.id as string;
      await q("select chat_send($1, $2, 'xin chào')", [conv, cid()]);
      await as(U.hieu);
      let st = (await q("select chat_status($1) j", [conv]))[0]!.j as J;
      expect(st.online).toEqual([]); // chưa ai gửi nhịp tim → không giả online
      await q("select chat_heartbeat($1, true)", [conv]);
      await as(U.leader);
      st = (await q("select chat_status($1) j", [conv]))[0]!.j as J;
      expect(st.online).toEqual([U.hieu]);
      expect(st.typing.map((t: J) => t.id)).toEqual([U.hieu]);
      expect(st.receipts[0].last_read_seq).toBe(0); // Hiếu chưa đọc
      await as(U.hieu);
      await q("select chat_mark_read($1)", [conv]);
      expect(((await q("select chat_status($1) j", [conv]))[0]!.j as J).typing).toEqual([]); // không thấy chính mình đang gõ
      await as(U.leader);
      st = (await q("select chat_status($1) j", [conv]))[0]!.j as J;
      expect(st.receipts[0].last_read_seq).toBe(1);
      await as(U.hieu);
      await q("select chat_set_privacy(true, true)");
      await as(U.leader);
      st = (await q("select chat_status($1) j", [conv]))[0]!.j as J;
      expect(st.online).toEqual([]); expect(st.receipts).toEqual([]);
      await su("update public.chat_presence set hide_online = false, hide_receipts = false, last_seen = now() - interval '2 minutes' where user_id = $1", [U.hieu]);
      expect(((await q("select chat_status($1) j", [conv]))[0]!.j as J).online).toEqual([]); // quá hạn nhịp tim → offline
    });
  });
});

describe("Quản trị, lưu giữ, xuất dữ liệu", () => {
  it("Chỉ quản trị Trò chuyện; số liệu và danh sách kênh không lộ nội dung; lưu trữ kênh", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      await expectError(q("select chat_admin_overview()"), /Chỉ quản trị/);
      const ch = (await q("select chat_create('channel', 'Kênh nội bộ', null, '{}', 'private') id"))[0]!.id as string;
      await q("select chat_send($1, $2, 'bí mật của kênh')", [ch, cid()]);
      const dm = (await q("select chat_open_direct($1) id", [U.hieu]))[0]!.id as string;
      await q("select chat_send($1, $2, 'tin riêng')", [dm, cid()]);
      await as(U.admin);
      const ov = (await q("select chat_admin_overview() j"))[0]!.j as J;
      expect(ov.messages).toBeGreaterThanOrEqual(2);
      const list = (await q("select chat_admin_channels() j"))[0]!.j as J[];
      expect(list.some((x) => x.id === ch && x.members === 1)).toBe(true);
      expect(list.some((x) => x.id === dm)).toBe(false); // tin nhắn trực tiếp không nằm trong quản trị
      expect(JSON.stringify(list)).not.toContain("bí mật");
      await q("select chat_admin_archive($1, true)", [ch]);
      await as(U.leader);
      await expectError(q("select chat_send($1, $2, 'sau khi lưu trữ')", [ch, cid()]), /lưu trữ/);
      await as(U.admin);
      expect(((await q("select chat_admin_audit(20) j"))[0]!.j as J[]).some((a) => a.action === "chat.admin_archive")).toBe(true);
    });
  });
  it("Lưu giữ: xóa nội dung và tệp quá hạn, ghi nhật ký chỉ số lượng; xuất dữ liệu theo chính sách", async () => {
    await scenario(async (q, as) => {
      await as(U.admin);
      await expectError(q("select chat_admin_purge()"), /Chưa đặt/);
      await expectError(q("select chat_admin_save_settings(5, true)"), /check|chat_settings/);
      await q("select chat_admin_save_settings(90, true)");
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      await q("select chat_send($1, $2, 'tin cũ cần xóa')", [conv, cid()]);
      await q("select chat_send($1, $2, 'tin mới còn giữ')", [conv, cid()]);
      await q("select chat_add_file($1, 'cu.pdf', 'application/pdf', $2)", [conv, PDF]);
      const exp = (await q("select chat_export($1) j", [conv]))[0]!.j as J;
      expect(exp.messages).toHaveLength(2);
      await su("update public.chat_messages set created_at = now() - interval '120 days' where body = 'tin cũ cần xóa'");
      await su("update public.chat_files set created_at = now() - interval '120 days'");
      await as(U.admin);
      const r = (await q("select chat_admin_purge() j"))[0]!.j as J;
      expect(r).toMatchObject({ messages: 1, files: 1 });
      await as(U.leader);
      const ms = await msgs(q, conv);
      expect(ms.find((m) => m.seq === 1)!.deleted).toBe(true);
      expect(ms.find((m) => m.seq === 2)!.body).toBe("tin mới còn giữ");
      await as(U.admin);
      const log = ((await q("select chat_admin_audit(20) j"))[0]!.j as J[]).find((a) => a.action === "chat.purge")!;
      expect(JSON.stringify(log.details)).not.toContain("tin cũ");
      await q("select chat_admin_save_settings(90, false)");
      await as(U.leader);
      await expectError(q("select chat_export($1)", [conv]), /không cho phép xuất/);
    });
  });
});
