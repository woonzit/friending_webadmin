import { NextRequest, NextResponse } from "next/server";
import { requireAdminWriter } from "@/lib/session";
import { isTrustedAdminRequest } from "@/lib/requestGuard";
import { readBoundedText } from "@/lib/boundedStream";
import { adminPostForwardError } from "@/lib/adminPostForward";
import { coreCall } from "@/lib/core";
import { waitlistBody, waitlistData, waitlistReply } from "@/lib/waitlist";
import { waitlistCsv } from "@/lib/waitlistExport";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
function fail(error: string, status: number) {
  return NextResponse.json({ success: false, error, status_code: status }, { status, headers });
}
export async function POST(request: NextRequest) {
  if (!isTrustedAdminRequest(request.headers)) return fail("bad-origin", 403);
  const writer = await requireAdminWriter(request.signal);
  if (!writer.ok) return fail(writer.error, writer.status);
  let filters;
  try {
    const raw = await readBoundedText(request.body, 2048);
    if (raw === null) return fail("too-large", 413);
    filters = waitlistBody("waitlist_areas", JSON.parse(raw));
  } catch { return fail("invalid-input", 400); }
  if (!filters) return fail("invalid-input", 400);
  const result = await coreCall("waitlist_areas", { ...filters, page: "1", export: "1", admin_email: writer.session.email },
    undefined, { strictResponse: true, signal: request.signal });
  const problem = adminPostForwardError(result, writer.session.email, request.signal.aborted);
  if (problem) return fail(problem.error, problem.status);
  const reply = waitlistReply("waitlist_areas", result.data, result.status);
  if (!reply) return fail("invalid-core-response", 502);
  if (!reply.success) return fail(reply.error ?? "invalid-core-response", result.status);
  const data = waitlistData("waitlist_areas", reply.data);
  if (!data?.can_write || !data.audit_id || data.page_size !== 5000) return fail("invalid-core-response", 502);
  return new NextResponse(waitlistCsv(data.rows), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="waiting-list.csv"', "X-Content-Type-Options": "nosniff",
    "X-Waitlist-Truncated": data.has_more ? "1" : "0" } });
}
