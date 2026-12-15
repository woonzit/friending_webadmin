"use client";

import {useEffect,useState} from "react";
import {useTranslations} from "next-intl";
import {destinationFields,generationIssue,type Destination,type OfferedJob} from "@/lib/editorWire";
import {post} from "./client";

type Decision = {decide:(job:OfferedJob,action:"accept"|"retry")=>void; disabled:boolean};

export function DraftChoice({job,decide,disabled,dismiss}:Decision & {job:OfferedJob;dismiss?:()=>void}) {
  const t=useTranslations("editor.offer");
  const reason=useTranslations("editor.generation");
  const issue=generationIssue(job.error);
  const {kind,title,min,max,length}=job.offer;
  const images=kind==="images";
  return <section className="ed-offer" aria-label={title}>
    <div role="status">
      <strong>{title}</strong>
      <p>{t(min===max?"exact":"range",{length,min,max})}</p>
      <p>{images?t("missing",{count:job.count,total:job.goal}):job.goal?t("withImages",{total:job.goal}):t("textOnly")}</p>
      {issue && <p className="ed-offer-reason">{reason(issue)}</p>}
    </div>
    <div className="ed-offer-buttons">
      <button type="button" className="ed-action" disabled={disabled} onClick={()=>decide(job,"accept")}>
        {t(images?(job.count?"keepSome":"keepText"):"accept")}
      </button>
      <button type="button" className="ed-sub" disabled={disabled} onClick={()=>decide(job,"retry")}>
        {t(images?"retryImages":"adjust")}
      </button>
      {dismiss && <button type="button" className="ed-quiet" disabled={disabled} onClick={dismiss}>{t("later")}</button>}
    </div>
  </section>;
}

// Mount a fresh list for each destination. No request here can start a generation.
export function DraftOffers({destination,decide,disabled}:Decision & {destination:Destination}) {
  const t=useTranslations("editor.offer");
  const [items,setItems]=useState<OfferedJob[]>([]);
  const [unavailable,setUnavailable]=useState(false);
  const [refresh,reload]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    post<{items:OfferedJob[]}>("job",{...destinationFields(destination),offers:true,recover:true},controller.signal)
      .then(reply=>{if (!controller.signal.aborted) setItems(reply.items);})
      .catch(()=>{if (!controller.signal.aborted) setUnavailable(true);});
    return ()=>controller.abort();
  },[destination,refresh]);
  if (unavailable) return <div className="ed-offers" role="status">{t("unavailable")}{" "}
    <button className="ed-quiet" type="button" disabled={disabled} onClick={()=>{setUnavailable(false);reload(n=>n+1);}}>{t("refresh")}</button>
  </div>;
  if (!items.length) return null;
  return <details className="ed-offers">
    <summary>{t("recent",{count:items.length})}</summary>
    {items.map(job=><DraftChoice key={job.id} job={job} decide={decide} disabled={disabled}/>)}
  </details>;
}
