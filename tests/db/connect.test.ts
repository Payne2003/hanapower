// Kiểm thử HANA Connect trên CSDL thật: lưu trước khi báo thành công, idempotent, thứ tự seq, chưa đọc theo con trỏ,
// cô lập kênh riêng tư, nhắc tên đúng phạm vi, thông báo không trùng, thu hồi quyền, tìm kiếm có kiểm quyền.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { DB_URL, expectError, makeQ, newClient, setIdentity, switchUser, U, type Q } from "./helpers";

let c: pg.Client;
beforeAll(async () => {
  if (!DB_URL) throw new Error("Thiếu DATABASE_URL — xem README.");
  c = newClient();
  await c.connect();
});
afterAll(async () => {
  await c?.end();
});
let cur: string | null = null;
/** Truy vấn với quyền cao (kiểm tra dữ liệu thô), rồi trả lại danh tính hiện tại. */
const su = async (sql: string, params: unknown[] = []) => {
  await c.query("reset role");
  try { return (await c.query(sql, params)).rows as J[]; } finally { await setIdentity(c, cur); }
};
async function scenario(fn: (q: Q, as: (u: string | null) => Promise<void>) => Promise<void>) {
  await c.query("begin");
  try {
    await fn(makeQ(c), async (u) => { cur = u; await switchUser(c, u); });
  } finally {
    await c.query("rollback");
  }
}
type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
let n = 0;
const cid = () => `cid-${Date.now()}-${++n}-xxxxxxxx`;
const send = async (q: Q, conv: string, body: string, o: { client?: string; mentions?: string[]; all?: boolean; reply?: string; thread?: string } = {}) =>
  (await q("select chat_send($1, $2, $3, $4, $5, null, $6::uuid[], $7) j", [conv, o.client ?? cid(), body, o.reply ?? null, o.thread ?? null, o.mentions ?? [], o.all ?? false]))[0]!.j as J;
const msgs = async (q: Q, conv: string, o: { before?: number; after?: number; thread?: string; limit?: number } = {}) =>
  (await q("select chat_messages($1, $2, $3, $4, $5) j", [conv, o.before ?? null, o.after ?? null, o.limit ?? 40, o.thread ?? null]))[0]!.j as J;
const group = async (q: Q, members: string[], name = "Nhóm thử") => (await q("select chat_create('group', $1, null, $2::uuid[]) id", [name, members]))[0]!.id as string;
const unread = async (q: Q) => (await q("select chat_unread_total() n"))[0]!.n as number;

describe("Hội thoại & gửi tin", () => {
  it("Tin nhắn trực tiếp: một cuộc duy nhất cho mỗi cặp, không nhắn chính mình", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const a = (await q("select chat_open_direct($1) id", [U.hieu]))[0]!.id;
      await as(U.hieu);
      const b = (await q("select chat_open_direct($1) id", [U.leader]))[0]!.id;
      expect(b).toBe(a);
      await expectError(q("select chat_open_direct($1)", [U.hieu]), /khác/);
    });
  });
  it("Gửi idempotent theo client_id; seq tăng đơn điệu; tin được lưu CSDL", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = (await q("select chat_open_direct($1) id", [U.hieu]))[0]!.id as string;
      const k = cid();
      const m1 = await send(q, conv, "Xin chào", { client: k });
      const dup = await send(q, conv, "Xin chào", { client: k });
      expect(dup.duplicate).toBe(true);
      expect(dup.id).toBe(m1.id);
      const m2 = await send(q, conv, "Tin thứ hai");
      const m3 = await send(q, conv, "Tin thứ ba");
      expect([m1.seq, m2.seq, m3.seq]).toEqual([1, 2, 3]);
      expect(Number((await su("select count(*)::int n from public.chat_messages where conversation_id = $1", [conv]))[0]!.n)).toBe(3);
    });
  });
  it("Chặn tin trống, quá dài, gửi quá nhanh, thiếu client_id", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = (await q("select chat_open_direct($1) id", [U.hieu]))[0]!.id as string;
      await expectError(send(q, conv, "   "), /trống/);
      await expectError(send(q, conv, "x".repeat(8001)), /quá dài/);
      await expectError(send(q, conv, "hi", { client: "ngan" }), /mã tin nhắn/);
      for (let i = 0; i < 30; i++) await send(q, conv, `tin ${i}`);
      await expectError(send(q, conv, "tin 31"), /quá nhanh/);
    });
  });
  it("Người không có quyền Trò chuyện (cộng tác viên) bị từ chối", async () => {
    await scenario(async (q, as) => {
      await as(U.ctv);
      await expectError(q("select chat_list()"), /không có quyền/);
      expect(await unread(q)).toBe(0);
    });
  });
});

