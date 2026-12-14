import { NextRequest, NextResponse } from "next/server";
import { readBoundedText } from "@/lib/boundedStream";
import { editorCall, privateHeaders, refused } from "@/lib/editorServer";
import { editorHost, object, validSettings } from "@/lib/editorWire";
import { isTrustedAdminRequest } from "@/lib/requestGuard";
import { requireAdminWriter } from "@/lib/session";
import { parseUniqueJson } from "@/lib/uniqueJson";

export const dynamic = "force-dynamic";
export async function POST(request:NextRequest) {
  if (!isTrustedAdminRequest(request.headers) || request.headers.get("host")===editorHost) return refused("bad-origin",403);
  const writer=await requireAdminWriter(request.signal);
  if (!writer.ok) return refused(writer.error,writer.status);
  if (writer.role!=="owner") return refused("newsroom-forbidden",403);
  let input:unknown;
  try { input=parseUniqueJson(await readBoundedText(request.body,2048) ?? ""); }
  catch { return refused("newsroom-invalid",422); }
  if (!object(input)) return refused("newsroom-invalid",422);
  const models=input.action==="models" && Object.keys(input).length===1;
  if (!models && !validSettings(input)) return refused("newsroom-invalid",422);
  const result=await editorCall(models?"models":"settings",models?{}:input,{admin_email:writer.session.email},request.signal);
  if (!result.ok) return refused(result.error,result.status);
  return NextResponse.json({success:true,data:result.body},{headers:privateHeaders});
}
