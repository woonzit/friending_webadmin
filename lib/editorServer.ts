import "server-only";
import { NextResponse } from "next/server";
import { coreCall } from "@/lib/core";
import { editorResult, type EditorDesk } from "@/lib/editorWire";
import { webadminDataSuccessEnvelope, webadminErrorEnvelope } from "@/lib/webadminEnvelope";

type Fields = Record<string,unknown>;
export const privateHeaders = {"Cache-Control":"private, no-store"};

export function refused(error:string, status:number) {
  return NextResponse.json({success:false,error}, {status,headers:privateHeaders});
}

export async function editorCall(command:string, input:Fields, identity:{admin_email:string}|{editor_session:string}, signal?:AbortSignal, desk:EditorDesk="friending") {
  // Older editor builds expect list rows without lifecycle metadata. Only this
  // server opts the current browser contract into versioned Trash controls.
  const fields = command === "list" ? {...input, lifecycle: true} : input;
  const {status,data} = await coreCall("newsroom_command", {command:(desk==="budapest" ? "editor-budapest-" : "editor-")+command, input:fields, ...identity},
    25000, {signal,strictResponse:true,uniqueJson:true});
  const parsed=webadminDataSuccessEnvelope(data);
  if (status===200 && parsed && editorResult(command,parsed.data,input.destination,input.status)) {
    const body = parsed.data;
    if (("id" in input && command!=="start" && body.id!==input.id)
      || (command==="verify" && body.email!==input.email) || (command==="publish" && body.queued!==input.share)) {
      return {ok:false as const,error:"newsroom-unavailable",status:503};
    }
    return {ok:true as const,body};
  }
  const refusal=webadminErrorEnvelope(data);
  if (refusal && /^newsroom-[a-z-]{1,60}$/.test(refusal.error)
    && refusal.status_code===status && [401,403,404,409,413,422,429,503].includes(status)) {
    return {ok:false as const,error:refusal.error,status};
  }
  return {ok:false as const,error:"newsroom-unavailable",status:503};
}
