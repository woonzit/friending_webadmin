import { NextRequest, NextResponse } from "next/server";
import { readBoundedText } from "@/lib/boundedStream";
import { editorCall, privateHeaders, refused } from "@/lib/editorServer";
import { editorDesk, object, validSettings } from "@/lib/editorWire";
import { isTrustedAdminRequest } from "@/lib/requestGuard";
import { requireAdminWriter } from "@/lib/session";
import { parseUniqueJson } from "@/lib/uniqueJson";

export const dynamic = "force-dynamic";
export async function POST(request:NextRequest) {
  if (!isTrustedAdminRequest(request.headers) || editorDesk(request.headers.get("host"))) return refused("bad-origin",403);
  const writer=await requireAdminWriter(request.signal);
  if (!writer.ok) return refused(writer.error,writer.status);
  if (writer.role!=="owner") return refused("newsroom-forbidden",403);
  let input:unknown;
  try { input=parseUniqueJson(await readBoundedText(request.body,2048) ?? ""); }
  catch { return refused("newsroom-invalid",422); }
  if (!object(input)) return refused("newsroom-invalid",422);
  const {desk="friending", ...fields}=input;
  if (desk!=="friending" && desk!=="budapest") return refused("newsroom-invalid",422);
  const models=fields.action==="models" && Object.keys(fields).length===1;
  if (!models && !validSettings(fields)) return refused("newsroom-invalid",422);
  const result=await editorCall(models?"models":"settings",models?{}:fields,{admin_email:writer.session.email},request.signal,desk);
  if (!result.ok) return refused(result.error,result.status);
  return NextResponse.json({success:true,data:result.body},{headers:privateHeaders});
}
