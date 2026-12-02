// Rà soát giao diện từng trang (chỉ chạy khi UI_AUDIT=1): chụp ảnh máy tính/điện thoại và đo lỗi cơ bản (tràn ngang, thiếu h1, ô nhập thiếu nhãn, ảnh thiếu alt, nút/liên kết nhỏ, lỗi console).
import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { login } from "./fixtures";

const OUT = process.env.UI_AUDIT_DIR ?? "/tmp";
const ROUTES = ["/", "/cong-viec", "/video", "/video/nhap", "/bao-cao", "/du-an", "/cong-tac-vien", "/lead", "/tai-khoan", "/tai-khoan/bao-cao", "/lien-he", "/lien-he/bao-cao", "/lien-he/trung-lap", "/co-hoi", "/co-hoi/bao-cao", "/bao-gia", "/hop-dong", "/hop-dong/mau", "/hop-dong/gia-han", "/don-hang", "/don-hang/san-xuat", "/don-hang/ban-giao", "/don-hang/tai-cong-viec", "/bao-cao-ban-hang", "/san-pham", "/san-pham/dieu-hanh", "/danh-muc", "/don-vi", "/bang-gia", "/bang-gia/de-nghi", "/nguon-lead", "/nganh-nghe", "/thu-chi", "/nhan-su", "/nhan-su/giay-to", "/cham-cong", "/luong", "/phong-ban", "/chuc-vu", "/thong-bao", "/tro-chuyen", "/tro-chuyen/quan-tri", "/cai-dat", "/cai-dat/ho-so", "/tim-kiem?q=a"];
test.skip(process.env.UI_AUDIT !== "1", "Chỉ chạy khi UI_AUDIT=1");
test.setTimeout(900000);

test("rà soát giao diện", async ({ browser }) => {
  const rep: Record<string, unknown>[] = [];
  for (const [label, vp] of [["pc", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]] as const) {
    if (process.env.UI_VIEW && process.env.UI_VIEW !== label) continue;
    const page = await login(browser, "admin@hanamedia.local", vp);
    for (const r of (process.env.UI_ROUTES ? process.env.UI_ROUTES.split(",") : ROUTES)) {
      const errs: string[] = [];
      const on = (m: import("@playwright/test").ConsoleMessage) => { if (m.type() === "error") errs.push(m.text().slice(0, 140)); };
      page.on("console", on);
      const t0 = Date.now();
      const res = await page.goto(r, { waitUntil: "load" }).catch(() => null);
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
      const ms = Date.now() - t0;
      const m = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        const over = document.documentElement.scrollWidth - vw;
        const wide = [...document.querySelectorAll("main *")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.right > vw + 2 && !e.closest("[class*=overflow-x-auto],[class*=overflow-auto],table,pre,[data-allow-scroll]"); }).slice(0, 3).map((e) => e.tagName + "." + String(e.className).slice(0, 50));
        const h1 = document.querySelectorAll("h1").length;
        const inputEls = [...document.querySelectorAll("main input:not([type=hidden]):not([type=checkbox]):not([type=radio]), main select, main textarea")].filter((e) => { const i = e as HTMLInputElement; return !i.labels?.length && !i.getAttribute("aria-label") && !i.getAttribute("aria-labelledby") && !i.title; });
        const inputs = inputEls.length; const inputKinds = inputEls.slice(0, 4).map((e) => `${e.tagName}[name=${e.getAttribute("name")}][type=${e.getAttribute("type")}][ph=${e.getAttribute("placeholder")}]`);
        const imgs = [...document.querySelectorAll("img")].filter((e) => !e.hasAttribute("alt")).length;
        const smallEls = [...document.querySelectorAll("main a, main button")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.height < 28 || b.width < 28) && !!(e.textContent?.trim() || e.getAttribute("aria-label")); });
        const small = smallEls.length;
        const smallKinds = Object.entries(smallEls.reduce((a: Record<string, number>, e) => { const k = `${e.tagName}|${e.closest("td") ? "td" : e.closest("[role=tablist]") ? "tab" : "-"}|${String(e.className).slice(0, 70)}|h${Math.round(e.getBoundingClientRect().height)}`; a[k] = (a[k] ?? 0) + 1; return a; }, {})).sort((x, y) => y[1] - x[1]).slice(0, 4);
        const iconBtn = [...document.querySelectorAll("main button")].filter((e) => !(e.textContent?.trim()) && !e.getAttribute("aria-label") && !e.getAttribute("title")).length;
        const empty = (document.querySelector("main")?.textContent ?? "").trim().length < 20;
        return { over, wide, h1, inputs, inputKinds, imgs, small, smallKinds, iconBtn, empty, title: document.title };
      });
      const file = `${OUT}/shots/${label}${r.replace(/[^a-z0-9]+/gi, "_")}.png`;
      await page.screenshot({ path: file, fullPage: false });
      rep.push({ view: label, route: r, status: res?.status() ?? 0, ms, errs: errs.slice(0, 2), ...m });
      page.off("console", on);
    }
    await page.context().close();
  }
  writeFileSync(`${OUT}/audit.json`, JSON.stringify(rep, null, 1));
  expect(rep.length).toBeGreaterThan(0);
});
