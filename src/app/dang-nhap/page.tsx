import type { Metadata } from "next";
import { LoginForm } from "./login-form";
import { Alert } from "@/components/ui/alert";
import { ThemeToggle } from "@/components/theme-toggle";
import { redirect } from "next/navigation";
import { isSystemEmpty } from "../khoi-tao/actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Đăng nhập" };

const LOGIN_ERROR_MESSAGES: Record<string, string> = {
  "khong-hoat-dong": "Tài khoản đã bị khóa hoặc chưa có hồ sơ nhân sự. Liên hệ quản trị hệ thống.",
  phien: "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.",
};

/** Trang đăng nhập theo .login-screen / .login-card của mẫu: một thẻ nổi giữa nền, có nút sáng/tối. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; loi?: string }> }) {
  const { next, loi } = await searchParams;
  if (await isSystemEmpty()) redirect("/khoi-tao");
  const errorMessage = loi ? LOGIN_ERROR_MESSAGES[loi] : undefined;
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10" aria-labelledby="login-title">
      <div className="fx-page w-full max-w-[26.5rem] rounded-[26px] border border-transparent p-6 [background:var(--raised-background)] shadow-[var(--frame-shadow)] sm:p-8">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon.svg" alt="" width={44} height={44} className="size-11 rounded-xl shadow-[var(--button-shadow)]" />
            <div>
              <h1 id="login-title" className="text-2xl font-semibold tracking-tight">Đăng nhập</h1>
              <p className="text-sm text-muted-foreground">HANA Studio · HANA MEDIA</p>
            </div>
          </div>
          <ThemeToggle />
        </header>
        <p className="mb-5 text-sm text-muted-foreground">Dùng email công việc do quản trị hệ thống cấp.</p>
        {errorMessage ? (
          <Alert tone="warning" className="mb-4">{errorMessage}</Alert>
        ) : null}
        <LoginForm next={next} />
        <p className="mt-6 text-center text-xs text-muted-foreground">Quên mật khẩu? Liên hệ quản trị hệ thống để được đặt lại.</p>
      </div>
    </main>
  );
}
