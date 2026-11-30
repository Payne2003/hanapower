import type { NextRequest } from "next/server";
import { handleCrmUpload } from "@/lib/crm-file-routes";
import { ORDER_FILE_KIND } from "@/lib/order-ui";
export const runtime = "nodejs";
export async function POST(req: NextRequest) { return handleCrmUpload(req, "order", ORDER_FILE_KIND, "/don-hang"); }
