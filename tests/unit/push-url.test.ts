import { describe, expect, it } from "vitest";
import { isSafePushEndpoint } from "@/lib/push-url";

describe("isSafePushEndpoint", () => {
  it("chấp nhận các endpoint Web Push HTTPS hợp lệ", () => {
    expect(isSafePushEndpoint("https://fcm.googleapis.com/fcm/send/abc123")).toBe(true);
    expect(isSafePushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/xyz")).toBe(true);
    expect(isSafePushEndpoint("https://wns2-sg2p.notify.windows.com/w/?token=123")).toBe(true);
    expect(isSafePushEndpoint("https://web.push.apple.com/QAbc")).toBe(true);
  });

  it("chặn http, IP nội bộ, localhost và tên miền nội bộ", () => {
    expect(isSafePushEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isSafePushEndpoint("https://localhost/push")).toBe(false);
    expect(isSafePushEndpoint("https://127.0.0.1/push")).toBe(false);
    expect(isSafePushEndpoint("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isSafePushEndpoint("https://192.168.1.10/hook")).toBe(false);
    expect(isSafePushEndpoint("https://10.0.0.5:8443/api")).toBe(false);
    expect(isSafePushEndpoint("https://[::1]/push")).toBe(false);
    expect(isSafePushEndpoint("https://hanapower.local/api")).toBe(false);
    expect(isSafePushEndpoint("https://service.internal/push")).toBe(false);
    expect(isSafePushEndpoint("https://user:pass@fcm.googleapis.com/send")).toBe(false);
    expect(isSafePushEndpoint("not-a-url")).toBe(false);
  });
});
