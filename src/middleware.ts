import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  runtime: "nodejs",
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/excel$|api/attendance/wifi-sync$|notification-chime\\.wav$|icons/|gifs/|.*\\.(?:png|svg|ico|webp|gif)$).*)"],
};
