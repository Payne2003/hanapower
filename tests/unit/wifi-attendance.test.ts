import { describe, expect, it } from "vitest";
import {
  buildWindowsBatScript,
  computeWifiAttendancePatch,
  googleMapsUrl,
  guessDeviceKind,
  isBlockedByOvernight,
  isOvernightWindow,
  isRandomizedMac,
  isValidGps,
  isWithinWorkWindow,
  normalizeMac,
  orgTodayIso,
  parseArpDevices,
  resolveRouterDecision,
} from "@/lib/wifi-attendance";

describe("normalizeMac & isRandomizedMac", () => {
  it("chuẩn hóa đa dạng định dạng MAC về AA:BB:CC:DD:EE:FF (kể cả khi bật Unikey Telex)", () => {
    expect(normalizeMac("aa-bb-cc-dd-ee-ff")).toBe("AA:BB:CC:DD:EE:FF");
    expect(normalizeMac("aabb.ccdd.eeff")).toBe("AA:BB:CC:DD:EE:FF");
    expect(normalizeMac("aabbccddeeff")).toBe("AA:BB:CC:DD:EE:FF");
    expect(normalizeMac("a:b:cc:d:ee:f")).toBe("0A:0B:CC:0D:EE:0F");
    expect(normalizeMac("52đ28:ceđ0f")).toBe("52:DD:28:CE:DD:0F");
    expect(normalizeMac("â:bb:cc:đ:ê:ff")).toBe("AA:BB:CC:DD:EE:FF");
    expect(normalizeMac("12:à:è:34:56:78")).toBe("12:AF:EF:34:56:78");
  });

  it("loại bỏ MAC không hợp lệ, broadcast, zero và multicast", () => {
    expect(normalizeMac("")).toBeNull();
    expect(normalizeMac("not-a-mac")).toBeNull();
    expect(normalizeMac("00:00:00:00:00:00")).toBeNull();
    expect(normalizeMac("FF:FF:FF:FF:FF:FF")).toBeNull();
    // Multicast bit (LSB của octet đầu = 1: 01:00:5E:...)
    expect(normalizeMac("01:00:5E:00:00:FB")).toBeNull();
  });

  it("phát hiện đúng địa chỉ MAC ngẫu nhiên (Locally Administered Bit = 1)", () => {
    // 0x02, 0xA6, 0xDA đều có bit 0x02 = 1 → MAC ngẫu nhiên (iOS Private Wi-Fi / Android Random)
    expect(isRandomizedMac("02:11:22:33:44:55")).toBe(true);
    expect(isRandomizedMac("A6:11:22:33:44:55")).toBe(true);
    expect(isRandomizedMac("DA:11:22:33:44:55")).toBe(true);
    // MAC phần cứng thật (OUI Apple/Samsung... có bit 0x02 = 0)
    expect(isRandomizedMac("3C:22:FB:11:22:33")).toBe(false);
    expect(isRandomizedMac("00:1A:2B:3C:4D:5E")).toBe(false);
  });
});

