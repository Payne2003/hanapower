import type { NextRequest } from "next/server";
import { handleCrmUpload } from "@/lib/crm-file-routes";
import { QUOTE_FILE_KIND } from "@/lib/quote-ui";
export const runtime = "nodejs";
export async function POST(req: NextRequest) { return handleCrmUpload(req, "quote", QUOTE_FILE_KIND, "/bao-gia"); }
