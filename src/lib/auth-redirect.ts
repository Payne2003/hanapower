export const PUBLIC_PATHS = [
  "/dang-nhap",
  "/khoi-tao",
  "/offline",
  "/manifest.webmanifest",
  "/sw.js",
  "/icons",
  "/api/push/send",
  "/api/attendance/wifi-sync",
] as const;

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Chuẩn hóa đường dẫn `next` sau đăng nhập: chỉ cho phép đường dẫn nội bộ hợp lệ
 * và không quay ngược lại `/dang-nhap` hoặc `/khoi-tao`.
 */
export function sanitizeNextPath(next: string | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/";
  if (next === "/dang-nhap" || next.startsWith("/dang-nhap?") || next.startsWith("/dang-nhap/")) return "/";
  if (next === "/khoi-tao" || next.startsWith("/khoi-tao?") || next.startsWith("/khoi-tao/")) return "/";
  return next;
}

/** Kiểm tra tên cookie có thuộc bộ cookie phiên Supabase (kể cả dạng chia mảnh `.0`, `.1`...) hay không. */
export function isAuthCookieName(cookieName: string, baseName: string): boolean {
  return cookieName === baseName || cookieName.startsWith(`${baseName}.`);
}

export type SessionRouteDecision =
  | { action: "next" }
  | { action: "redirect"; to: string }
  | { action: "clear_and_next" };

export type SessionRouteInput = {
  pathname: string;
  search: string;
  hasUser: boolean;
  /** Yêu cầu tới `/dang-nhap` có kèm `?loi=...` do tầng ứng dụng đá về (phiên lỗi / tài khoản khóa). */
  hasAuthErrorParam: boolean;
  /**
   * Kết quả xác minh hồ sơ đang hoạt động (`get_my_context().is_active === true`).
   * Chỉ cần truyền khi `hasUser && pathname === "/dang-nhap" && !hasAuthErrorParam`.
   */
  hasActiveProfile?: boolean;
};

/**
 * Quyết định định tuyến cho middleware phiên đăng nhập.
 * Chặn tuyệt đối vòng lặp chuyển hướng (`ERR_TOO_MANY_REDIRECTS`) giữa `/` và `/dang-nhap`
 * khi trình duyệt còn giữ cookie Supabase nhưng tài khoản đã bị khóa, bị xóa hồ sơ hoặc phiên không khớp.
 */
export function decideSessionRoute(input: SessionRouteInput): SessionRouteDecision {
  const { pathname, search, hasUser, hasAuthErrorParam, hasActiveProfile } = input;
  if (!hasUser) {
    if (isPublicPath(pathname)) return { action: "next" };
    const to = pathname === "/" ? "/dang-nhap" : `/dang-nhap?next=${encodeURIComponent(pathname + search)}`;
    return { action: "redirect", to };
  }

  if (pathname === "/dang-nhap") {
    if (hasAuthErrorParam) return { action: "clear_and_next" };
    if (hasActiveProfile === true) return { action: "redirect", to: "/" };
    return { action: "clear_and_next" };
  }

  return { action: "next" };
}
