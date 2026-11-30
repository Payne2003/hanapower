import type { NextRequest } from "next/server";
import { handleCrmUpload } from "@/lib/crm-file-routes";
import { CONTRACT_FILE_KIND } from "@/lib/contract-ui";
export const runtime = "nodejs";
export async function POST(req: NextRequest) { return handleCrmUpload(req, "contract", CONTRACT_FILE_KIND, "/hop-dong"); }
