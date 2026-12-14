"use client";

import {useState} from "react";
import {useTranslations} from "next-intl";
import {Icon,Instructions} from "./Controls";
import {editorInput} from "@/lib/editorWire";
import type {Input} from "./client";

export default function SourceForm({create,busy}:{create:(input:Input)=>void;busy:boolean}) {
  const t=useTranslations("editor");
  const [type,setType]=useState<"url"|"youtube"|"podcast">("url");
  const [sources,setSources]=useState({url:"",youtube:"",podcast:""});
  const [min,setMin]=useState("500"),[max,setMax]=useState("2000");
  const [photos,setPhotos]=useState(2);
  const [instruction,setInstruction]=useState("");
  const input={action:"create",type,value:sources[type].trim(),min:Number(min),max:Number(max),photos,instruction};
  const valid=Number(min)>=100 && Number(max)>=Number(min) && Number(max)<=20000;
  const [invalid,setInvalid]=useState(false);
  return <form className="ed-form" onSubmit={event=>{
    event.preventDefault();
    if (!editorInput("start",{...input,request_id:crypto.randomUUID()})) {setInvalid(true);return;}
    setInvalid(false);create(input);
  }}>
    <h1>{t("new")}</h1>
    <div className="ed-source-types">
      {(["url","youtube","podcast"] as const).map(key=><button key={key} type="button" aria-pressed={key===type}
        onClick={()=>{setType(key);setInvalid(false);}}><Icon name={key==="url"?"link":key==="youtube"?"video":"mic"}/>
        {key==="url"?t("web"):key==="youtube"?t("youtube"):t("podcast")}</button>)}
    </div>
    <fieldset disabled={busy}>
      <label>{type==="url"?t("urlLabel"):type==="youtube"?t("youtubeLabel"):t("transcript")}
        {type==="podcast" ? <textarea required minLength={50} maxLength={180000} rows={7} placeholder={t("paste")}
          value={sources.podcast} onChange={e=>setSources({...sources,podcast:e.target.value})}/> :
          <input required type="url" maxLength={2048} placeholder={type==="url"?"https://…":"https://www.youtube.com/watch?v=…"}
            value={sources[type]} onChange={e=>setSources({...sources,[type]:e.target.value})}/>}
      </label>
      <div className="ed-limits">
        <label>{t("min")}<input type="number" min={100} max={20000} required value={min} onChange={e=>setMin(e.target.value)}/></label>
        <label>{t("max")}<input type="number" min={100} max={20000} required value={max} onChange={e=>setMax(e.target.value)}/></label>
      </div>
      <small className={valid?"":"ed-error"}>{valid?t("bodyHint"):t("rangeError")}</small>
      <Instructions value={instruction} change={setInstruction} label={t("instructions")}/>
      <div className="ed-photo-count">
        <span>{t("images")}</span>
        <div>{[0,1,2,3,4].map(n=><button type="button" key={n} aria-pressed={n===photos} onClick={()=>setPhotos(n)}>{n}</button>)}</div>
      </div>
      {invalid && <div role="alert" className="ed-error">{type==="youtube"?t("badVideo"):t("badSource")}</div>}
      <button type="submit" className="ed-action ed-wide" disabled={!valid}><Icon name="spark"/>{t("generate")}</button>
    </fieldset>
  </form>;
}
