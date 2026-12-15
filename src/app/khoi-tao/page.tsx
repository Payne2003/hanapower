import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isSystemEmpty } from "./actions";
import { SetupForm } from "./setup-form";

export const metadata: Metadata = { title: "Khởi tạo hệ thống" };
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if (!(await isSystemEmpty())) redirect("/dang-nhap");
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="fx-page w-full max-w-[26.5rem] rounded-[26px] border border-transparent p-6 [background:var(--raised-background)] shadow-[var(--frame-shadow)] sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight">Khởi tạo HANA Studio</h1>
        <p className="mb-4 text-sm text-muted-foreground">Tạo doanh nghiệp và tài khoản quản trị đầu tiên. Trang này chỉ dùng một lần.</p>
        <SetupForm />
      </div>
    </main>
  );
}
