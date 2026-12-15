import {photoPayload} from "@/lib/editorPhoto";

export const editorHost = "editor.friending.com";
export const editorCookie = "__Host-friending-news";
export const destinations = ["friending", "attendeematch"] as const;
export type Destination = typeof destinations[number];
export const destinationDomains: Record<Destination, string> = {
  friending: "friending.com", attendeematch: "attendeematch.com",
};
export function destinationFields(destination:Destination):{destination?:"attendeematch"} {
  // Preserve the original wire format, including receipts for outstanding Friending jobs.
  return destination === "attendeematch" ? {destination} : {};
}
export function featureLimit(destination:Destination) { return destination === "attendeematch" ? 1 : 4; }
const targeted = new Set(["list","features","feature","read","start","job","save","publish","withdraw","trash","restore"]);
export const providers = ["openai", "google", "freepik"] as const;
export type Provider = typeof providers[number];
export type Settings = {revision:number; model:Provider; editors:string[]};
export type Models = {models:Partial<Record<Provider,string>>};
export type Selection = {home:number[]; news:number[]};
export const linkedinRemovalStates = ["none","cancelled","pending","review","deleted","blocked"] as const;
export type LinkedInRemoval = typeof linkedinRemovalStates[number];
const removalState=(value:unknown):value is LinkedInRemoval=>linkedinRemovalStates.some(state=>state===value);
export type StoryRow = {id:number; title:string; image:string; url:string; status:"draft"|"pending"|"publish"|"trash"; version?:string; linkedin?:LinkedInRemoval; section:"news"|"podcasts"; date:string};
export type Library = Selection & {pages:number; items:StoryRow[]};
export type Part = {key:string; kind:"heading"|"paragraph"|"list"|"quote"|"image"; text:string; url?:string; credit?:string; alt?:string; layout?:"wide"|"left"|"right"};
export type Article = Pick<StoryRow,"id"|"title"|"status"|"image"|"url"> & {
  version:string; dirty:boolean; stale:boolean; intro:string; byline:string; credit:string; alt:string;
  parts:Part[]; canShare:boolean; social:null|{text:string; tags:string[]; image:string; description:string};
};
export type DraftOffer = {kind:"length"|"images"; length:number; min:number; max:number; title:string; token:string};
export type VideoStep = {mode:"checking"|"transcript"|"audio"|"video";part:number;total:number};
export type Job = {id:string; state:"queued"|"working"|"failed"|"ready"|"accepted"; error:string; article:number;
  count:number; goal:number; written:boolean; resolved:boolean; image:string; offer?:DraftOffer; video?:VideoStep};
export type OfferedJob = Job & {offer:DraftOffer};

type Fields = Record<string,unknown>;
export const object = (v:unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v);
const keys = (v:Fields, list:string) => {
  const names = list ? list.split(" ") : [];
  return Object.keys(v).length === names.length && names.every(k => Object.hasOwn(v,k));
};
const str = (v:unknown, max=20000): v is string => typeof v === "string" && v.length<=max;
const number = (v:unknown, min=0, max=Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v>=min && v<=max;
const flag = (v:unknown) => typeof v === "boolean";
const uuid = (v:unknown) => str(v,36) && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const hash = (v:unknown) => str(v,64) && /^[a-f0-9]{64}$/.test(v);
const item = (v:Fields) => number(v.id,1) && hash(v.version);
const email = (v:unknown) => str(v,190) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const pinIds = (v:unknown,destination:Destination) => Array.isArray(v) && v.length<=featureLimit(destination) && v.every(i=>number(i,1)) && new Set(v).size===v.length;
const model = (v:unknown) => providers.some(p=>p===v);
const partKey = (v:unknown) => str(v,512) && /^(?:title|intro|cover|block:\d{1,3}|legacy:(?:body)?(?:\/(?:\d+|elements))+|social(?:\.text|\.tags|\.image)?)$/.test(v);

export function validSettings(v:unknown) {
  if (!object(v)) return false;
  if (v.action==="read") return keys(v,"action");
  if (!number(v.revision)) return false;
  if (v.action==="model") return keys(v,"action revision model") && model(v.model);
  return (v.action==="grant" || v.action==="revoke") && keys(v,"action revision email") && email(v.email);
}

const youtubeHost = /^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)$/;
function videoPath(url:URL) {
  if (url.hostname==="youtu.be") return /^\/[a-zA-Z0-9_-]{11}\/?$/.test(url.pathname);
  if (url.pathname==="/watch") {
    const ids=url.searchParams.getAll("v");
    return ids.length===1 && /^[a-zA-Z0-9_-]{11}$/.test(ids[0]);
  }
  return /^\/(?:shorts|embed|live)\/[a-zA-Z0-9_-]{11}\/?$/.test(url.pathname);
}

