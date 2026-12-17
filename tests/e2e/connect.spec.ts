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
  await a.getByRole("button", { name: "Chọn biểu tượng" }).click();
  await a.getByRole("button", { name: "Chèn 😀" }).click();
  await a.getByLabel("Soạn tin nhắn").press("Enter");
  await expect(msg(a, `Chào Hiếu ${TAG}😀`)).toBeVisible();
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

test("Tệp, thăm dò, thẻ bản ghi, hiện diện, xuất dữ liệu", async ({ browser }) => {
  const a = await login(browser, "leader@hanamedia.local");
  await openDirect(a, "Hiếu");
  // tệp đính kèm
  await a.locator('input[type="file"]').setInputFiles({ name: `bao-gia-${TAG}.pdf`, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
  await expect(a.getByRole("link", { name: new RegExp(`bao-gia-${TAG}`) })).toBeVisible({ timeout: 15000 });
  // thăm dò
  await a.getByRole("button", { name: "Tạo thăm dò" }).click();
  await a.getByLabel("Câu hỏi").fill(`Họp lúc nào ${TAG}?`);
  await a.getByLabel("Lựa chọn 1").fill("9 giờ"); await a.getByLabel("Lựa chọn 2").fill("14 giờ");
  await a.getByRole("button", { name: "Đăng thăm dò" }).click();
  await expect(a.getByRole("group", { name: new RegExp(`Họp lúc nào ${TAG}`) })).toBeVisible({ timeout: 15000 });
  // thẻ bản ghi: khách hàng
  await a.getByRole("button", { name: "Chia sẻ bản ghi" }).click();
  await a.getByRole("dialog").getByRole("button", { name: "Khách hàng" }).click();
  await a.getByLabel("Ghi chú").fill(`Theo dõi ${TAG}`);
  await a.getByRole("dialog").locator("ul button").first().click();
  await expect(a.locator("section a[href^='/tai-khoan/']").first()).toBeVisible({ timeout: 15000 });

  const b = await login(browser, "hieu@hanamedia.local");
  await openDirect(b, "Leader");
  const file = b.getByRole("link", { name: new RegExp(`bao-gia-${TAG}`) });
  await expect(file).toBeVisible({ timeout: 15000 });
  const res = await b.request.get((await file.getAttribute("href"))!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/pdf");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  // bỏ phiếu ẩn danh
  const poll = b.getByRole("group", { name: new RegExp(`Họp lúc nào ${TAG}`) });
  await poll.getByRole("button", { name: /14 giờ/ }).click();
  await expect(poll.getByRole("button", { name: /14 giờ/ })).toHaveAttribute("aria-pressed", "true");
  await expect(a.getByRole("group", { name: new RegExp(`Họp lúc nào ${TAG}`) })).toContainText("1 người bình chọn", { timeout: 20000 });
  // nội dung viên không có quyền CRM: thẻ khách hàng không lộ thông tin
  await expect(b.getByText("bạn không có quyền xem hoặc bản ghi không còn")).toBeVisible({ timeout: 15000 });
  // hiện diện qua nhịp tim: Leader thấy Hiếu đang hoạt động
  await expect(a.getByText("Đang hoạt động")).toBeVisible({ timeout: 25000 });
  // đã xem theo từng người
  await expect(a.getByText("Đã xem").first()).toBeVisible({ timeout: 25000 });
  // xuất dữ liệu
  const exp = await a.request.get(`/api/chat/export?c=${a.url().split("c=")[1]}`);
  expect(exp.status()).toBe(200);
  expect(JSON.stringify(await exp.json())).toContain(`Theo dõi ${TAG}`);
  await a.context().close(); await b.context().close();
});

test("Realtime báo có tin mới (gợi ý) và trang quản trị chỉ dành cho quản trị", async ({ browser }) => {
  const a = await login(browser, "leader@hanamedia.local");
  await openDirect(a, "Hiếu");
  await expect(a.getByTestId("rt-live")).toBeAttached({ timeout: 20000 });
  expect(await a.evaluate(() => (window as unknown as { __chatRt?: string }).__chatRt)).toBe("SUBSCRIBED");
  await a.goto("/tro-chuyen/quan-tri");
  await expect(a.getByText("Chỉ quản trị Trò chuyện")).toBeVisible();
  await a.context().close();
  const ad = await login(browser, "admin@hanamedia.local");
  await ad.goto("/tro-chuyen/quan-tri");
  await expect(ad.getByRole("heading", { name: "Quản trị Trò chuyện" })).toBeVisible();
  await expect(ad.getByLabel("Số ngày lưu giữ")).toBeVisible();
  await expect(ad.getByRole("region", { name: "Kênh" })).not.toContainText(TAG); // không lộ nội dung tin riêng
  await ad.context().close();
});
