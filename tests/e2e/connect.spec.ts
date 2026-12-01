// HANA Connect: hai người dùng thật nhắn tin qua giao diện — lưu bền, chưa đọc, đồng bộ, gửi lại khi mất mạng không trùng, cô lập.
import { expect, test } from "@playwright/test";
import { login, sql } from "./fixtures";
import { U } from "../db/helpers";

import type { Page } from "@playwright/test";
async function openDirect(a: Page, who: string) {
  await a.goto("/tro-chuyen");
  await a.getByRole("button", { name: "Cuộc trò chuyện mới" }).click();
  await a.getByLabel("Tìm người").fill(who);
  await a.getByRole("dialog").getByRole("button", { name: new RegExp(who) }).first().click();
  await a.getByRole("button", { name: "Mở cuộc trò chuyện" }).click();
  await expect(a.getByLabel("Soạn tin nhắn")).toBeVisible();
}
const msg = (p: Page, t: string) => p.locator("section p").filter({ hasText: t });
const TAG = `E2E-${Date.now()}`;
test.afterAll(async () => { await sql("delete from public.chat_conversations where created_by = $1", [U.leader]); });

test("Nhắn trực tiếp: gửi, nhận, chưa đọc, trả lời, tải lại vẫn còn", async ({ browser }) => {
  const a = await login(browser, "leader@hanamedia.local");
  await openDirect(a, "Hiếu");
  await a.getByLabel("Soạn tin nhắn").fill(`Chào Hiếu ${TAG}`);
  await a.getByLabel("Soạn tin nhắn").press("Enter");
  await expect(msg(a, `Chào Hiếu ${TAG}`)).toBeVisible();
  await expect(a.getByText("Đang gửi…")).toHaveCount(0);

  const b = await login(browser, "hieu@hanamedia.local");
  await b.goto("/tro-chuyen");
  const item = b.getByRole("navigation", { name: "Danh sách cuộc trò chuyện" }).getByRole("button", { name: /Leader Sản xuất/ });
  await expect(item).toContainText(`Chào Hiếu ${TAG}`);
  await expect(item).toContainText("1"); // chưa đọc thật, theo con trỏ
  await item.click();
  await expect(msg(b, `Chào Hiếu ${TAG}`)).toBeVisible();
  await expect(item.locator("span.bg-primary")).toHaveCount(0); // đã đọc
  await b.getByLabel("Soạn tin nhắn").fill(`Dạ em nhận rồi ${TAG}`);
  await b.getByLabel("Soạn tin nhắn").press("Enter");
  await expect(msg(a, `Dạ em nhận rồi ${TAG}`)).toBeVisible({ timeout: 15000 }); // đồng bộ qua con trỏ seq

  await a.reload();
  await a.getByRole("navigation", { name: "Danh sách cuộc trò chuyện" }).getByRole("button", { name: /Hiếu/ }).click();
  await expect(msg(a, `Dạ em nhận rồi ${TAG}`)).toBeVisible(); // lịch sử lấy từ CSDL
  await a.context().close(); await b.context().close();
});

test("Mất mạng: tin giữ lại, gửi lại không tạo bản trùng", async ({ browser }) => {
  const a = await login(browser, "leader@hanamedia.local");
  await openDirect(a, "Hiếu");
  await a.context().setOffline(true);
  await a.getByLabel("Soạn tin nhắn").fill(`Tin ngoại tuyến ${TAG}`);
  await a.getByLabel("Soạn tin nhắn").press("Enter");
  await expect(a.getByText(/Chưa gửi được/)).toBeVisible();
  expect(Number((await sql("select count(*)::int n from public.chat_messages where body = $1", [`Tin ngoại tuyến ${TAG}`]))[0]!.n)).toBe(0);
  await a.context().setOffline(false);
  await a.getByRole("button", { name: "Gửi lại" }).click();
  await expect(a.getByText(/Chưa gửi được/)).toHaveCount(0);
  await expect(msg(a, `Tin ngoại tuyến ${TAG}`)).toHaveCount(1);
  expect(Number((await sql("select count(*)::int n from public.chat_messages where body = $1", [`Tin ngoại tuyến ${TAG}`]))[0]!.n)).toBe(1);
  await a.context().close();
});

test("Cô lập: người ngoài cuộc không thấy cuộc trò chuyện của người khác; cộng tác viên không có quyền", async ({ browser }) => {
  const p = await login(browser, "phong@hanamedia.local");
  await p.goto("/tro-chuyen");
  await expect(p.getByText(`Chào Hiếu ${TAG}`)).toHaveCount(0);
  await expect(p.getByRole("navigation", { name: "Danh sách cuộc trò chuyện" })).not.toContainText("Leader Sản xuất");
  await p.context().close();
  const c = await login(browser, "ctv@hanamedia.local");
  await c.goto("/tro-chuyen");
  await expect(c.getByText("Bạn chưa được cấp quyền Trò chuyện")).toBeVisible();
  await c.context().close();
});