function source(v:Fields) {
  if (!str(v.value,360000) || v.value.trim()==="") return false;
  if (v.type==="podcast") return [...v.value.trim()].length>=50 && [...v.value].length<=180000;
  if (!(v.type==="url" || v.type==="youtube") || v.value.length>2048 || !/^https?:\/\//i.test(v.value)
      || /[\x00-\x20\x7f\\]/.test(v.value)) return false;
  try {
    const url = new URL(v.value);
    if (url.username || url.password || url.port) return false;
    return youtubeHost.test(url.hostname) ? videoPath(url) : v.type==="url";
  } catch { return false; }
}

export function youtubeSource(value:string) {
  return source({type:"youtube",value});
}

export function editorInput(cmd:unknown, value:unknown): value is Fields {
  if (typeof cmd!=="string" || !object(value)) return false;
  const {destination="friending",...v} = value;
  if (Object.hasOwn(value,"destination") && (!targeted.has(cmd) || value.destination===undefined)) return false;
  if (destination!=="friending" && destination!=="attendeematch") return false;
  switch (cmd) {
    case "request": return keys(v,"email lang") && email(v.email) && (v.lang==="en" || v.lang==="hu");
    case "verify": return keys(v,"email code") && email(v.email) && str(v.code,6) && /^\d{6}$/.test(v.code);
    case "me": case "logout": return keys(v,"");
    case "list": case "features": return keys(v,"page search status") && number(v.page,1,100000) && str(v.search,200)
      && (v.status==="" || (cmd==="features" ? v.status==="featured" : v.status==="draft" || v.status==="publish" || v.status==="trash"));
    case "read": return keys(v,"id") && number(v.id,1);
    case "job": return ((keys(v,"id") || (v.offers===true && (keys(v,"id offers")
      || (keys(v,"id offers videoProgress") && v.videoProgress===true)))) && uuid(v.id))
      || (keys(v,"offers recover") && v.offers===true && v.recover===true);
  }
  if (!uuid(v.request_id)) return false;
  switch (cmd) {
    case "feature": return keys(v,"request_id id placement previous checked") && number(v.id,1) && pinIds(v.previous,destination)
      && flag(v.checked) && (v.placement==="home" || v.placement==="news");
    case "trash": case "restore": case "withdraw": return keys(v,"request_id id version") && item(v);
    case "publish": return keys(v,"request_id id version share") && flag(v.share) && item(v);
    case "save": return item(v) && partKey(v.key) && ((keys(v,"request_id id version key text") && str(v.text))
      || (keys(v,"request_id id version key job") && uuid(v.job)));
    case "start":
      if (v.action==="accept" || v.action==="retry") return uuid(v.job) &&
        ((v.action==="retry" && keys(v,"request_id action job")) || (keys(v,"request_id action job token") && hash(v.token)));
      if (v.action==="linkedin") return keys(v,"request_id action id version") && item(v);
      if (!str(v.instruction,2500)) return false;
      if (v.action==="image") {
        if (!item(v) || !partKey(v.key) || !flag(v.use_current)) return false;
        const fields="request_id action id version key instruction use_current";
        if (!Object.hasOwn(v,"upload")) return keys(v,fields);
        const upload=v.upload;
        return keys(v,fields+" upload") && v.use_current===false && typeof v.key==="string"
          && /^(?:cover$|block:|legacy:|social\.image$)/.test(v.key)
          && object(upload) && keys(upload,"mode data")
          && ((upload.mode==="direct" && v.instruction==="") || (upload.mode==="reference" && !!v.instruction.trim()))
          && !!photoPayload(upload.data);
      }
      return v.action==="create" && keys(v,"request_id action type value min max photos instruction") && source(v)
        && number(v.min,100,20000) && number(v.max,v.min,20000) && number(v.photos,0,4);
    default: return false;
  }
}

