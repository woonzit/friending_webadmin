"use client";

import {useEffect,useRef,useState} from "react";
import {useLocale,useTranslations} from "next-intl";
import {destinationDomains,destinationFields,generationIssue,type Destination,type LinkedInRemoval,type Article,type Job,type OfferedJob,type Selection} from "@/lib/editorWire";
import {DeskError,post,recall,recallDestination,recallSource,remember,rememberDestination,rememberSource,taskDestination,type SourceDraft,type Input,type Task} from "./client";
import {DestinationPicker} from "./Destination";
import {EditorHelp, Help} from "./Help";
import {Icon} from "./Controls";
import {DraftChoice,DraftOffers} from "./DraftOffers";
import Library from "./Library";
import SourceForm from "./SourceForm";
import Preview from "./Preview";

function Login({unavailable}:{unavailable:boolean}) {
  const t=useTranslations("editor"),locale=useLocale();
  const [email,setEmail]=useState(""),[code,setCode]=useState("");
  const [sent,setSent]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(""),[seconds,setSeconds]=useState(0);
  useEffect(()=>{
    if (seconds>0) {
      const timer=setTimeout(()=>setSeconds(s=>s-1),1000);
      return ()=>clearTimeout(timer);
    }
  },[seconds]);
  async function submit(verify:boolean) {
    if (busy) return;
    setError("");setBusy(true);
    const address=email.toLowerCase().trim();
    try {
      if (verify) {
        await post("verify",{email:address,code});
        window.location.reload();
        return;
      }
      await post("request",{email:address,lang:locale});
      setEmail(address);setSent(true);setSeconds(60);setCode("");
    } catch (e) {
      const code=e instanceof DeskError ? e.code : "";
      setError(code==="newsroom-invalid-code"?t("badCode"):code==="newsroom-throttled"?t("throttled"):t("loadError"));
    }
    setBusy(false);
  }
  if (unavailable) return <div className="ed-login"><p role="alert">{t("loadError")}</p>
    <button className="ed-action" onClick={()=>window.location.reload()}>{t("retry")}</button></div>;
  return <form className="ed-login" onSubmit={e=>{e.preventDefault();void submit(sent);}}>
    <div className="ed-pair"><img src="/logo.svg" alt="" width="58" height="58"/><Help topic="login"/></div>
    <h1>{sent?t("checkMail"):t("signIn")}</h1>
    <p>{sent?t("codeHint",{email}):t("signHint")}</p>
    {sent?<label>{t("code")}<input autoFocus required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
      className="ed-code" value={code} onChange={event=>setCode(event.target.value.replace(/\D/g,""))}/></label>
    :<label>{t("email")}<input autoFocus type="email" placeholder={t("emailPlaceholder")} autoComplete="email" required maxLength={190}
      value={email} onChange={event=>setEmail(event.target.value)}/></label>}
    {error && <div role="alert" className="ed-error">{error}</div>}
    <button className="ed-action ed-wide" disabled={busy || (sent && code.length!==6)}>{busy?t("loading"):sent?t("enter"):t("send")}<Icon name="arrow"/></button>
    {sent && <div className="ed-between">
      <button type="button" className="ed-quiet" disabled={busy} onClick={()=>{setSent(false);setError("");}}>{t("changeEmail")}</button>
      <button type="button" className="ed-quiet" disabled={busy||seconds>0} onClick={()=>void submit(false)}>{t("resend")}{seconds>0?" ("+seconds+")":""}</button>
    </div>}
  </form>;
}

