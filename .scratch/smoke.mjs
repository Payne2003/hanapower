import { chromium } from "playwright";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
const errs = [];
p.on("pageerror", (e) => errs.push("pageerror: " + e.message));
p.on("console", (m) => { if (m.type() === "error") errs.push("console: " + m.text().slice(0, 200)); });
await p.goto("http://localhost:3000/");
await p.getByLabel("Email công việc").fill(process.env.EMAIL ?? "admin@hanamedia.local");
await p.getByLabel("Mật khẩu").fill("MatKhau@123");
await p.getByRole("button", { name: "Đăng nhập" }).click();
await p.getByRole("heading", { name: /Xin chào/ }).waitFor();
const urls = ["/co-hoi", "/co-hoi?bd=kanban", "/co-hoi?bd=du-bao", "/co-hoi?bd=lich", "/co-hoi?bd=phan-tich", "/co-hoi?bd=dong-thoi-gian", "/co-hoi/bao-cao", "/co-hoi/cau-hinh"];
for (const u of urls) {
  const r = await p.goto("http://localhost:3000" + u);
  const body = (await p.locator("body").innerText()).slice(0, 4000);
  const bad = /Application error|Internal Server Error|Không tải được|This page couldn/i.test(body);
  console.log(u, r.status(), bad ? "BAD" : "ok", body.includes("Cơ hội") ? "" : "(no heading)");
  if (bad) console.log(body.slice(0, 600));
}
await p.goto("http://localhost:3000/co-hoi");
console.log("rows", await p.getByTestId("opp-row").count(), "total", await p.getByTestId("list-total").innerText().catch(() => "?"));

const tabs = ["tong-quan","khach-hang","san-pham","bao-gia","hop-dong","deal-room","cong-viec","playbook","doi-thu","tai-chinh","phe-duyet","tai-lieu","hoat-dong","nhat-ky","chinh-sua"];
const ids = await p.locator("[data-row-id]").evaluateAll((els) => els.map((e) => e.getAttribute("data-row-id")));
console.log("ids", ids.length);
for (const id of ids.slice(0, 2)) for (const t of tabs) {
  const r = await p.goto(`http://localhost:3000/co-hoi/${id}?tab=${t}`);
  const body = (await p.locator("body").innerText()).slice(0, 6000);
  const bad = /Application error|Internal Server Error|This page couldn/i.test(body) || r.status() >= 400;
  console.log(id.slice(0,8), t, r.status(), bad ? "BAD" : "ok");
  if (bad) console.log(body.slice(0, 400));
}
await p.goto("http://localhost:3000/co-hoi?bd=kanban"); console.log("kanban cards", await p.locator("[data-card-id]").count());
console.log(errs.slice(0, 10).join("\n"));
await b.close();
