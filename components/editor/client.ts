import {ADMIN_REQUEST_HEADER,ADMIN_REQUEST_HEADER_VALUE} from "@/lib/requestGuard";
import {destinationFields,editorInput,editorReply,generationIssue,object,type Destination} from "@/lib/editorWire";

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
        (command==="verify" ? object(result.data) && result.data.email===input.email : editorReply(command,result.data,input))) {
      return result.data as T;
    }
    const error=typeof result?.error==="string" ? result.error : "newsroom-unavailable";
    if (error==="newsroom-signed-out") window.location.reload();
    throw new DeskError(error,(response.status>=500 && !generationIssue(error)) || response.ok);
  } catch (error) {
    if (error instanceof DeskError) throw error;
    throw new DeskError("newsroom-unavailable",true);
  }
}

export type Task = {command:"save"|"publish"|"withdraw"|"trash"|"restore"|"start"|"feature"|"job";input:Input;key?:string;article?:number;version?:string};
// A pending task is authoritative even if the preference is stale or absent.
export function taskDestination(task:Task):Destination {
  return task.input.destination==="attendeematch" ? "attendeematch" : "friending";
}
function destinationName(email:string) { return "news-editor-destination-"+email; }
export function rememberDestination(email:string,site:Destination|null) {
  if (site===null) sessionStorage.removeItem(destinationName(email));
  else sessionStorage.setItem(destinationName(email),site);
}
export function recallDestination(email:string,pending:Task|null):Destination {
  if (pending) return taskDestination(pending);
  return sessionStorage.getItem(destinationName(email))==="attendeematch" ? "attendeematch" : "friending";
}
export function pendingName(email:string) { return "news-editor-pending-"+email; }
export function remember(email:string,task:Task|null) {
  try {
    if (task && Object.hasOwn(task.input,"upload")) {
      // The upload job uses the original request UUID. If the response is lost,
      // only poll that job. Never persist or replay the photo or its instructions.
      const {input}=task;
      if (task.command!=="start" || input.action!=="image" || !editorInput("start",input)) throw new DeskError("newsroom-invalid");
      task={command:"job",input:{...destinationFields(taskDestination(task)),id:input.request_id},
        article:input.id as number,version:input.version as string,key:input.key as string};
    }
    if (task) sessionStorage.setItem(pendingName(email),JSON.stringify(task));
    else sessionStorage.removeItem(pendingName(email));
  } catch { throw new DeskError("newsroom-storage"); }
}
export function recall(email:string):Task|null {
  const item=sessionStorage.getItem(pendingName(email));
  if (!item) return null;
  const task=JSON.parse(item);
  if (!["save","publish","withdraw","trash","restore","start","feature","job"].includes(task?.command) || !editorInput(task.command,task.input) || Object.hasOwn(task.input,"upload")) {
    throw new DeskError("newsroom-storage");
  }
  return task as Task;
}

export type SourceDraft = {
  type:"url"|"youtube"|"podcast";sources:{url:string;youtube:string;podcast:string};
  min:string;max:string;photos:number;instruction:string;
};
// Keep unfinished text in this signed-in user's tab only, separately from
// the immutable request used to reconcile an in-flight generation.
function sourceName(email:string) { return "news-editor-source-"+email; }
export function rememberSource(email:string,draft:SourceDraft|null) {
  try {
    if (draft) sessionStorage.setItem(sourceName(email),JSON.stringify(draft));
    else sessionStorage.removeItem(sourceName(email));
  } catch {throw new DeskError("newsroom-storage");}
}
export function recallSource(email:string):SourceDraft|null {
  const item=sessionStorage.getItem(sourceName(email));
  if (!item) return null;
  try {
    const draft:unknown=JSON.parse(item);
    if (!object(draft) || !object(draft.sources)) return null;
    const {type,min,max,photos,instruction,sources:{url,youtube,podcast}}=draft;
    if ((type==="url" || type==="youtube" || type==="podcast")
      && typeof url==="string" && url.length<=2048 && typeof youtube==="string" && youtube.length<=2048
      && typeof podcast==="string" && podcast.length<=180000 && typeof instruction==="string" && instruction.length<=2500
      && typeof min==="string" && typeof max==="string" && typeof photos==="number" && Number.isInteger(photos) && photos>=0 && photos<=4) {
      return {type,sources:{url,youtube,podcast},min,max,photos,instruction};
    }
  } catch {}
  return null;
}