describe("Chưa đọc theo con trỏ & phân trang", () => {
  it("Chưa đọc đồng bộ qua CSDL; đánh dấu đọc không lùi; đánh dấu chưa đọc từ một tin", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = (await q("select chat_open_direct($1) id", [U.hieu]))[0]!.id as string;
      await send(q, conv, "một"); await send(q, conv, "hai"); const m3 = await send(q, conv, "ba");
      expect(await unread(q)).toBe(0); // tin của chính mình không tính
      await as(U.hieu);
      expect(await unread(q)).toBe(3);
      const list = (await q("select chat_list() j"))[0]!.j as J[];
      expect(list[0]!.unread).toBe(3);
      await q("select chat_mark_read($1, 2)", [conv]);
      expect(await unread(q)).toBe(1);
      await q("select chat_mark_read($1, 1)", [conv]); // không lùi
      expect(await unread(q)).toBe(1);
      await q("select chat_mark_read($1)", [conv]);
      expect(await unread(q)).toBe(0);
      await q("select chat_mark_unread($1)", [m3.id]);
      expect(await unread(q)).toBe(1);
    });
  });
  it("Phân trang theo con trỏ: trang cũ hơn và đồng bộ tin bị lỡ", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = (await q("select chat_open_direct($1) id", [U.hieu]))[0]!.id as string;
      for (let i = 1; i <= 10; i++) await send(q, conv, `tin ${i}`);
      const p1 = await msgs(q, conv, { limit: 4 });
      expect(p1.messages.map((m: J) => m.seq)).toEqual([7, 8, 9, 10]);
      expect(p1.has_more).toBe(true);
      const p2 = await msgs(q, conv, { before: 7, limit: 4 });
      expect(p2.messages.map((m: J) => m.seq)).toEqual([3, 4, 5, 6]);
      const missed = await msgs(q, conv, { after: 8 });
      expect(missed.messages.map((m: J) => m.seq)).toEqual([9, 10]);
      expect(missed.last_seq).toBe(10);
    });
  });
});

describe("Cô lập & quyền", () => {
  it("Nhóm riêng tư: người ngoài không đọc, không gửi, không tìm thấy; không đọc bảng trực tiếp", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      await send(q, conv, "Bí mật lương quý bốn");
      await as(U.phong);
      await expectError(msgs(q, conv), /Không tìm thấy/);
      await expectError(send(q, conv, "xen vào"), /Không tìm thấy/);
      expect(((await q("select chat_search('lương') j"))[0]!.j as J[]).length).toBe(0);
      await expectError(q("select * from public.chat_messages"), /permission denied/);
      expect((await q("select id from public.chat_conversations where id = $1", [conv])).length).toBe(0); // RLS: không thấy cả sự tồn tại
      await as(U.admin); // quản trị không tự đọc được tin riêng tư
      await expectError(msgs(q, conv), /Không tìm thấy/);
    });
  });
  it("Khác doanh nghiệp: không thấy gì và không thêm được", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      await expectError(q("select chat_open_direct($1)", [U.outsider]), /không hợp lệ/);
    });
  });
  it("Kênh thông báo: chỉ quản trị đăng; thành viên chỉ đọc; kênh công khai tự tham gia", async () => {
    await scenario(async (q, as) => {
      await as(U.hieu);
      await expectError(q("select chat_create('announcement', 'TB')"), /không có quyền/);
      await as(U.admin);
      const ann = (await q("select chat_create('announcement', 'Thông báo chung', null, '{}', 'public') id"))[0]!.id as string;
      await send(q, ann, "Nghỉ lễ 2/9");
      await as(U.hieu);
      const browse = (await q("select chat_browse() j"))[0]!.j as J[];
      expect(browse.some((x) => x.id === ann)).toBe(true);
      await q("select chat_join($1)", [ann]);
      await expectError(send(q, ann, "Tôi cũng muốn đăng"), /không có quyền đăng/);
      expect((await msgs(q, ann)).messages).toHaveLength(1);
    });
  });
  it("Kênh riêng tư không hiện trong danh sách duyệt và không tự tham gia được", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const ch = (await q("select chat_create('channel', 'Kín', null, '{}', 'private') id"))[0]!.id as string;
      await as(U.hieu);
      expect(((await q("select chat_browse() j"))[0]!.j as J[]).some((x) => x.id === ch)).toBe(false);
      await expectError(q("select chat_join($1)", [ch]), /Không tìm thấy/);
    });
  });
});

