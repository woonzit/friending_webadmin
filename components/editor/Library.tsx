"use client";

import {useEffect,useState} from "react";
import {useLocale,useTranslations} from "next-intl";
import {destinationDomains,destinationFields,featureLimit,type Destination,type Library as Data,type Selection,type StoryRow} from "@/lib/editorWire";
import {post,type Input} from "./client";
import {Help} from "./Help";
import {Icon} from "./Controls";

type Props={
  destination:Destination;features:boolean;drafts:boolean;busy:boolean;revision:number;open:(id:number)=>void;
  select:(input:Input)=>Promise<Selection|null>;move:(action:"trash"|"restore",input:Input)=>void;
};

export default function Library({destination,features,drafts,busy,revision,open,select,move}:Props) {
  const limit=featureLimit(destination);
  const city=destination==="budapest";
  const attendee=destination==="attendeematch";
  const t=useTranslations("editor"),locale=useLocale();
  const [query,setQuery]=useState({page:1,status:drafts?"draft":"",search:""});
  const [search,setSearch]=useState("");
  const [data,setData]=useState<Data>();
  const [failed,setFailed]=useState(false);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState("");
  const [saved,setSaved]=useState(false);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    const timer=setTimeout(()=>setQuery(old=>old.search===search.trim()?old:{...old,search:search.trim(),page:1}),280);
    return ()=>clearTimeout(timer);
  },[search]);
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setFailed(false);
    post<Data>(features?"features":"list",{...query,...destinationFields(destination)},controller.signal).then(result=>{
      if (controller.signal.aborted) return;
      if (query.page>1 && query.page>result.pages) {
        setQuery(old=>({...old,page:Math.max(1,result.pages)}));
      } else setData(result);
    }).catch(()=>{if (!controller.signal.aborted) setFailed(true);}).finally(()=>{if (!controller.signal.aborted) setLoading(false);});
    return ()=>controller.abort();
  },[query,features,refresh,destination,revision]);
  async function toggle(id:number,placement:keyof Selection,checked:boolean,lead=false) {
    if (!data || saving || busy) return;
    const previous=data[placement];
    const rest=previous.filter(v=>v!==id);
    const next=lead?[id,...rest]:checked?[...previous,id]:rest;
    if (next.length>limit) return;
    setSaving(placement+id);setSaved(false);
    setData({...data,[placement]:next});
    const result=await select({id,placement,checked,previous,...(lead?{lead:true}:{})});
    if (result) {
      setData(current=>current && {...current,home:result.home,news:result.news});setSaved(true);
    }
    if (!result || query.status==="featured") setRefresh(n=>n+1);
    setSaving("");
  }
  function confirmMove(row:StoryRow) {
    if (!row.version || busy || loading) return;
    const restore=row.status==="trash";
    const message=t(restore?"restoreConfirm":"trashConfirm",{title:row.title||t("untitled"),domain:destinationDomains[destination]});
    if (window.confirm(message)) move(restore?"restore":"trash",{id:row.id,version:row.version});
  }
  const filters=features?[["",t("all")],["featured",t("selected")]]:[["",t("all")],["publish",t("published")],["draft",t("drafts")],["trash",t("trash")]];
  const title=(row:StoryRow)=> <span className="ed-row-copy">
    <strong>{row.title || t("untitled")}</strong>
    <small>
      {features ? (row.section==="news"?t("news"):t("podcasts")) :
        row.status==="trash"?t("trash"):<span className={row.status==="publish"?"ed-live":"ed-draft"}>{row.status==="publish"?t("published"):t("draft")}</span>}
      <span> · </span>
      {new Intl.DateTimeFormat(locale==="hu"?"hu-HU":"en-US",{year:"numeric",month:"short",day:"numeric"}).format(new Date(row.date))}
    </small>
    {row.linkedin && <small className="ed-removal-status" data-state={row.linkedin}>{t("removal."+row.linkedin)}</small>}
  </span>;
  return <section className="ed-library">
    {features && <div className="ed-help ed-pair"><p>{city?t("citySlotsHint"):attendee?t("attendeeSlotsHint"):t("slotsHint")}</p><Help topic="featured"/></div>}
    <div className="ed-filters">
      <div className="ed-pair"><div className="ed-filter-tabs">{filters.map(([key,label])=><button type="button" key={key} aria-pressed={key===query.status}
        disabled={busy} onClick={()=>setQuery({...query,status:key,page:1})}>{label}</button>)}</div>{!features && <Help topic={query.status==="trash"?"trash":"library"}/>}</div>
      <label className="ed-search"><Icon name="search"/><input type="search" maxLength={200} disabled={busy} aria-label={t("search")} placeholder={t("search")}
        value={search} onChange={event=>setSearch(event.target.value)}/></label>
    </div>
    {failed ? <div className="ed-empty" role="alert">{t("loadError")} <button className="ed-quiet" onClick={()=>setRefresh(n=>n+1)}>{t("retry")}</button></div>
    : !data ? <p className="ed-empty" role="status">{t("loading")}</p> : <div aria-busy={loading}>
      {features && <div className="ed-select-head">
        <span role="status">{saving?t("saving"):saved?t("saved"):t("automatic")}</span>
        {(["home","news"] as const).map(key=><div className="ed-placement" key={key}>
          <strong>{key==="home"?t("home"):city||attendee?t("attendeeNews"):t("room")}</strong>
          <div className="ed-pair"><b>{data[key].length}/{limit}</b><Help topic={key}/></div>
        </div>)}
      </div>}
      {!features && query.status==="trash" && <p className="ed-trash-hint">{t("trashHint")}</p>}
      {data.items.length===0 && <p className="ed-empty">{t("empty")}</p>}
      {data.items.map(row=>{
        const thumbnail=row.image?<img src={row.image} alt="" loading="lazy"/>:<span className="ed-placeholder"><Icon name="article"/></span>;
        if (!features) {
          const restore=row.status==="trash";
          const action=restore?t("restore"):t("moveToTrash");
          return <div key={row.id} className="ed-item">
            {restore?<div className="ed-row">{thumbnail}{title(row)}</div>:
              <button type="button" className="ed-row" disabled={busy||loading} onClick={()=>open(row.id)}>
                {thumbnail}{title(row)}<Icon name="edit"/>
              </button>}
            <button type="button" className={restore?"ed-restore":"ed-trash"} disabled={busy||loading||!row.version}
              aria-label={action+" · "+(row.title||t("untitled"))} title={action} onClick={()=>confirmMove(row)}>
              <Icon name={restore?"restore":"trash"}/>{restore && action}
            </button>
          </div>;
        }
        return <div key={row.id} className="ed-selection">
          <a className="ed-row" href={row.url} target="_blank" rel="noreferrer">{thumbnail}{title(row)}</a>
          {(["home","news"] as const).map(key=>{
            const checked=data[key].includes(row.id);
            const page=key==="home"?t("home"):city||attendee?t("attendeeNews"):t("room");
            const label=page+" · "+row.title;
            const checkbox=<label key={key}><input type="checkbox" checked={checked} aria-label={label}
              disabled={!!saving || busy || loading || (!checked && data[key].length>=limit)}
              onChange={e=>void toggle(row.id,key,e.target.checked)}/></label>;
            if (!city) return checkbox;
            return <div key={key} className="ed-city-slot">{checkbox}
              {checked && (data[key][0]===row.id
                ? <strong>{t("lead")}</strong>
                : <button type="button" disabled={!!saving||busy||loading} aria-label={t("promote")+" · "+label}
                    onClick={()=>void toggle(row.id,key,true,true)}>{t("promote")}</button>)}
            </div>;
          })}
        </div>;
      })}
      {(data.pages>1||query.page>1) && <div className="ed-pages">
        <button type="button" className="ed-sub" disabled={busy||loading||query.page===1} onClick={()=>setQuery({...query,page:query.page-1})}>{t("prev")}</button>
        <span>{query.page} / {Math.max(1,data.pages)}</span>
        <button type="button" className="ed-sub" disabled={busy||loading||query.page>=data.pages} onClick={()=>setQuery({...query,page:query.page+1})}>{t("next")}</button>
      </div>}
    </div>}
  </section>;
}