function publicUrl(value:unknown, destination:Destination, image=false) {
  if (value==="") return true;
  if (!str(value,3000)) return false;
  try {
    const url = new URL(value);
    if (url.protocol!=="https:" || url.username || url.password || url.port) return false;
    if (destination==="attendeematch") {
      if (!image) return /^https:\/\/attendeematch\.com\/news\/[a-z0-9-]+$/.test(value) && value===url.href;
      return (url.hostname==="attendeematch.com" && url.pathname.startsWith("/images/"))
        || (url.hostname==="friending.com" && url.pathname.startsWith("/wp-content/uploads/"));
    }
    return image ? ["friending.com","www.friending.com","img.friending.co"].includes(url.hostname)
      : ["friending.com","www.friending.com"].includes(url.hostname);
  } catch { return false; }
}
const status = (v:unknown) => v==="draft" || v==="pending" || v==="publish";
const base = (v:Fields,destination:Destination,trash=false) => number(v.id,1) && str(v.title,1000) && publicUrl(v.image,destination,true)
  && publicUrl(v.url,destination) && (trash ? v.status==="trash" && v.url==="" : status(v.status))
  && (destination!=="attendeematch" || (v.status==="publish" ? v.url!=="" : v.url===""));
function part(v:unknown,destination:Destination) {
  if (!object(v) || !partKey(v.key) || !str(v.text,40000)) return false;
  if (v.kind==="image") return keys(v,"key kind text url alt credit layout") && publicUrl(v.url,destination,true)
    && str(v.alt) && str(v.credit) && (v.layout==="wide" || v.layout==="left" || v.layout==="right");
  return keys(v,"key kind text") && ["paragraph","heading","list","quote"].some(k=>k===v.kind);
}
function social(v:unknown,destination:Destination) {
  return v===null || (object(v) && keys(v,"text image tags description") && str(v.text,4800) && publicUrl(v.image,destination,true)
    && str(v.description,500) && Array.isArray(v.tags) && v.tags.length<=10 && v.tags.every(tag=>str(tag,90)));
}

// These closed failure codes describe the last provider attempt. A usable
// draft may still be available after that attempt failed.
export function generationIssue(code:string) {
  switch (code) {
    case "newsroom-provider-billing": return "billing";
    case "newsroom-provider-quota": return "quota";
    case "newsroom-provider-unavailable": return "unavailable";
    default: return null;
  }
}

function jobResult(v:Fields,destination:Destination) {
  const hasOffer = Object.hasOwn(v,"offer");
  const hasVideo = Object.hasOwn(v,"video");
  if (!keys(v,"id state error article count goal written resolved image"+(hasOffer?" offer":hasVideo?" video":"")) || !uuid(v.id)
    || !["queued","working","ready","accepted","failed"].some(k=>k===v.state) || !str(v.error,90) || !number(v.article)
    || !number(v.count,0,4) || !number(v.goal,0,4) || !flag(v.written) || !flag(v.resolved) || !publicUrl(v.image,destination,true)) return false;
  if (hasVideo) {
    const step=v.video;
    return !v.written && !v.resolved && !v.count && !v.article && !v.image
      && (v.state==="working" || v.state==="queued" || v.state==="failed")
      && object(step) && keys(step,"mode part total") && (step.mode==="checking"
        ? step.total===0 && step.part===0
        : (step.mode==="transcript" || step.mode==="audio" || step.mode==="video")
          && number(step.total,1,72) && number(step.part,1,step.total));
  }
  if (!hasOffer) return true;
  const o = v.offer;
  if (v.state!=="failed" || v.article!==0 || !v.resolved || v.image!=="" || !object(o) || !keys(o,"kind length min max title token")
    || !number(o.min,100,20000) || !number(o.max,o.min,20000) || !number(o.length,1,2_000_198)
    || !str(o.title,1000) || !o.title.trim() || [...o.title].length>500 || !hash(o.token)) return false;
  const providerFailure = generationIssue(v.error)!==null;
  if (o.kind==="length") return (providerFailure || v.error==="newsroom-length-missed") && !v.written && v.count===0 && (o.length<o.min || o.length>o.max);
  return o.kind==="images" && (providerFailure || v.error==="newsroom-image-failed") && v.written===true && v.count<v.goal;
}

