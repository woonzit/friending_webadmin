"use client";

import {useEffect,useRef,useState, type ReactNode} from "react";
import {useTranslations} from "next-intl";
import {ArticleDestination} from "./Destination";
import {publicationText} from "./publicationText";
import {destinationDomains,type Article,type Part,type Destination} from "@/lib/editorWire";
import {Help} from "./Help";
import {Icon,Instructions} from "./Controls";
import type {Input} from "./client";

function inline(text:string) {
  return text.split(/(\*\*.+?\*\*|\*[^*]+?\*)/gs).map((run,i)=>i%2===0 ? run :
    run.startsWith("**")?<strong key={i}>{run.slice(2,-2)}</strong>:<em key={i}>{run.slice(1,-1)}</em>);
}

function block(part:Part) {
  const text=part.key.startsWith("legacy:")?part.text:inline(part.text);
  switch (part.kind) {
    case "heading":return <h2>{text}</h2>;
    case "quote":return <blockquote>{text}</blockquote>;
    case "list":return <ul>{part.text.split("\n").filter(Boolean).map((line,i)=><li key={i}>{inline(line)}</li>)}</ul>;
    default:return <p>{text}</p>;
  }
}

function EditText({field,initial,save,cancel,busy}:{field:string;initial:string;save:(value:string)=>void;cancel:()=>void;busy:boolean}) {
  const t=useTranslations("editor");
  const [text,setText]=useState(initial);
  const area=useRef<HTMLTextAreaElement>(null);
  const limit=field==="title"?500:field==="intro"?5000:field==="social.text"?2400:field==="social.tags"?420:20000;
  function format(token:string) {
    const node=area.current;
    if (!node) return;
    const {selectionStart:start,selectionEnd:end}=node;
    const updated=text.slice(0,start)+token+text.slice(start,end)+token+text.slice(end);
    if (updated.length>limit) return;
    setText(updated);
    requestAnimationFrame(()=>{node.focus();node.setSelectionRange(start+token.length,end+token.length);});
  }
  return <form className="ed-inline" onSubmit={event=>{event.preventDefault();save(text);}}>
    {field.startsWith("block:") && <div className="ed-inline-tools">
      <button type="button" onClick={()=>format("**")} aria-label={t("bold")}><strong>B</strong></button>
      <button type="button" onClick={()=>format("*")} aria-label={t("italic")}><em>I</em></button>
    </div>}
    <textarea autoFocus aria-label={t("editText")} ref={area} maxLength={limit} value={text}
      disabled={busy} rows={Math.min(18,Math.max(2,Math.ceil(text.length/66)+text.split("\n").length))} onChange={event=>setText(event.target.value)}/>
    {field==="social.tags" && <small>{t("tagHint")}</small>}
    <div className="ed-buttons"><small>{text.length} / {limit}</small>
      <Help topic={field==="social.tags"?"tags":field==="social.text"?"linkedin":"text"}/>
      <button type="button" className="ed-quiet" onClick={cancel} disabled={busy}>{t("cancel")}</button>
      <button className="ed-action" disabled={busy||(!text.trim()&&["title","social.text"].includes(field))}>{t("save")}</button>
    </div>
  </form>;
}

function EditImage({image,busy,cancel,generate}:{image:string;busy:boolean;cancel:()=>void;generate:(v:Input)=>void}) {
  const t=useTranslations("editor");
  const [instruction,setInstruction]=useState(""),[use,setUse]=useState(!!image);
  return <form className="ed-inline" onSubmit={event=>{event.preventDefault();generate({use_current:use,instruction});}}>
    <fieldset disabled={busy}>
      {image && <label className="ed-check"><input type="checkbox" checked={use} onChange={event=>setUse(event.target.checked)}/>{t("keep")}</label>}
      <Instructions image value={instruction} change={setInstruction} label={use?t("imageChange"):t("imageRequest")}/>
      <div className="ed-buttons">
        <button type="button" className="ed-quiet" onClick={cancel}>{t("cancel")}</button>
        <button className="ed-action" disabled={use && !instruction.trim()}><Icon name="spark"/>{use?t("editImage"):t("newImage")}</button>
      </div>
    </fieldset>
  </form>;
}

type Props={
  destination:Destination;doc:Article;busy:boolean;step:"article"|"social";choice:boolean|null;
  editing:string;edit:(key:string)=>void;save:(input:Input)=>void;start:(input:Input)=>void;
  choose:(share:boolean)=>void;publish:()=>void;next:()=>void;withdraw:()=>void;
};

