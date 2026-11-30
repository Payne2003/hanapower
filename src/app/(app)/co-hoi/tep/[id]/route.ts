import type { NextRequest } from "next/server";
import { serveCrmFile } from "@/lib/crm-file-routes";
export const runtime = "nodejs";
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) { return serveCrmFile(req, (await params).id, "opportunity"); }
