export const editorHost = "editor.friending.com";
export const editorCookie = "__Host-friending-news";
export const providers = ["openai", "google", "freepik"] as const;
export type Provider = typeof providers[number];
export type Settings = {revision:number; model:Provider; editors:string[]};
export type Models = {models:Partial<Record<Provider,string>>};
export type Selection = {home:number[]; news:number[]};
export type StoryRow = {id:number; title:string; image:string; url:string; status:"draft"|"pending"|"publish"; section:"news"|"podcasts"; date:string};
export type Library = Selection & {pages:number; items:StoryRow[]};
export type Part = {key:string; kind:"heading"|"paragraph"|"list"|"quote"|"image"; text:string; url?:string; credit?:string; alt?:string; layout?:"wide"|"left"|"right"};
export type Article = Pick<StoryRow,"id"|"title"|"status"|"image"|"url"> & {
  version:string; dirty:boolean; stale:boolean; intro:string; byline:string; credit:string; alt:string;
  parts:Part[]; canShare:boolean; social:null|{text:string; tags:string[]; image:string; description:string};
};
export type Job = {id:string; state:"queued"|"working"|"failed"|"ready"|"accepted"; error:string; article:number;
  count:number; goal:number; written:boolean; resolved:boolean; image:string};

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
const pinIds = (v:unknown) => Array.isArray(v) && v.length<=4 && v.every(i=>number(i,1)) && new Set(v).size===v.length;
const model = (v:unknown) => providers.some(p=>p===v);
const partKey = (v:unknown) => str(v,512) && /^(?:title|intro|cover|block:\d{1,3}|legacy:(?:body)?(?:\/(?:\d+|elements))+|social(?:\.text|\.tags|\.image)?)$/.test(v);

export function validSettings(v:unknown) {
  if (!object(v)) return false;
  if (v.action==="read") return keys(v,"action");
  if (!number(v.revision)) return false;
  if (v.action==="model") return keys(v,"action revision model") && model(v.model);
  return (v.action==="grant" || v.action==="revoke") && keys(v,"action revision email") && email(v.email);
}

function source(v:Fields) {
  if (!str(v.value,360000) || v.value.trim()==="") return false;
  if (v.type==="podcast") return [...v.value.trim()].length>=50 && [...v.value].length<=180000;
  if (!(v.type==="url" || v.type==="youtube") || v.value.length>2048) return false;
  try {
    const url = new URL(v.value);
    return ["http:","https:"].includes(url.protocol) && !url.username && !url.password && !url.port &&
      (v.type!=="youtube" || /^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)$/.test(url.hostname));
  } catch { return false; }
}

export function editorInput(cmd:unknown, v:unknown): v is Fields {
  if (!object(v)) return false;
  switch (cmd) {
    case "request": return keys(v,"email lang") && email(v.email) && (v.lang==="en" || v.lang==="hu");
    case "verify": return keys(v,"email code") && email(v.email) && str(v.code,6) && /^\d{6}$/.test(v.code);
    case "me": case "logout": return keys(v,"");
    case "list": case "features": return keys(v,"page search status") && number(v.page,1,100000) && str(v.search,200)
      && (v.status==="" || (cmd==="features" ? v.status==="featured" : v.status==="draft" || v.status==="publish"));
    case "read": return keys(v,"id") && number(v.id,1);
    case "job": return keys(v,"id") && uuid(v.id);
  }
  if (!uuid(v.request_id)) return false;
  switch (cmd) {
    case "feature": return keys(v,"request_id id placement previous checked") && number(v.id,1) && pinIds(v.previous)
      && flag(v.checked) && (v.placement==="home" || v.placement==="news");
    case "withdraw": return keys(v,"request_id id version") && item(v);
    case "publish": return keys(v,"request_id id version share") && flag(v.share) && item(v);
    case "save": return item(v) && partKey(v.key) && ((keys(v,"request_id id version key text") && str(v.text))
      || (keys(v,"request_id id version key job") && uuid(v.job)));
    case "start":
      if (v.action==="retry") return keys(v,"request_id action job") && uuid(v.job);
      if (v.action==="linkedin") return keys(v,"request_id action id version") && item(v);
      if (!str(v.instruction,2500)) return false;
      if (v.action==="image") return keys(v,"request_id action id version key instruction use_current")
        && item(v) && partKey(v.key) && flag(v.use_current);
      return v.action==="create" && keys(v,"request_id action type value min max photos instruction") && source(v)
        && number(v.min,100,20000) && number(v.max,v.min,20000) && number(v.photos,0,4);
    default: return false;
  }
}

