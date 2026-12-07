import { NextRequest, NextResponse } from "next/server";
import { readBoundedText } from "@/lib/boundedStream";
import { coreCall } from "@/lib/core";
import { newsroomRequest } from "@/lib/newsroom";
import { isTrustedAdminRequest } from "@/lib/requestGuard";
import { requireAdminWriter } from "@/lib/session";

export const dynamic = "force-dynamic";
const headers = {"Cache-Control": "private, no-store"};

function refusal(error: string, status: number) {
  return NextResponse.json({success: false, error}, {status, headers});
}

export async function POST(request: NextRequest) {
  if (!isTrustedAdminRequest(request.headers)) return refusal("bad-origin", 403);
  const writer = await requireAdminWriter(request.signal);
  if (!writer.ok) return refusal(writer.error, writer.status);
  if (writer.membership.newsroom_publish !== true) return refusal("newsroom-forbidden", 403);
  let command;
  try {
    const raw = await readBoundedText(request.body, 3_900_000);
    if (raw === null) return refusal("too-large", 413);
    command = newsroomRequest(JSON.parse(raw));
  } catch { return refusal("newsroom-invalid", 422); }
  if (!command) return refusal("newsroom-invalid", 422);
  try {
    const result = await coreCall("newsroom_command", {admin_email: writer.session.email, ...command}, 25_000,
      {signal: request.signal, strictResponse: true});
    if (result.status === 200 && result.data?.success === true && result.data.data && typeof result.data.data === "object") {
      return NextResponse.json({success: true, data: result.data.data}, {headers});
    }
    const error = result.data?.error;
    return refusal(typeof error === "string" && /^newsroom-[a-z-]+$/.test(error) ? error : "newsroom-unavailable",
      [403, 404, 409, 422, 429].includes(result.status) ? result.status : 503);
  } catch { return refusal("newsroom-unavailable", 503); }
}

