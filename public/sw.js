/* Service worker của HANA Studio: chỉ dùng để nhận thông báo đẩy (không lưu đệm trang). */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const isApple = /iPhone|iPad|Macintosh/.test(self.navigator.userAgent) && !/Chrome|Chromium|Edg|Firefox/.test(self.navigator.userAgent);

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  const title = data.title || "HANA Studio";
  const link = data.link || "/thong-bao";
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    // Đang mở và đang xem ứng dụng thì trong ứng dụng đã có thông báo + chuông: không hiện trùng.
    // (Safari bắt buộc mỗi lần đẩy phải hiện thông báo nên vẫn hiện.)
    if (!isApple && wins.some((w) => w.focused && w.visibilityState === "visible")) return;
    await self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag || undefined,
      renotify: !!data.tag,
      silent: false, // tiếng do hệ điều hành phát (trang web không tự chọn được âm thanh)
      vibrate: [200, 100, 200],
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      lang: "vi",
      data: { link },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || "/thong-bao";
  const url = new URL(link, self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin && "focus" in w) {
        await w.focus();
        if ("navigate" in w) await w.navigate(url).catch(() => undefined);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
