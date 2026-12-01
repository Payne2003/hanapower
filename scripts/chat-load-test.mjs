// Kiểm thử tải HANA Connect trên CSDL cục bộ (KHÔNG phải sản xuất). Đo: gửi đồng thời, tính liên tục của seq, idempotency,
// và độ trễ đọc/tìm kiếm khi lịch sử lớn. Dọn dữ liệu sau khi chạy. Dùng: node scripts/chat-load-test.mjs [soTinNen=200000]
import { existsSync, readFileSync } from "node:fs";
import pg from "pg";
for (const f of [".env.local", ".env"]) if (existsSync(f)) for (const l of readFileSync(f, "utf8").split(/\r?\n/)) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); }
const URL = process.env.DATABASE_URL; if (!URL) throw new Error("Thiếu DATABASE_URL");
const BASE = Number(process.argv[2] ?? 200000);
const USERS = ["02", "03", "04", "05", "06", "07", "09", "0a"].map((x) => `00000000-0000-4000-c000-0000000000${x}`);
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
const admin = new pg.Client({ connectionString: URL }); await admin.connect();

async function as(client, user, fn) {
  await client.query("begin");
  try { await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: "authenticated", aud: "authenticated" })]); await client.query("set local role authenticated"); const r = await fn(client); await client.query("commit"); return r; }
  catch (e) { await client.query("rollback"); throw e; }
}
const timed = async (f) => { const t = process.hrtime.bigint(); const r = await f(); return [Number(process.hrtime.bigint() - t) / 1e6, r]; };

const owner = new pg.Client({ connectionString: URL }); await owner.connect();
const conv = await as(owner, USERS[0], async (c) => (await c.query("select chat_create('group', 'TẢI-THỬ', null, $1::uuid[]) id", [USERS.slice(1)])).rows[0].id);
console.log(`Cuộc trò chuyện thử: ${conv}, ${USERS.length} người`);
try {
  // 1) Gửi đồng thời: mỗi người một kết nối, 25 tin (dưới hạn 30 tin/10 giây của hệ thống)
  const PER = 25; const lat = [];
  const t0 = Date.now();
  await Promise.all(USERS.map(async (u, ui) => { const c = new pg.Client({ connectionString: URL }); await c.connect();
    for (let i = 0; i < PER; i++) { const [ms] = await timed(() => as(c, u, (x) => x.query("select chat_send($1, $2, $3)", [conv, `load-${ui}-${i}-xxxxxxxx`, `tin ${ui}-${i}`]))); lat.push(ms); }
    await c.end(); }));
  const el = (Date.now() - t0) / 1000;
  const { rows: [chk] } = await admin.query("select count(*)::int n, min(seq) lo, max(seq) hi, count(distinct seq)::int d from public.chat_messages where conversation_id = $1", [conv]);
  console.log(`[Gửi đồng thời] ${chk.n} tin / ${el.toFixed(1)}s = ${(chk.n / el).toFixed(0)} tin/s; độ trễ p50=${pct(lat, .5).toFixed(0)}ms p95=${pct(lat, .95).toFixed(0)}ms max=${Math.max(...lat).toFixed(0)}ms`);
  console.log(`[Thứ tự] seq ${chk.lo}..${chk.hi}, ${chk.d} giá trị khác nhau ⇒ ${chk.n === USERS.length * PER && Number(chk.lo) === 1 && Number(chk.hi) === chk.n && chk.d === chk.n ? "LIÊN TỤC, không trùng, không mất" : "LỖI"}`);
  // 2) Idempotency dưới tải: gửi lại cùng client_id song song
  await Promise.all(USERS.slice(0, 4).map(async (u) => { const c = new pg.Client({ connectionString: URL }); await c.connect(); await Promise.all([1, 2, 3].map(() => as(c, u, (x) => x.query("select chat_send($1, 'idem-fixed-key-1', 'trùng?')", [conv])).catch(() => {}))); await c.end(); }));
  const { rows: [idem] } = await admin.query("select count(*)::int n from public.chat_messages where conversation_id = $1 and client_id = 'idem-fixed-key-1'", [conv]);
  console.log(`[Idempotent] 4 người × 3 lần gửi lại cùng mã ⇒ ${idem.n} bản ghi (mong đợi 4)`);
  // 3) Lịch sử lớn
  await admin.query(`insert into public.chat_messages (org_id, conversation_id, seq, sender_id, body, body_norm, created_at)
    select c.org_id, c.id, c.last_seq + g, $2::uuid, 'Tin thử số ' || g || case when g % 1000 = 0 then ' họp kế hoạch quý' else '' end, lower('tin thu so ' || g || case when g % 1000 = 0 then ' hop ke hoach quy' else '' end), now() - (g || ' seconds')::interval
    from public.chat_conversations c, generate_series(1, $3) g where c.id = $1`, [conv, USERS[1], BASE]);
  await admin.query("update public.chat_conversations set last_seq = last_seq + $2 where id = $1", [conv, BASE]);
  await admin.query("update public.chat_members set last_read_seq = 0 where conversation_id = $1", [conv]);
  await admin.query("analyze public.chat_messages"); // môi trường thật có autovacuum/analyze tự động
  const r = new pg.Client({ connectionString: URL }); await r.connect();
  const bench = async (name, u, f, n = 15) => { const a = []; for (let i = 0; i < n; i++) a.push((await timed(() => as(r, u, f)))[0]); console.log(`[${name}] p50=${pct(a, .5).toFixed(1)}ms p95=${pct(a, .95).toFixed(1)}ms (n=${n}, lịch sử ${BASE + chk.n} tin)`); };
  await bench("Trang tin mới nhất (40)", USERS[2], (x) => x.query("select chat_messages($1, null, null, 40, null)", [conv]));
  await bench("Trang cũ giữa lịch sử", USERS[2], (x) => x.query("select chat_messages($1, $2, null, 40, null)", [conv, Math.floor(BASE / 2)]));
  await bench("Đồng bộ tin bị lỡ (after)", USERS[2], (x) => x.query("select chat_messages($1, null, $2, 100, null)", [conv, BASE + chk.n - 50]));
  await bench("Danh sách hội thoại + chưa đọc", USERS[2], (x) => x.query("select chat_list()"));
  await bench("Tổng chưa đọc (huy hiệu)", USERS[2], (x) => x.query("select chat_unread_total()"));
  await bench("Tìm kiếm 'hop ke hoach'", USERS[2], (x) => x.query("select chat_search('hop ke hoach')"), 5);
  await r.end();
} finally {
  if (process.env.KEEP) { console.log("KEEP=1: giữ dữ liệu", conv); } else {
  await admin.query("delete from public.chat_conversations where id = $1", [conv]);
  await admin.query("delete from public.notifications where link = '/tro-chuyen?c=' || $1", [conv]);
  }
  await owner.end(); await admin.end(); console.log("Đã dọn dữ liệu thử.");
}