type Screen="list"|"features"|"source"|"article"|"social";
type Result=Selection & {id:number;queued?:boolean};
const top=()=>window.scrollTo({top:0});
export default function NewsEditor({email,unavailable}:{email:string;unavailable:boolean}) {
  const t=useTranslations("editor"),locale=useLocale();
  const [destination,setDestination]=useState<Destination>("friending");
  const [restored,setRestored]=useState(false);
  const domain=destinationDomains[destination];
  const [screen,setScreen]=useState<Screen>("list");
  const [sourceDraft,setSourceDraft]=useState<SourceDraft|null>(null);
  const [listRevision,refreshList]=useState(0);
  const [draftsOpened,showDrafts]=useState(0);
  const [removed,setRemoved]=useState<LinkedInRemoval>();
  const [article,setArticle]=useState<Article>();
  const [editing,edit]=useState("");
  const [choice,choose]=useState<boolean|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(""),[notice,setNotice]=useState("");
  const [pending,setPending]=useState<Task|null>(null);
  const [failed,setFailed]=useState<Task|null>(null);
  const [offer,setOffer]=useState<OfferedJob>();
  const [job,setJob]=useState<Job>();
  const [result,setResult]=useState<{article:Article;shared:boolean}>();
  const active=useRef(false);
  const recovery=useRef(false);
  const mounted=useRef(true);
  const blocked=busy||!!pending||!!editing||!!offer;
  function changeDestination(site:Destination) {
    if (blocked || active.current || site===destination) return;
    try {if (failed) remember(email,null);rememberDestination(email,site);}
    catch {setError(t("storage"));return;}
    setDestination(site);setRemoved(undefined);showDrafts(0);setResult(undefined);setError("");setNotice("");setFailed(null);
  }
  function describe(code:string) {
    const issue=generationIssue(code);
    if (issue) return t("generation."+issue);
    switch (code) {
      case "newsroom-changed":case "newsroom-not-found":case "newsroom-published-required":return t("conflict");
      case "newsroom-youtube-invalid":return t("badVideo");
      case "newsroom-youtube-incomplete":return t("videoIncomplete");
      case "newsroom-youtube-access":return t("videoAccess");
      case "newsroom-youtube-blocked":return t("videoBlocked");
      case "newsroom-youtube-length":return t("videoLength");
      case "newsroom-youtube-speech":return t("videoSpeech");
      case "newsroom-transcript-unavailable":return t("videoIssue");
      case "newsroom-source-unreadable":case "newsroom-transcript-required":return t("badSource");
      case "newsroom-length-missed":case "newsroom-length-invalid":return t("rangeError");
      case "newsroom-tags-invalid":return t("tagHint");
      case "newsroom-share-unavailable":return t("shareLocked");
      case "newsroom-image-invalid":return t("photoUpload.invalid");
      case "newsroom-instruction-required":return t("photoUpload.required");
      case "newsroom-save-failed":return t("photoUpload.failed");
      case "newsroom-image-failed":case "newsroom-provider-failed":case "newsroom-copy-format":return t("generateIssue");
      case "newsroom-feature-limit":return destination==="attendeematch"?t("attendeeSlotsHint"):t("slotsHint");
      case "newsroom-invalid":return t("invalid");
      case "newsroom-storage":return t("storage");
      default:return t("loadError");
    }
  }
  function navigate(next:Screen) {
    if (screen==="source" && next==="list") {
      try {if (failed) remember(email,null);rememberSource(email,null);} catch {setError(t("storage"));return;}
      setSourceDraft(null);
    }
    setScreen(next);edit("");setRemoved(undefined);showDrafts(0);setError("");setNotice("");setFailed(null);setResult(undefined);
    if (next==="list"||next==="features"||next==="source") {setArticle(undefined);choose(null);}
    top();
  }
  async function read(id:number,site:Destination) {
    const doc=await post<Article>("read",{id,...destinationFields(site)});
    setArticle(doc);
    return doc;
  }
  async function run<T>(work:()=>Promise<T>):Promise<T|null> {
    if (active.current) return null;
    active.current=true;setBusy(true);setError("");setNotice("");setFailed(null);setOffer(undefined);
    try {return await work();}
    catch (e) {
      if (!mounted.current) return null;
      const err=e instanceof DeskError?e:new DeskError("newsroom-unavailable",true);
      let stored:Task|null=null;
      try {stored=recall(email);} catch {}
      if (stored && err.uncertain) setPending(stored);
      else if (stored) {remember(email,null);setPending(null);}
      if (stored?.command==="trash" || stored?.command==="restore") refreshList(n=>n+1);
      setError(describe(err.code));
      return null;
    } finally {active.current=false;setBusy(false);setJob(undefined);}
  }
  async function execute(task:Task):Promise<Result|null> {
    remember(email,task);
    setPending(null);
    const {command,input}=task;
    // Keep every continuation tied to its originating request, including the first
    // poll on a reloaded tab before React has rendered the restored selection.
    const site=taskDestination(task);
    const target=destinationFields(site);
    if (command==="start") {
      const response=await post<{id:string}>(command,input);
      return execute({...task,command:"job",input:{...target,id:response.id}});
    }
    if (command==="job") {
      while (mounted.current) {
        const progress=await post<Job>("job",{...input,offers:true,videoProgress:true});
        setJob(progress);
        if (progress.state==="failed") {
          top();
          if (progress.offer && !task.article) {
            // Keep the read-only poll in tab storage so a reload can restore this
            // decision. Only an explicit button starts or accepts another step.
            setOffer({...progress,offer:progress.offer});
          } else {
            // A reload can poll the same unfinished video without resubmitting it.
            if (!progress.video) remember(email,null);
            setFailed(task);
            setError(progress.video && progress.error==="newsroom-provider-failed"
              ?t("videoInterrupted"):describe(progress.error));
          }
          return null;
        }
        if (progress.state==="accepted") {
          await read(progress.article,site);
          if (!task.article) {rememberSource(email,null);setSourceDraft(null);}
          remember(email,null);navigate("article");return null;
        }
        if (progress.state==="ready") {
          return execute({command:"save",input:{...target,id:task.article,version:task.version,key:task.key,job:progress.id,request_id:crypto.randomUUID()}});
        }
        await new Promise(resolve=>setTimeout(resolve,2400));
      }
      return null;
    }
    if (command==="trash" || command==="restore") {
      const outcome=await post<{linkedin?:LinkedInRemoval}>(command,input);
      remember(email,null);setResult(undefined);setRemoved(outcome.linkedin);
      if (command==="restore") {
        setNotice(t("restored",{domain:destinationDomains[site]}));
        showDrafts(n=>n+1);
      } else refreshList(n=>n+1);
      return null;
    }
    const response=await post<Result>(command,input);
    if (command==="feature") {
      remember(email,null);
      return response;
    }
    const current=await read(response.id,site);
    remember(email,null);
    if (command==="publish") {
      navigate("list");setResult({article:current,shared:response.queued===true});
    } else if (command==="withdraw") {
      navigate("article");setNotice(t("withdrawn",{domain:destinationDomains[site]}));
    } else {
      const social=String(input.key).startsWith("social");
      if (social) choose(true);
      setScreen(social?"social":"article");edit("");setNotice(social?t("saved"):t("draftSaved"));
    }
    return response;
  }
  function write(command:Task["command"],input:Input,previous?:Task) {
    const key=input.action==="linkedin"?"social":input.key as string|undefined;
    const site=previous?taskDestination(previous):destination;
    return run(()=>execute({command,input:{...input,...destinationFields(site),request_id:crypto.randomUUID()},key:previous?.key??key,
      article:previous?.article??article?.id,version:previous?.version??article?.version}));
  }
  function changedInput() {
    if (failed) {
      try {remember(email,null);} catch {setError(t("storage"));return;}
      setFailed(null);setError("");
    }
  }
  function decide(candidate:OfferedJob,action:"accept"|"retry") {
    void write("start",{action,job:candidate.id,token:candidate.offer.token});
  }
  function dismissOffer() {
    try {remember(email,null);}
    catch {setError(t("storage"));return;}
    setOffer(undefined);setError("");
  }
  useEffect(()=>{
    mounted.current=true;
    if (!recovery.current && email) {
      recovery.current=true;
      try {
        const saved=recall(email);
        const site=recallDestination(email,saved);
        setDestination(site);
        if (saved) rememberDestination(email,site);
        const draft=recallSource(email);
        if (draft && (!saved || saved.input.action==="create" || (saved.command==="job" && !saved.article))) {
          setSourceDraft(draft);setScreen("source");
        }
        if (saved?.command==="job") void run(()=>execute(saved));
        else if (saved) setPending(saved);
      } catch {setError(t("storage"));}
      finally {setRestored(true);}
    }
    return ()=>{mounted.current=false;};
  },[]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    if (!notice) return;
    const timer=setTimeout(()=>setNotice(""),3200);
    return ()=>clearTimeout(timer);
  },[notice]);
  const identity=article?{id:article.id,version:article.version}:{};
  const source=screen==="source",features=screen==="features",library=screen==="list"||features;
  async function logout() {
    await run(async()=>{await post("logout");remember(email,null);rememberDestination(email,null);rememberSource(email,null);window.location.reload();});
  }
  const progress=job?.video ? job.video.mode==="checking"?t("videoChecking"):
    t(job.video.mode==="transcript"?"videoReading":"videoListening",{part:job.video.part,total:job.video.total}):
    job?.goal && job.written?t("illustrating",{done:job.count,total:job.goal}):
    job?.resolved?t("writing"):job?.goal?t("reading"):t("working");
  return <div className="ed"><EditorHelp destination={destination}>
    <header className="ed-top"><div>
      <div className="ed-brand"><img src="/logo.svg" alt="" width="35" height="35"/><strong>Friending</strong><span>Newsroom</span></div>
      <div className="ed-account">
        <small>{email}</small>
        <Help topic="index" label/>
        <button type="button" className="ed-quiet" disabled={blocked} onClick={()=>{
          document.cookie="NEXT_LOCALE="+(locale==="hu"?"en":"hu")+"; Path=/; Max-Age=31536000; SameSite=Lax; Secure";
          window.location.reload();
        }}>{locale==="hu"?"EN":"HU"}</button>
        {email && <button className="ed-quiet" aria-label={t("logout")} title={t("logout")} disabled={busy||!!editing} onClick={()=>void logout()}><Icon name="logout"/></button>}
      </div>
    </div></header>
    {!email?<Login unavailable={unavailable}/>:!restored?<main role="status">{t("loading")}</main>:<main>
      {library && <DestinationPicker value={destination} change={changeDestination} disabled={blocked}/>}
      {library?<div className="ed-title">
        <nav>
          <button type="button" aria-pressed={!features} disabled={blocked} onClick={()=>navigate("list")}><Icon name="article"/>{t("articles")}</button>
          <button type="button" aria-pressed={features} disabled={blocked} onClick={()=>navigate("features")}><Icon name="star"/>{t("featured")}</button>
        </nav>
        <div className="ed-pair ed-new"><button className="ed-action" disabled={blocked} onClick={()=>navigate("source")}><Icon name="plus"/>{t("new")}</button><Help topic="start"/></div>
      </div>:<div className="ed-steps">
        <button className="ed-quiet" disabled={blocked} onClick={()=>navigate(screen==="social"?"article":"list")}><Icon name="back"/>{screen==="social"?t("article"):t("articles")}</button>
        <ol>{[t("source"),t("article"),t("share")].map((label,i)=><li key={i} aria-current={i===(source?0:screen==="article"?1:2)?"step":undefined}>{label}</li>)}</ol>
      </div>}
      {result && <div className="ed-success" role="status"><Icon name="check"/><span>{result.shared?t("queued",{domain}):t("live",{domain})}</span>
        {result.article.url && <a href={result.article.url} target="_blank" rel="noreferrer">{t("view")} ↗</a>}<Help topic="featured"/></div>}
      {removed && <div className="ed-removal" role="status" data-state={removed}>
        <div><strong>{t("trashed",{domain})}</strong><p>{t("removal."+removed)}</p></div>
        <Help topic="trash"/>
        <button type="button" className="ed-quiet" onClick={()=>setRemoved(undefined)} aria-label={t("close")}>×</button>
      </div>}
      {notice && <div className="ed-toast" role="status"><Icon name="check"/>{notice}</div>}
      {(pending||error) && <div className="ed-alert" role="alert">
        <span>{pending?t("unknown"):error}</span><Help topic="problems"/>
        {pending && <button className="ed-sub" disabled={busy} onClick={()=>void run(async()=>{
          await execute(pending);
          if (pending.command==="feature") window.location.reload();
        })}>{t("resume")}</button>}
        {failed && <button className="ed-sub" disabled={busy} onClick={()=>void write("start",{action:"retry",job:failed.input.id},failed)}>{t("retry")}</button>}
        {!pending && <button className="ed-quiet" onClick={()=>failed?changedInput():setError("")} aria-label={t("close")}>×</button>}
      </div>}
      {offer && <DraftChoice job={offer} disabled={busy} decide={decide} dismiss={dismissOffer}/>}
      {library && !features && !offer && !busy && !pending &&
        <DraftOffers key={destination} destination={destination} disabled={blocked} decide={decide}/>}
      {job && <div className="ed-cover"><div role="status"><span className="ed-spinner"/><strong>{progress}</strong>
        <small>{t("background")}</small><Help topic="generate"/></div></div>}
      <fieldset className="ed-workspace" disabled={!!pending||busy||!!offer}>
        {library && <Library key={destination+screen+draftsOpened} drafts={draftsOpened>0} destination={destination} features={features} busy={busy}
          revision={listRevision} move={(action,input)=>void write(action,input)} open={id=>void run(async()=>{
          await read(id,destination);choose(null);navigate("article");
        })} select={input=>write("feature",input)}/>}
        {source && <SourceForm email={email} initial={sourceDraft} destination={destination} change={changeDestination} busy={busy}
          modified={changedInput} create={input=>void write("start",input)}/>}
        {article && (screen==="article"||screen==="social") && <Preview destination={destination} doc={article} busy={busy} step={screen} choice={choice} editing={editing} edit={edit}
          imageModified={changedInput} save={input=>void write("save",{...identity,...input})} start={input=>void write("start",{...identity,...input})}
          next={()=>navigate("social")} choose={yes=>{
            if (yes && !article.social) void write("start",{action:"linkedin",...identity});
            else choose(yes);
          }}
          publish={()=>void write("publish",{...identity,share:article.canShare && choice===true})}
          withdraw={()=>{if (window.confirm(t("withdrawConfirm",{domain}))) void write("withdraw",identity);}}/>}
      </fieldset>
    </main>}
  </EditorHelp></div>;
}
