import { NextRequest, NextResponse } from "next/server";
import { ADMIN_MEMBERSHIP_UNCONFIRMED } from "@/lib/adminMembership";
import { coreBinaryCall } from "@/lib/core";
import { isMemberPhotoId, isMemberPhotoVariant } from "@/lib/memberPhoto";
import { isTrustedAdminMediaRead } from "@/lib/requestGuard";
import { adminMe } from "@/lib/session";
import { webadminErrorEnvelope } from "@/lib/webadminEnvelope";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = "private, no-store, max-age=0";

function jsonError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status, headers: { "Cache-Control": NO_STORE } });
}

// "Open full size" is a same-origin navigation without a Referer under the console's
// no-referrer policy. Keep this exception local to originals, never verification evidence.
function opensOriginal(headers: Headers, variant: string | null): boolean {
  return variant === "original" && Boolean(headers.get("host"))
    && !headers.has("origin") && !headers.has("referer")
    && headers.get("sec-fetch-site") === "same-origin"
    && headers.get("sec-fetch-mode") === "navigate"
    && headers.get("sec-fetch-dest") === "document";
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const variant = params.get("variant");
  if (!isTrustedAdminMediaRead(request.headers) && !opensOriginal(request.headers, variant)) {
    return jsonError("bad-origin", 403);
  }

  // All three active roles may read the queue and member albums. Core checks again on file access.
  let actor;
  try {
    actor = await adminMe(request.signal);
  } catch {
    return jsonError(ADMIN_MEMBERSHIP_UNCONFIRMED, 503);
  }
  if (!actor) return jsonError("auth-required", 401);
  const imageId = params.get("image_id");
  if (!isMemberPhotoId(imageId) || !isMemberPhotoVariant(variant)
    || params.getAll("image_id").length !== 1 || params.getAll("variant").length !== 1) {
    return jsonError("member-photo-invalid", 422);
  }

  const upstream = await coreBinaryCall(
    "member_photo_file",
    { admin_email: actor.email, image_id: imageId, variant },
    null, undefined, request.signal,
  );
  if (!upstream) return jsonError("core-unavailable", 502);

  const type = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type === "application/json") {
    const refusal = webadminErrorEnvelope(await upstream.json().catch(() => null));
    const status = refusal?.status_code;
    return status && [400, 401, 403, 404, 503].includes(status)
      ? jsonError("member-photo-unavailable", status)
      : jsonError("invalid-core-response", 502);
  }
  if (upstream.status !== 200 || type !== "image/jpeg" || !upstream.body) {
    await upstream.body?.cancel().catch(() => undefined);
    return jsonError("invalid-core-response", 502);
  }

  const headers = new Headers({
    "Content-Type": "image/jpeg",
    "Cache-Control": NO_STORE,
    Pragma: "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "Content-Disposition": "inline",
  });
  const length = upstream.headers.get("content-length");
  if (length && /^[1-9]\d{0,7}$/.test(length)) headers.set("Content-Length", length);
  return new NextResponse(upstream.body, { status: 200, headers });
}