describe("orgTodayIso, isWithinWorkWindow & overnight guard", () => {
  it("tính đúng ngày và khung giờ theo múi giờ Việt Nam (Asia/Ho_Chi_Minh)", () => {
    // 2026-12-17T01:05:00Z = 08:05 sáng giờ Việt Nam
    const morningVN = new Date("2026-12-17T01:05:00Z");
    expect(orgTodayIso(morningVN, "Asia/Ho_Chi_Minh")).toEqual({
      workDate: "2026-12-17",
      year: 2026,
      month: 12,
    });
    expect(isWithinWorkWindow(morningVN, "Asia/Ho_Chi_Minh", "06:30", "22:00")).toBe(true);

    // 2026-12-16T20:00:00Z = 03:00 sáng hôm sau giờ Việt Nam (ngoài khung giờ)
    const midnightVN = new Date("2026-12-16T20:00:00Z");
    expect(orgTodayIso(midnightVN, "Asia/Ho_Chi_Minh").workDate).toBe("2026-12-17");
    expect(isWithinWorkWindow(midnightVN, "Asia/Ho_Chi_Minh", "06:30", "22:00")).toBe(false);
  });

  it("phát hiện đúng khung xuyên đêm 01:00–05:30 và chỉ chặn đúng ngày đó khi bật block_overnight", () => {
    // 00:30 VN (UTC+7 -> 17:30 UTC hôm trước): vẫn chưa vào khung xuyên đêm (cho phép tăng ca khuya về muộn)
    expect(isOvernightWindow(new Date("2026-12-16T17:30:00Z"), "Asia/Ho_Chi_Minh")).toBe(false);
    // 01:00 VN -> bắt đầu khung xuyên đêm
    expect(isOvernightWindow(new Date("2026-12-16T18:00:00Z"), "Asia/Ho_Chi_Minh")).toBe(true);
    // 03:15 VN -> trong khung xuyên đêm
    expect(isOvernightWindow(new Date("2026-12-16T20:15:00Z"), "Asia/Ho_Chi_Minh")).toBe(true);
    // 05:30 VN -> cuối khung xuyên đêm
    expect(isOvernightWindow(new Date("2026-12-16T22:30:00Z"), "Asia/Ho_Chi_Minh")).toBe(true);
    // 06:00 VN -> hết khung xuyên đêm
    expect(isOvernightWindow(new Date("2026-12-16T23:00:00Z"), "Asia/Ho_Chi_Minh")).toBe(false);

    expect(isBlockedByOvernight("2026-12-17", "2026-12-17", true)).toBe(true);
    expect(isBlockedByOvernight("2026-12-16", "2026-12-17", true)).toBe(false);
    expect(isBlockedByOvernight("2026-12-17", "2026-12-17", false)).toBe(false);
    expect(isBlockedByOvernight(null, "2026-12-17", true)).toBe(false);
  });
});

describe("guessDeviceKind", () => {
  it("nhận diện điện thoại và cảnh báo máy tính để cố định ở văn phòng", () => {
    expect(guessDeviceKind("iPhone-cua-Minh")).toBe("phone");
    expect(guessDeviceKind("Galaxy-S24-Ultra")).toBe("phone");
    expect(guessDeviceKind("Redmi-Note-13")).toBe("phone");
    expect(guessDeviceKind("DESKTOP-7K9A2B")).toBe("computer");
    expect(guessDeviceKind("MacBook-Pro-Tuan")).toBe("computer");
    expect(guessDeviceKind(null)).toBe("unknown");
  });
});

describe("computeWifiAttendancePatch", () => {
  it("tạo mới check_in kèm tên văn phòng khi thấy điện thoại lần đầu trong ngày", () => {
    expect(computeWifiAttendancePatch(null, "2026-12-17T01:03:00.000Z", 10, "Văn phòng 1")).toEqual({
      kind: "insert",
      status: "present",
      check_in: "2026-12-17T01:03:00.000Z",
      note: "Tự động qua Wi-Fi · Văn phòng 1",
    });
  });

  it("chưa ghi check_out khi chưa đủ minCheckoutMinutes phút sau giờ vào", () => {
    const existing = {
      id: "row-1",
      status: "present",
      check_in: "2026-12-17T01:00:00.000Z",
      check_out: null,
    };
    expect(computeWifiAttendancePatch(existing, "2026-12-17T01:05:00.000Z", 10)).toEqual({ kind: "skip" });
  });

  it("cập nhật check_out liên tục tới phút cuối cùng còn ở văn phòng và không lùi giờ ra", () => {
    const existing = {
      id: "row-1",
      status: "present",
      check_in: "2026-12-17T01:00:00.000Z",
      check_out: "2026-12-17T05:00:00.000Z",
    };
    expect(computeWifiAttendancePatch(existing, "2026-12-17T10:32:00.000Z", 10)).toEqual({
      kind: "update",
      id: "row-1",
      patch: { check_out: "2026-12-17T10:32:00.000Z" },
    });
    expect(computeWifiAttendancePatch(existing, "2026-12-17T04:50:00.000Z", 10)).toEqual({ kind: "skip" });
  });

  it("chuyển trạng thái absent thành present nhưng KHÔNG ghi đè nghỉ phép/lễ của HR", () => {
    expect(
      computeWifiAttendancePatch(
        { id: "row-2", status: "absent", check_in: null, check_out: null },
        "2026-12-17T01:15:00.000Z",
        10,
      ),
    ).toEqual({
      kind: "update",
      id: "row-2",
      patch: { status: "present", check_in: "2026-12-17T01:15:00.000Z" },
    });

    expect(
      computeWifiAttendancePatch(
        { id: "row-3", status: "leave_paid", check_in: null, check_out: null },
        "2026-12-17T01:15:00.000Z",
        10,
      ),
    ).toEqual({ kind: "skip" });
  });
});

