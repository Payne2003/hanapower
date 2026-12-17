import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { decideSessionRoute, isAuthCookieName } from "@/lib/auth-redirect";
import { AUTH_COOKIE_NAME, cookieSecure, getPublicEnv, getServerSupabaseUrl } from "@/lib/env";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const secure = cookieSecure();
  const { supabaseAnonKey } = getPublicEnv();
  const supabase = createServerClient(getServerSupabaseUrl(), supabaseAnonKey, {
    cookieOptions: { name: AUTH_COOKIE_NAME, sameSite: "lax", secure },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(toSet) {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });

  // getUser() xác minh token với máy chủ Auth (không chỉ đọc cookie).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const hasAuthErrorParam = request.nextUrl.searchParams.has("loi");

  // Chỉ kiểm tra hồ sơ đang hoạt động khi người dùng đã đăng nhập mở trực tiếp /dang-nhap
  // (tránh thêm lượt gọi DB ở các trang khác, đồng thời chặn vòng lặp chuyển hướng nếu tài khoản bị khóa/xóa hồ sơ).
  let hasActiveProfile: boolean | undefined;
  if (user && pathname === "/dang-nhap" && !hasAuthErrorParam) {
    const { data: ctx, error: ctxErr } = await supabase.rpc("get_my_context");
    hasActiveProfile = !ctxErr && Boolean((ctx as { is_active?: boolean } | null)?.is_active);
  }

  const decision = decideSessionRoute({
    pathname,
    search: request.nextUrl.search,
    hasUser: Boolean(user),
    hasAuthErrorParam,
    hasActiveProfile,
  });

  if (decision.action === "clear_and_next") {
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    for (const cookie of request.cookies.getAll()) {
      if (isAuthCookieName(cookie.name, AUTH_COOKIE_NAME)) {
        request.cookies.delete(cookie.name);
        response.cookies.set(cookie.name, "", { path: "/", maxAge: 0, sameSite: "lax", secure });
      }
    }
    return response;
  }

  if (decision.action === "redirect") {
    const redirectResponse = NextResponse.redirect(new URL(decision.to, request.url));
    for (const cookie of response.cookies.getAll()) {
      redirectResponse.cookies.set(cookie);
    }
    return redirectResponse;
  }

  return response;
}
