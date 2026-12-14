import {ADMIN_REQUEST_HEADER,ADMIN_REQUEST_HEADER_VALUE} from "@/lib/requestGuard";
import {editorInput,editorResult,object} from "@/lib/editorWire";

export type Input=Record<string,unknown>;
export class DeskError extends Error {
  constructor(public code:string,public uncertain=false) {super(code);}
}

export async function post<T>(command:string,input:Input={},signal?:AbortSignal):Promise<T> {
  if (!editorInput(command,input)) throw new DeskError("newsroom-invalid");
  try {
    const response=await fetch("/api/editor",{method:"POST",cache:"no-store",
      headers:{"Content-Type":"application/json",[ADMIN_REQUEST_HEADER]:ADMIN_REQUEST_HEADER_VALUE},
      body:JSON.stringify({command,input}),signal});
    const result=await response.json();
    if (response.ok && result?.success===true &&
        (command==="verify" ? object(result.data) && result.data.email===input.email : editorResult(command,result.data))) {
      return result.data as T;
    }
    const error=typeof result?.error==="string" ? result.error : "newsroom-unavailable";
    if (error==="newsroom-signed-out") window.location.reload();
    throw new DeskError(error,(response.status>=500 && error!=="newsroom-provider-unavailable") || response.ok);
  } catch (error) {
    if (error instanceof DeskError) throw error;
    throw new DeskError("newsroom-unavailable",true);
  }
}

export type Task = {command:"save"|"publish"|"withdraw"|"start"|"feature"|"job";input:Input;key?:string;article?:number;version?:string};
export function pendingName(email:string) { return "news-editor-pending-"+email; }
export function remember(email:string,task:Task|null) {
  try {
    if (task) sessionStorage.setItem(pendingName(email),JSON.stringify(task));
    else sessionStorage.removeItem(pendingName(email));
  } catch { throw new DeskError("newsroom-storage"); }
}
export function recall(email:string):Task|null {
  const item=sessionStorage.getItem(pendingName(email));
  if (!item) return null;
  const task=JSON.parse(item);
  if (!["save","publish","withdraw","start","feature","job"].includes(task?.command) || !editorInput(task.command,task.input)) {
    throw new DeskError("newsroom-storage");
  }
  return task as Task;
}
