import { NextRequest, NextResponse } from "next/server";
import { readBoundedText } from "@/lib/boundedStream";
import { editorCall, privateHeaders, refused } from "@/lib/editorServer";
import { editorCookie, editorHost, editorInput, object } from "@/lib/editorWire";
import { checkEditorPhoto } from "@/lib/editorPhotoCheck";
import { isTrustedAdminRequest } from "@/lib/requestGuard";
import { parseUniqueJson } from "@/lib/uniqueJson";
import { authAddressThrottle, clientAddress, requestCodeCallerThrottle, throttleKey, verifyCodeCallerThrottle } from "@/lib/authPolicy";

export const dynamic = "force-dynamic";
const cookie = {httpOnly:true, secure:true, sameSite:"lax" as const, path:"/"};

export async function POST(request:NextRequest) {
  if (request.headers.get("host")!==editorHost || request.headers.get("origin")!=="https://"+editorHost
    || !isTrustedAdminRequest(request.headers)) return refused("bad-origin",403);
  const session=request.cookies.get(editorCookie)?.value ?? "";
  let body:unknown;
  try {
    const raw = await readBoundedText(request.body,session ? 900000 : 4096);
    if (raw===null) return refused("newsroom-too-large",413);
    body=parseUniqueJson(raw);
  } catch { return refused("newsroom-invalid",422); }
  if (!object(body) || Object.keys(body).length!==2 || typeof body.command!=="string"
    || !editorInput(body.command,body.input)) return refused("newsroom-invalid",422);
  const {command,input}=body;
  if (command==="verify" || command==="request") {
    const address=clientAddress(request.headers);
    const throttle=command==="verify"?verifyCodeCallerThrottle:requestCodeCallerThrottle;
    if ((address && !authAddressThrottle.check("editor:"+address).allowed)
      || !throttle.check("editor:"+throttleKey(address,String(input.email))).allowed) {
      return refused("newsroom-throttled",429);
    }
  } else if (!session) return refused("newsroom-signed-out",401);
  if (command==="start" && object(input.upload) && !await checkEditorPhoto(input.upload.data)) {
    return refused("newsroom-image-invalid",422);
  }
  const reply=await editorCall(command,input,{editor_session:session},request.signal);
  if (!reply.ok) {
    const response=refused(reply.error,reply.status);
    if (reply.error==="newsroom-signed-out") response.cookies.set(editorCookie,"",{...cookie,maxAge:0});
    return response;
  }
  const response=NextResponse.json({success:true,data:command==="verify" ? {email:reply.body.email} : reply.body}, {headers:privateHeaders});
  if (command==="verify") response.cookies.set(editorCookie,String(reply.body.session),{...cookie,maxAge:43200});
  if (command==="logout") response.cookies.set(editorCookie,"",{...cookie,maxAge:0});
  return response;
}
