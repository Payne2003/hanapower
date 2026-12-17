import { describe, expect, it } from "vitest";
import { decideSessionRoute, isAuthCookieName, isPublicPath, sanitizeNextPath } from "@/lib/auth-redirect";

describe("decideSessionRoute", () => {
  it("chuyển khách chưa đăng nhập từ trang nội bộ về /dang-nhap kèm ?next=", () => {
    expect(
      decideSessionRoute({
        pathname: "/nhan-su",
        search: "?tab=ds",
        hasUser: false,
        hasAuthErrorParam: false,
      }),
    ).toEqual({ action: "redirect", to: "/dang-nhap?next=%2Fnhan-su%3Ftab%3Dds" });

    expect(
      decideSessionRoute({
        pathname: "/",
        search: "",
        hasUser: false,
        hasAuthErrorParam: false,
      }),
    ).toEqual({ action: "redirect", to: "/dang-nhap" });
  });

  it("cho phép khách chưa đăng nhập truy cập các đường dẫn công khai", () => {
    expect(
      decideSessionRoute({
        pathname: "/dang-nhap",
        search: "",
        hasUser: false,
        hasAuthErrorParam: false,
      }),
    ).toEqual({ action: "next" });

    expect(
      decideSessionRoute({
        pathname: "/khoi-tao",
        search: "",
        hasUser: false,
        hasAuthErrorParam: false,
      }),
    ).toEqual({ action: "next" });
  });

  it("KHÔNG chuyển hướng về / khi bị requireContext đá về /dang-nhap?loi=... (chặn ERR_TOO_MANY_REDIRECTS)", () => {
    expect(
      decideSessionRoute({
        pathname: "/dang-nhap",
        search: "?loi=khong-hoat-dong",
        hasUser: true,
        hasAuthErrorParam: true,
        hasActiveProfile: true,
      }),
    ).toEqual({ action: "clear_and_next" });

    expect(
      decideSessionRoute({
        pathname: "/dang-nhap",
        search: "?loi=phien",
        hasUser: true,
        hasAuthErrorParam: true,
      }),
    ).toEqual({ action: "clear_and_next" });
  });

  it("xóa phiên cũ và ở lại /dang-nhap nếu tài khoản đã bị khóa hoặc không có hồ sơ", () => {
    expect(
      decideSessionRoute({
        pathname: "/dang-nhap",
        search: "",
        hasUser: true,
        hasAuthErrorParam: false,
        hasActiveProfile: false,
      }),
    ).toEqual({ action: "clear_and_next" });

    expect(
      decideSessionRoute({
        pathname: "/dang-nhap",
        search: "",
        hasUser: true,
        hasAuthErrorParam: false,
      }),
    ).toEqual({ action: "clear_and_next" });
  });

  it("chỉ chuyển từ /dang-nhap về / khi người dùng thực sự có hồ sơ đang hoạt động", () => {
    expect(
      decideSessionRoute({
        pathname: "/dang-nhap",
        search: "",
        hasUser: true,
        hasAuthErrorParam: false,
        hasActiveProfile: true,
      }),
    ).toEqual({ action: "redirect", to: "/" });
  });

  it("cho phép người dùng đã đăng nhập truy cập bình thường các trang nội bộ", () => {
    expect(
      decideSessionRoute({
        pathname: "/",
        search: "",
        hasUser: true,
        hasAuthErrorParam: false,
      }),
    ).toEqual({ action: "next" });
  });
});

describe("sanitizeNextPath", () => {
  it("giữ nguyên đường dẫn nội bộ hợp lệ", () => {
    expect(sanitizeNextPath("/du-an?xem=mine")).toBe("/du-an?xem=mine");
  });

  it("chặn đường dẫn ngoài hoặc trỏ ngược về /dang-nhap, /khoi-tao", () => {
    expect(sanitizeNextPath(undefined)).toBe("/");
    expect(sanitizeNextPath("https://evil.example")).toBe("/");
    expect(sanitizeNextPath("//evil.example")).toBe("/");
    expect(sanitizeNextPath("/dang-nhap")).toBe("/");
    expect(sanitizeNextPath("/dang-nhap?loi=phien")).toBe("/");
    expect(sanitizeNextPath("/khoi-tao")).toBe("/");
  });
});

describe("isPublicPath & isAuthCookieName", () => {
  it("nhận diện đúng đường dẫn công khai", () => {
    expect(isPublicPath("/dang-nhap")).toBe(true);
    expect(isPublicPath("/icons/icon.svg")).toBe(true);
    expect(isPublicPath("/nhan-su")).toBe(false);
  });

  it("khớp cả cookie chính lẫn cookie chia mảnh của Supabase", () => {
    expect(isAuthCookieName("sb-hanapower-auth-token", "sb-hanapower-auth-token")).toBe(true);
    expect(isAuthCookieName("sb-hanapower-auth-token.0", "sb-hanapower-auth-token")).toBe(true);
    expect(isAuthCookieName("sb-hanapower-auth-token.1", "sb-hanapower-auth-token")).toBe(true);
    expect(isAuthCookieName("sb-hanapower-auth-token-other", "sb-hanapower-auth-token")).toBe(false);
    expect(isAuthCookieName("theme", "sb-hanapower-auth-token")).toBe(false);
  });
});