export default function Preview({destination,doc,busy,step,choice,editing,edit,save,start,choose,publish,next,withdraw}:Props) {
  const t=useTranslations("editor");
  const domain=destinationDomains[destination];
  const locked=busy||!!editing;
  const title=publicationText(doc.title),intro=publicationText(doc.intro),byline=publicationText(doc.byline,true);
  const postText=publicationText(doc.social?.text);
  const cancel=()=>edit("");
  useEffect(()=>{
    if (!editing) return;
    const leave=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
    window.addEventListener("beforeunload",leave);
    return ()=>window.removeEventListener("beforeunload",leave);
  },[editing]);
  function pencil(key:string,label:string) {
    return <button type="button" className="ed-pencil" title={label} aria-label={label} disabled={locked} onClick={()=>edit(key)}><Icon name="edit"/></button>;
  }
  function text(key:string,initial:string,children:ReactNode,label=t("editText")) {
    return <div key={key} className="ed-passage">
      {editing===key?<EditText field={key} initial={initial} busy={busy} save={value=>save({key,text:value})} cancel={cancel}/>
        : <>{children}{pencil(key,label)}</>}
    </div>;
  }
  function picture(key:string,url:string,alt="",caption="",layout="wide") {
    return <figure key={key} className={"ed-figure ed-"+layout}>
      {url ? <img src={url} alt={publicationText(alt)}/> : <div className="ed-add-image"><Icon name="picture"/>{t("addCover")}</div>}
      {caption && <figcaption>{caption}</figcaption>}
      {editing===key?<EditImage image={url} busy={busy} cancel={cancel} generate={input=>start({action:"image",key,...input})}/>
        :pencil(key,url?t("editImage"):t("addCover"))}
    </figure>;
  }
  if (step==="social") return <section className="ed-social-step">
    <div className="ed-pair"><h1>{t("shareQuestion")}</h1><Help topic="linkedin"/></div>
    <ArticleDestination value={destination}/>
    <p>{doc.canShare?t("shareHint"):t("shareLocked")}</p>
    {doc.canShare && <div className="ed-options">
      <button className="ed-sub" disabled={locked} aria-pressed={choice===true} onClick={()=>choose(true)}>{t("yes")}</button>
      <button className="ed-sub" disabled={locked} aria-pressed={choice===false} onClick={()=>choose(false)}>{t("no")}</button>
    </div>}
    {choice && doc.social && <article className="ed-social">
      <header><img src="/logo.svg" width="46" height="46" alt=""/><div><strong>Friending Inc</strong><small>{t("preview")}</small></div>
        <b aria-label="LinkedIn">in</b></header>
      {text("social.text",postText,<p>{postText}</p>)}
      {text("social.tags",doc.social.tags.join(" "),<p className="ed-tags">{doc.social.tags.join(" ") || t("addTags")}</p>,t("editTags"))}
      {picture("social.image",doc.social.image)}
      <footer><strong>{title.slice(0,200)}</strong><small>{domain}</small></footer>
    </article>}
    {(choice===false||!doc.canShare) && <div className="ed-review">
      {doc.image && <img src={doc.image} alt=""/>}<div><small>{t("articleOnly")}</small><strong>{title}</strong></div>
    </div>}
    <div className="ed-bottom">
      <Help topic="publish"/>
      <button className="ed-action" disabled={locked || (doc.canShare && (choice===null || (choice && !doc.social)))}
        onClick={publish}><Icon name="check"/><span>{choice && doc.canShare?t("publishBoth"):t("publish")}<span className="ed-publish-site">{domain}</span></span></button>
    </div>
  </section>;
  const continueButton=<button type="button" className="ed-action" disabled={locked} onClick={next}>
    {t("next")}<Icon name="arrow"/>
  </button>;
  return <div className="ed-preview">
    <ArticleDestination value={destination}/>
    <div className="ed-state"><span>{doc.status==="publish"?t("published"):t("draft")}</span>
      <Help topic="article"/>
      {doc.status==="publish" && <div className="ed-pair"><button className="ed-quiet" disabled={locked} onClick={withdraw}>{t("withdraw")}</button><Help topic="withdraw"/></div>}
      {!doc.dirty && continueButton}
    </div>
    {doc.dirty && <div className="ed-unpublished">
      <div role="status"><strong>{t("private")}</strong><p>{t("publishHint",{next:t("next")})}</p></div>
      {continueButton}
    </div>}
    {doc.stale && <p className="ed-error" role="status">{t("outdated")}</p>}
    <article lang="en-US" className="ed-story">
      {text("title",title,<h1>{title||t("untitled")}</h1>,t("editTitle"))}
      {picture("cover",doc.image,doc.alt,publicationText(doc.credit,true))}
      {byline && <small>{t("by",{name:byline})}</small>}
      {intro && text("intro",intro,<p className="ed-intro">{intro}</p>,t("editIntro"))}
      {doc.parts.map(part=>{
        const body=publicationText(part.text);
        if (part.kind==="image") return picture(part.key,part.url??"",part.alt,
          [body,publicationText(part.credit,true)].filter(Boolean).join(" · "),part.layout);
        if (!body && part.text.trim()) return null;
        return text(part.key,body,block({...part,text:body}));
      })}
    </article>
    <div className="ed-bottom"><Help topic="linkedin"/>{continueButton}</div>
  </div>;
}