/** Only verified, command-specific objects cross the server boundary. */
export function editorResult(cmd:string, value:unknown, expected:unknown="friending", filter?:unknown): value is Fields {
  if (!object(value)) return false;
  const {destination="friending",...v} = value;
  // A native request must never accept an unmarked result from an older bridge.
  if ((destination!=="friending" && destination!=="attendeematch") || destination!==expected || (Object.hasOwn(value,"destination") &&
      (destination!=="attendeematch" || !targeted.has(cmd)))) return false;
  switch (cmd) {
    case "request": return keys(v,"requested") && v.requested===true;
    case "verify": return keys(v,"email session") && hash(v.session) && email(v.email);
    case "me": return keys(v,"email") && email(v.email);
    case "logout": return keys(v,"signed_out") && v.signed_out===true;
    case "settings": return keys(v,"revision model editors") && number(v.revision) && model(v.model) && Array.isArray(v.editors)
      && v.editors.every(email) && new Set(v.editors).size===v.editors.length;
    case "models": return keys(v,"models") && object(v.models) && Object.entries(v.models).every(([k,s])=>model(k) && str(s,100) && /^[\w./-]+$/.test(s));
    case "list": case "features": return keys(v,"items pages home news") && number(v.pages) && pinIds(v.home,destination) && pinIds(v.news,destination)
      && Array.isArray(v.items) && v.items.length<=20 && v.items.every(row=>object(row)
        && (filter==="trash"
          ? cmd==="list" && keys(row,"id title image url date status section version linkedin") && hash(row.version) && removalState(row.linkedin)
          : keys(row,"id title image url date status section")
            || (cmd==="list" && keys(row,"id title image url date status section version") && hash(row.version)))
        && base(row,destination,cmd==="list" && filter==="trash") && (row.section==="news" || (destination==="friending" && cmd==="features" && row.section==="podcasts"))
        && (cmd!=="features" || row.status==="publish") && str(row.date,60) && Number.isFinite(Date.parse(row.date)))
      && new Set(v.items.map(row=>row.id)).size===v.items.length;
    case "read": return keys(v,"id version dirty stale title intro byline status url image alt credit parts social canShare") && base(v,destination) && hash(v.version)
      && flag(v.dirty) && flag(v.stale) && str(v.intro) && str(v.byline) && str(v.alt) && str(v.credit)
      && Array.isArray(v.parts) && v.parts.every(p=>part(p,destination)) && new Set(v.parts.map(p=>p.key)).size===v.parts.length && flag(v.canShare) && social(v.social,destination);
    case "feature": return keys(v,"id home news") && number(v.id,1) && pinIds(v.home,destination) && pinIds(v.news,destination);
    case "save": return keys(v,"id") && number(v.id,1);
    case "publish": return keys(v,"id status queued") && number(v.id,1) && v.status==="publish" && flag(v.queued);
    case "trash": return keys(v,"id status linkedin") && number(v.id,1) && v.status==="trash" && removalState(v.linkedin);
    case "restore": case "withdraw": return keys(v,"id status") && number(v.id,1) && v.status==="draft";
    case "start": return keys(v,"id") && uuid(v.id);
    case "job": return jobResult(v,destination) || (keys(v,"items") && Array.isArray(v.items) && v.items.length<=5
      && v.items.every(row=>object(row) && row.offer && jobResult(row,destination))
      && new Set(v.items.map(row=>row.id)).size===v.items.length);
    default: return false;
  }
}

// A response must belong to this request, including the original job on a retry
// or acceptance. A recovery list can never replace an individual poll response.
export function editorReply(command:string,value:unknown,input:Fields):value is Fields {
  if (!editorResult(command,value,input.destination,input.status)) return false;
  if ("id" in input && command!=="start" && value.id!==input.id) return false;
  if (command==="start" && input.upload) return value.id===input.request_id;
  if (command==="start" && (input.action==="accept" || input.action==="retry")) return value.id===input.job;
  if (command==="job") return (input.recover===true)===("items" in value) && (!("offer" in value) || input.offers===true)
    && (!("video" in value) || input.videoProgress===true);
  if (command==="verify") return value.email===input.email;
  if (command==="publish") return value.queued===input.share;
  return true;
}
