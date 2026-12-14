"use client";

import {useEffect,useState} from "react";
import {useLocale,useTranslations} from "next-intl";
import type {Library as Data,Selection,StoryRow} from "@/lib/editorWire";
import {post,type Input} from "./client";
import {Help} from "./Help";
import {Icon} from "./Controls";

type Props={features:boolean;busy:boolean;open:(id:number)=>void;select:(input:Input)=>Promise<Selection|null>};

export default function Library({features,busy,open,select}:Props) {
  const t=useTranslations("editor"),locale=useLocale();
  const [query,setQuery]=useState({page:1,status:"",search:""});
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
    post<Data>(features?"features":"list",query,controller.signal).then(result=>{
      if (!controller.signal.aborted) setData(result);
    }).catch(()=>{if (!controller.signal.aborted) setFailed(true);}).finally(()=>{if (!controller.signal.aborted) setLoading(false);});
    return ()=>controller.abort();
  },[query,features,refresh]);
  async function toggle(id:number,placement:keyof Selection,checked:boolean) {
    if (!data || saving || busy) return;
    const previous=data[placement];
    const next=checked?[...previous,id]:previous.filter(v=>v!==id);
    if (next.length>4) return;
    setSaving(placement+id);setSaved(false);
    setData({...data,[placement]:next});
    const result=await select({id,placement,checked,previous});
    if (result) {
      setData(current=>current && {...current,home:result.home,news:result.news});setSaved(true);
    }
    if (!result || query.status==="featured") setRefresh(n=>n+1);
    setSaving("");
  }
  const filters=features?[["",t("all")],["featured",t("selected")]]:[["",t("all")],["publish",t("published")],["draft",t("drafts")]];
  const title=(row:StoryRow)=> <span className="ed-row-copy">
    <strong>{row.title || t("untitled")}</strong>
    <small>
      {features ? (row.section==="news"?t("news"):t("podcasts")) :
        <span className={row.status==="publish"?"ed-live":"ed-draft"}>{row.status==="publish"?t("published"):t("draft")}</span>}
      <span> · </span>
      {new Intl.DateTimeFormat(locale==="hu"?"hu-HU":"en-US",{year:"numeric",month:"short",day:"numeric"}).format(new Date(row.date))}
    </small>
  </span>;
  return <section className="ed-library">
    {features && <div className="ed-help ed-pair"><p>{t("slotsHint")}</p><Help topic="featured"/></div>}
    <div className="ed-filters">
      <div className="ed-pair"><div className="ed-filter-tabs">{filters.map(([key,label])=><button type="button" key={key} aria-pressed={key===query.status}
        disabled={busy} onClick={()=>setQuery({...query,status:key,page:1})}>{label}</button>)}</div>{!features && <Help topic="library"/>}</div>
      <label className="ed-search"><Icon name="search"/><input type="search" maxLength={200} disabled={busy} aria-label={t("search")} placeholder={t("search")}
        value={search} onChange={event=>setSearch(event.target.value)}/></label>
    </div>
    {failed ? <div className="ed-empty" role="alert">{t("loadError")} <button className="ed-quiet" onClick={()=>setRefresh(n=>n+1)}>{t("retry")}</button></div>
    : !data ? <p className="ed-empty" role="status">{t("loading")}</p> : <div aria-busy={loading}>
      {features && <div className="ed-select-head">
        <span role="status">{saving?t("saving"):saved?t("saved"):t("automatic")}</span>
        {(["home","news"] as const).map(key=><div className="ed-placement" key={key}>
          <strong>{key==="home"?t("home"):t("room")}</strong>
          <div className="ed-pair"><b>{data[key].length}/4</b><Help topic={key}/></div>
        </div>)}
      </div>}
      {data.items.length===0 && <p className="ed-empty">{t("empty")}</p>}
      {data.items.map(row=>{
        const thumbnail=row.image?<img src={row.image} alt="" loading="lazy"/>:<span className="ed-placeholder"><Icon name="article"/></span>;
        if (!features) return <button key={row.id} type="button" className="ed-row" disabled={busy||loading} onClick={()=>open(row.id)}>
          {thumbnail}{title(row)}<Icon name="edit"/></button>;
        return <div key={row.id} className="ed-selection">
          <a className="ed-row" href={row.url} target="_blank" rel="noreferrer">{thumbnail}{title(row)}</a>
          {(["home","news"] as const).map(key=>{
            const checked=data[key].includes(row.id);
            return <label key={key}><input type="checkbox" checked={checked} aria-label={(key==="home"?t("home"):t("room"))+" · "+row.title}
              disabled={!!saving || busy || loading || (!checked && data[key].length>=4)}
              onChange={e=>void toggle(row.id,key,e.target.checked)}/></label>;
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
