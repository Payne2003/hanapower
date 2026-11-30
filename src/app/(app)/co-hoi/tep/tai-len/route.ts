import type { NextRequest } from "next/server";
import { handleCrmUpload } from "@/lib/crm-file-routes";
import { OPP_FILE_KIND } from "@/lib/opp-ui";
export const runtime = "nodejs";
export async function POST(req: NextRequest) { return handleCrmUpload(req, "opportunity", OPP_FILE_KIND, "/co-hoi"); }