describe("Nhắc tên & thông báo", () => {
  it("Nhắc đúng phạm vi: người ngoài kênh bị bỏ qua; @tất cả cần quyền điều hành", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu, U.duy]);
      await send(q, conv, "Chào @Phong", { mentions: [U.phong, U.hieu] });
      expect((await su("select user_id from public.chat_mentions where conversation_id = $1", [conv])).map((r) => r.user_id)).toEqual([U.hieu]);
      await as(U.hieu);
      await expectError(send(q, conv, "@all", { all: true }), /không có quyền nhắc/);
      await as(U.leader);
      await send(q, conv, "@all họp", { all: true });
      expect((await su("select count(*)::int n from public.chat_mentions where conversation_id = $1", [conv]))[0]!.n).toBe(3); // hieu×2 tin? không: mỗi tin một dòng
    });
  });
  it("Thông báo không trùng: nhiều tin liên tiếp chỉ một thông báo chưa đọc; tắt tiếng thì không báo", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu, U.duy]);
      await as(U.duy); await q("select chat_set_pref($1, null, true)", [conv]);
      await as(U.leader);
      const cnt0 = async (u: string) => Number((await su("select count(*)::int n from public.notifications where user_id = $1 and kind = 'chat'", [u]))[0]!.n);
      const base = { [U.hieu]: await cnt0(U.hieu), [U.duy]: await cnt0(U.duy), [U.leader]: await cnt0(U.leader) } as Record<string, number>;
      const cnt = async (u: string) => (await cnt0(u)) - base[u]!;
      await send(q, conv, "a"); await send(q, conv, "b"); await send(q, conv, "c");
      expect(await cnt(U.hieu)).toBe(1);
      expect(await cnt(U.duy)).toBe(0);
      expect(await cnt(U.leader)).toBe(0);
      await send(q, conv, "gọi @Hiếu", { mentions: [U.hieu] });
      expect(Number((await su("select count(*)::int n from public.notifications where user_id = $1 and kind = 'chat_mention'", [U.hieu]))[0]!.n)).toBe(1);
    });
  });
});

describe("Chỉnh sửa, xóa, thread, phản ứng, ghim, lưu", () => {
  it("Sửa lưu lịch sử; chỉ người gửi sửa; xóa mềm không còn nội dung; điều hành viên xóa được", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      const m = await send(q, conv, "Bản đầu");
      await q("select chat_edit($1, 'Bản sửa')", [m.id]);
      expect((await su("select count(*)::int n from public.chat_message_revisions where message_id = $1", [m.id]))[0]!.n).toBe(1);
      await as(U.hieu);
      await expectError(q("select chat_edit($1, 'hack')", [m.id]), /của chính mình/);
      await expectError(q("select chat_delete($1)", [m.id]), /không có quyền xóa/);
      await as(U.leader); // chủ nhóm xóa
      const own = await send(q, conv, "Tin của tôi"); await q("select chat_delete($1)", [own.id]);
      const list = (await msgs(q, conv)).messages as J[];
      const gone = list.find((x) => x.id === own.id)!;
      expect(gone.deleted).toBe(true);
      expect(gone.body).toBeNull();
      expect(list.find((x) => x.id === m.id)!.edited).toBe(true);
    });
  });
  it("Thread không lẫn vào dòng chính; đếm trả lời; reaction bật/tắt; ghim; đánh dấu lưu", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      const root = await send(q, conv, "Gốc");
      await as(U.hieu);
      await send(q, conv, "Trả lời 1", { thread: root.id }); await send(q, conv, "Trả lời 2", { thread: root.id });
      const main = (await msgs(q, conv)).messages as J[];
      expect(main).toHaveLength(1);
      expect(main[0]!.thread_count).toBe(2);
      expect(((await msgs(q, conv, { thread: root.id })).messages as J[]).map((x) => x.body)).toEqual(["Gốc", "Trả lời 1", "Trả lời 2"]);
      expect((await q("select chat_react($1, '👍') r", [root.id]))[0]!.r).toBe(true);
      expect((await q("select chat_react($1, '👍') r", [root.id]))[0]!.r).toBe(false);
      await q("select chat_react($1, '👍')", [root.id]);
      expect(((await msgs(q, conv)).messages as J[])[0]!.reactions).toEqual([{ emoji: "👍", count: 1, mine: true }]);
      await expectError(q("select chat_pin($1)", [root.id]), /quản trị/);
      await q("select chat_bookmark($1)", [root.id]);
      expect(((await q("select chat_bookmarks() j"))[0]!.j as J[]).map((x) => x.id)).toEqual([root.id]);
      await as(U.leader);
      await q("select chat_pin($1)", [root.id]);
      expect(((await q("select chat_pins($1) j", [(root as J).conv ?? conv]))[0]!.j as J[]).length).toBe(1);
    });
  });
});