function publicUrl(value:unknown, image=false) {
  if (value==="") return true;
  if (!str(value,3000)) return false;
  try {
    const url = new URL(value);
    return url.protocol==="https:" && !url.username && !url.password && !url.port &&
      (image ? ["friending.com","www.friending.com","img.friending.co"].includes(url.hostname)
        : ["friending.com","www.friending.com"].includes(url.hostname));
  } catch { return false; }
}
const status = (v:unknown) => v==="draft" || v==="pending" || v==="publish";
const base = (v:Fields) => number(v.id,1) && str(v.title,1000) && publicUrl(v.image,true) && publicUrl(v.url) && status(v.status);
function part(v:unknown) {
  if (!object(v) || !partKey(v.key) || !str(v.text,40000)) return false;
  if (v.kind==="image") return keys(v,"key kind text url alt credit layout") && publicUrl(v.url,true)
    && str(v.alt) && str(v.credit) && (v.layout==="wide" || v.layout==="left" || v.layout==="right");
  return keys(v,"key kind text") && ["paragraph","heading","list","quote"].some(k=>k===v.kind);
}
function social(v:unknown) {
  return v===null || (object(v) && keys(v,"text image tags description") && str(v.text,4800) && publicUrl(v.image,true)
    && str(v.description,500) && Array.isArray(v.tags) && v.tags.length<=10 && v.tags.every(tag=>str(tag,90)));
}

/** Only verified, command-specific objects cross the server boundary. */
export function editorResult(cmd:string, v:unknown): v is Fields {
  if (!object(v)) return false;
  switch (cmd) {
    case "request": return keys(v,"requested") && v.requested===true;
    case "verify": return keys(v,"email session") && hash(v.session) && email(v.email);
    case "me": return keys(v,"email") && email(v.email);
    case "logout": return keys(v,"signed_out") && v.signed_out===true;
    case "settings": return keys(v,"revision model editors") && number(v.revision) && model(v.model) && Array.isArray(v.editors)
      && v.editors.every(email) && new Set(v.editors).size===v.editors.length;
    case "models": return keys(v,"models") && object(v.models) && Object.entries(v.models).every(([k,s])=>model(k) && str(s,100) && /^[\w./-]+$/.test(s));
    case "list": case "features": return keys(v,"items pages home news") && number(v.pages) && pinIds(v.home) && pinIds(v.news)
      && Array.isArray(v.items) && v.items.length<=20 && v.items.every(row=>object(row) && keys(row,"id title image url date status section")
        && base(row) && (row.section==="news" || (cmd==="features" && row.section==="podcasts"))
        && (cmd!=="features" || row.status==="publish") && str(row.date,60) && Number.isFinite(Date.parse(row.date)))
      && new Set(v.items.map(row=>row.id)).size===v.items.length;
    case "read": return keys(v,"id version dirty stale title intro byline status url image alt credit parts social canShare") && base(v) && hash(v.version)
      && flag(v.dirty) && flag(v.stale) && str(v.intro) && str(v.byline) && str(v.alt) && str(v.credit)
      && Array.isArray(v.parts) && v.parts.every(part) && new Set(v.parts.map(p=>p.key)).size===v.parts.length && flag(v.canShare) && social(v.social);
    case "feature": return keys(v,"id home news") && number(v.id,1) && pinIds(v.home) && pinIds(v.news);
    case "save": return keys(v,"id") && number(v.id,1);
    case "publish": return keys(v,"id status queued") && number(v.id,1) && v.status==="publish" && flag(v.queued);
    case "withdraw": return keys(v,"id status") && number(v.id,1) && v.status==="draft";
    case "start": return keys(v,"id") && uuid(v.id);
    case "job": return keys(v,"id state error article count goal written resolved image") && uuid(v.id)
      && ["queued","working","ready","accepted","failed"].some(k=>k===v.state) && str(v.error,90) && number(v.article)
      && number(v.count,0,4) && number(v.goal,0,4) && flag(v.written) && flag(v.resolved) && publicUrl(v.image,true);
    default: return false;
  }
}