describe("parseArpDevices & buildWindowsBatScript", () => {
  it("đọc được bảng ARP của Windows, macOS và Linux đồng thời bỏ multicast/FAILED", () => {
    const sample = [
      "Interface: 192.168.1.10 --- 0x4",
      "  192.168.1.1           3c-22-fb-00-11-22     dynamic",
      "  224.0.0.22            01-00-5e-00-00-16     static",
      "  192.168.1.255         ff-ff-ff-ff-ff-ff     static",
      "iPhone-Minh.local (192.168.1.45) at 4:1a:2b:3c:4d:5e on en0 ifscope [ethernet]",
      "192.168.1.50 dev wlan0 lladdr 10:20:30:40:50:60 REACHABLE",
      "192.168.1.99 dev wlan0 FAILED",
    ].join("\n");

    expect(parseArpDevices(sample)).toEqual([
      { ip: "192.168.1.1", mac: "3C:22:FB:00:11:22" },
      { ip: "192.168.1.45", mac: "04:1A:2B:3C:4D:5E", hostname: "iPhone-Minh" },
      { ip: "192.168.1.50", mac: "10:20:30:40:50:60" },
    ]);
  });

  it("tạo 1 bộ cài Windows (.bat) bấm 1 lần tự khởi động cùng Windows, chạy ngầm và đọc Gateway MAC + GPS", () => {
    const bat = buildWindowsBatScript("https://hanapower.vercel.app/", "hpw_secret123", 60);
    const parts = bat.split("###PS_START###");
    expect(parts).toHaveLength(2);
    expect(parts[1]!.trimStart().startsWith("$ErrorActionPreference = 'Stop'")).toBe(true);
    expect(bat).toContain("https://hanapower.vercel.app/api/attendance/wifi-sync");
    expect(bat).toContain("hpw_secret123");
    expect(bat).toContain("GeoCoordinateWatcher");
    expect(bat).toContain("gatewayMac = $gwMac");
    expect(bat).toContain("HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run");
    expect(bat).toContain("run-hidden.vbs");
    expect(bat).toContain("go-bo-cham-cong-wifi.bat");
  });
});

describe("isValidGps, googleMapsUrl & resolveRouterDecision", () => {
  it("kiểm tra tọa độ GPS hợp lệ và tạo đúng link Google Maps", () => {
    expect(isValidGps(20.5411, 105.9139)).toBe(true);
    expect(isValidGps(0, 0)).toBe(false);
    expect(isValidGps(95, 105)).toBe(false);
    expect(isValidGps(null, 105)).toBe(false);
    expect(googleMapsUrl(20.5411, 105.9139)).toBe(
      "https://www.google.com/maps/search/?api=1&query=20.541100%2C105.913900",
    );
  });

  it("chặn chấm công khi Router mới/chờ duyệt hoặc bị từ chối; chỉ ghi công khi Router đã duyệt", () => {
    // Router mới chưa có trong DB -> pending, KHÔNG ghi công
    expect(
      resolveRouterDecision({
        gatewayMac: "C0:25:E9:11:22:33",
        routerRow: null,
        fallbackOfficeName: "PC-1",
      }),
    ).toEqual({ allowAttendance: false, routerStatus: "pending", officeName: null });

    // Router mạng nhà bị từ chối -> rejected, KHÔNG ghi công
    expect(
      resolveRouterDecision({
        gatewayMac: "C0:25:E9:99:88:77",
        routerRow: { status: "rejected", office_name: null },
        fallbackOfficeName: "LAPTOP-A",
      }),
    ).toEqual({ allowAttendance: false, routerStatus: "rejected", officeName: null });

    // Router VP2 đã duyệt -> cho ghi công với đúng tên Văn phòng 2
    expect(
      resolveRouterDecision({
        gatewayMac: "B4:FB:E4:44:55:66",
        routerRow: { status: "approved", office_name: "Văn phòng 2" },
        fallbackOfficeName: "LAPTOP-A",
      }),
    ).toEqual({ allowAttendance: true, routerStatus: "approved", officeName: "Văn phòng 2" });

    // Script cũ không gửi gatewayMac -> tương thích ngược
    expect(
      resolveRouterDecision({
        gatewayMac: null,
        routerRow: null,
        fallbackOfficeName: "Văn phòng 1",
      }),
    ).toEqual({ allowAttendance: true, routerStatus: "legacy", officeName: "Văn phòng 1" });
  });
});