describe("Thu hồi quyền & lịch sử", () => {
  it("Gỡ thành viên: mất quyền đọc ngay, tin đã lưu không còn xem được, thông báo chưa đọc bị xóa", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      const m = await send(q, conv, "Tài liệu nội bộ");
      await as(U.hieu);
      await q("select chat_bookmark($1)", [m.id]);
      expect(Number((await su("select count(*)::int n from public.notifications where user_id = $1 and link like '%' || $2", [U.hieu, conv]))[0]!.n)).toBe(1);
      await as(U.leader);
      await q("select chat_member_remove($1, $2)", [conv, U.hieu]);
      await as(U.hieu);
      await expectError(msgs(q, conv), /Không tìm thấy/);
      expect(((await q("select chat_bookmarks() j"))[0]!.j as J[]).length).toBe(0);
      expect(await unread(q)).toBe(0);
      expect(Number((await su("select count(*)::int n from public.notifications where user_id = $1 and link like '%' || $2", [U.hieu, conv]))[0]!.n)).toBe(0);
    });
  });
  it("Kênh theo phòng ban: thành viên thêm sau không xem lịch sử cũ", async () => {
    await scenario(async (q, as) => {
      await as(U.admin);
      const dept = (await su("select id from public.departments limit 1"))[0]!.id as string;
      const ch = (await q("select chat_ensure_link_channel('department', $1) id", [dept]))[0]!.id as string;
      await send(q, ch, "Trước khi bạn vào");
      const late = (await su("select p.id from public.profiles p where p.org_id = (select org_id from public.chat_conversations where id = $1) and p.is_active and p.id not in (select user_id from public.chat_members where conversation_id = $1) and exists (select 1 from public.user_roles r join public.role_permissions rp on rp.role = r.role and rp.permission = 'chat.use' where r.user_id = p.id) limit 1", [ch]))[0]!.id as string;
      await q("select chat_member_add($1, $2)", [ch, late]);
      await send(q, ch, "Sau khi bạn vào");
      await as(late);
      expect(((await msgs(q, ch)).messages as J[]).map((x) => x.body)).toEqual(["Sau khi bạn vào"]);
      await as(U.admin);
      expect((await q("select chat_ensure_link_channel('department', $1) id", [dept]))[0]!.id).toBe(ch); // không tạo trùng
    });
  });
});

describe("Tìm kiếm & tích hợp công việc", () => {
  it("Tìm không phân biệt dấu, theo từng từ, chỉ trong cuộc trò chuyện được xem", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const a = await group(q, [U.hieu], "A");
      await send(q, a, "Họp kế hoạch quý bốn vào thứ Hai");
      const b = await group(q, [U.duy], "B");
      await send(q, b, "Kế hoạch riêng của nhóm B");
      await as(U.hieu);
      const r = (await q("select chat_search('hop ke hoach') j"))[0]!.j as J[];
      expect(r).toHaveLength(1);
      expect(r[0]!.conversation_id).toBe(a);
      expect(((await q("select chat_search('quý bốn thứ hai') j"))[0]!.j as J[]).length).toBe(1);
      expect(((await q("select chat_search('nhóm B') j"))[0]!.j as J[]).length).toBe(0);
    });
  });
  it("Tạo công việc từ tin nhắn: dùng module Công việc và đăng thẻ tham chiếu (không sao chép)", async () => {
    await scenario(async (q, as) => {
      await as(U.leader);
      const conv = await group(q, [U.hieu]);
      const m = await send(q, conv, "Cần gửi báo giá cho khách A trước thứ Sáu");
      const r = (await q("select chat_task_from_message($1, null, $2::uuid[]) j", [m.id, [U.hieu]]))[0]!.j as J;
      const t = (await su("select title, deleted_at from public.tasks where id = $1", [r.task_id]))[0]!;
      expect(t.title).toContain("báo giá");
      const list = (await msgs(q, conv)).messages as J[];
      const card = list.find((x) => x.entity)!;
      expect(card.entity).toEqual({ type: "task", id: r.task_id });
      expect((await su("select user_id from public.task_assignees where task_id = $1", [r.task_id])).map((x) => x.user_id)).toEqual([U.hieu]);
    });
  });
});
