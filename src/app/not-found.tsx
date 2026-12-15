import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-4 text-center">
      <div className="max-w-md rounded-[26px] border border-transparent p-8 [background:var(--raised-background)] shadow-[var(--frame-shadow)]">
        <h1 className="text-xl font-semibold">Không tìm thấy trang hoặc bạn không có quyền xem</h1>
        <Link href="/" className="mt-5 inline-flex h-10 items-center rounded-[0.8rem] px-4 text-sm font-medium text-primary-foreground [background:var(--action-face)] shadow-[var(--button-shadow)]">Về Tổng quan</Link>
      </div>
    </main>
  );
}
