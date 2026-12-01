#!/usr/bin/env node
// Xóa mềm TOÀN BỘ công việc của một doanh nghiệp (bảng tasks: deleted_at = now()). Không xóa video, dự án, hợp đồng hay dữ liệu khác.
//   node scripts/xoa-cong-viec.mjs [--org "Tên doanh nghiệp"]
// Lưu ý: công việc tự sinh từ video sẽ được hệ thống tạo lại khi video đổi bước / hạng mục.
import { existsSync, readFileSync } from "node:fs";
import pg from "pg";
import { pgConfig } from "./db-config.mjs";

for (const f of [".env.local", ".env"]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const argv = process.argv.slice(2);
const orgName = argv.includes("--org") ? argv[argv.indexOf("--org") + 1] : undefined;
if (!process.env.DATABASE_URL) { console.error("Thiếu DATABASE_URL."); process.exit(1); }
const client = new pg.Client(pgConfig(process.env.DATABASE_URL));
await client.connect();
try {
  const { rows } = orgName ? await client.query("select id, name from public.organizations where name = $1", [orgName]) : await client.query("select id, name from public.organizations order by created_at limit 1");
  if (!rows[0]) throw new Error("Không tìm thấy doanh nghiệp.");
  await client.query("begin");
  const r = await client.query("update public.tasks set deleted_at = now() where org_id = $1 and deleted_at is null", [rows[0].id]);
  await client.query("commit");
  console.log(`Đã xóa ${r.rowCount} công việc của "${rows[0].name}".`);
} catch (e) {
  await client.query("rollback").catch(() => {});
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
