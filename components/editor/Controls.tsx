"use client";

import {useEffect,useRef,useState} from "react";
import {useLocale,useTranslations} from "next-intl";
import {Help} from "./Help";

const shapes={
  trash:"M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6M14 10v6",
  restore:"M4 9a9 9 0 1 1 0 6M4 4v5h5M12 8v4l3 2",
  edit:"M15 5l4 4M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15z",
  plus:"M12 5v14M5 12h14",
  arrow:"M4 12h16m-6-6 6 6-6 6",
  back:"M20 12H4m6-6-6 6 6 6",
  link:"M10 14l4-4M7 10l-3 3a5 5 0 1 0 7 7l3-3M17 14l3-3a5 5 0 0 0-7-7l-3 3",
  mic:"M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4",
  video:"M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2zM10 9l5 3-5 3z",
  article:"M4 3h16v16q0 2-2 2H6q-2 0-2-2zM8 8h8M8 12h8M8 16h4",
  star:"M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
  search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zM15 15l6 6",
  picture:"M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M16 8h.1",
  logout:"M10 4H4v16h6M10 12h11m-5-5 5 5-5 5",
  check:"M4 12l5 5L20 6",
  spark:"M10 3c0 6 3 9 8 9-5 0-8 3-8 9 0-6-3-9-8-9 5 0 8-3 8-9zM19 2v6m-3-3h6",
};
export function Icon({name}:{name:keyof typeof shapes}) {
  return <svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"><path d={shapes[name]}/></svg>;
}

type Recognition = {
  lang:string; continuous:boolean; start():void; stop():void; abort():void;
  onresult:(event:{resultIndex:number;results:ArrayLike<{isFinal:boolean;0:{transcript:string}}>})=>void;
  onerror:(event:{error:string})=>void; onend:()=>void;
};
type SpeechWindow = Window & {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};

export function Instructions({value,change,label,image=false,required=false}:{value:string;change:(v:string)=>void;label:string;image?:boolean;required?:boolean}) {
  const t=useTranslations("editor");
  const locale=useLocale();
  const speech=useRef<Recognition|null>(null);
  const [listening,setListening]=useState(false);
  const [warning,setWarning]=useState(false);
  const current=useRef(value);
  current.current=value;
  useEffect(()=>()=>{const r=speech.current;speech.current=null;r?.abort();},[]);
  function dictate() {
    if (speech.current) {speech.current.stop();return;}
    const w=window as SpeechWindow;
    const Recognition=w.SpeechRecognition ?? w.webkitSpeechRecognition;
    setWarning(!Recognition);
    if (!Recognition) return;
    try {
      const r=new Recognition();
      speech.current=r;
      r.lang=locale==="hu"?"hu-HU":"en-US";
      r.continuous=true;
      r.onresult=event=>{
        if (speech.current!==r) return;
        for (let i=event.resultIndex;i<event.results.length;i++) if (event.results[i].isFinal) {
          current.current=(current.current+" "+event.results[i][0].transcript).trim().slice(0,2500);
          change(current.current);
        }
      };
      r.onend=()=>{if (speech.current===r) {speech.current=null;setListening(false);}};
      r.onerror=()=>{if (speech.current===r) {speech.current=null;setWarning(true);setListening(false);}};
      r.start();setListening(true);
    } catch {speech.current=null;setListening(false);setWarning(true);}
  }
  return <div className="ed-note">
    <div><div className="ed-pair"><label htmlFor="editor-note">{label}</label><Help topic={image?"photo":"instructions"}/></div>
      <button type="button" className="ed-quiet" aria-pressed={listening} onClick={dictate}><Icon name="mic"/>{listening?t("stop"):t("dictate")}</button>
    </div>
    <textarea id="editor-note" rows={3} value={value} maxLength={2500} onChange={event=>change(event.target.value)} required={required} placeholder={required?t("photoUpload.required"):t("optional")}/>
    {warning && <small role="status">{t("speechIssue")}</small>}
  </div>;
}
