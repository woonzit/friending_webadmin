"use client";

import {useEffect,useId,useRef,useState} from "react";
import {useTranslations} from "next-intl";
import {allowedPhotoSize} from "@/lib/editorPhoto";
import {panCrop,MAX_CROP_ZOOM} from "@/lib/imageEditorGeometry";
import {aspects,cropFrame,drawCrop,exportSize,original,type Framing} from "./photoFrame";
import {openPhoto,preparePhoto,PhotoError,type LocalPhoto,type PhotoSource} from "./preparePhoto";

type Props={file:File;initial:Framing;cancel:()=>void;apply:(photo:LocalPhoto,frame:Framing)=>void};

export default function PhotoCrop({file,initial,cancel,apply}:Props) {
  const t=useTranslations("editor.crop"),u=useTranslations("editor.photoUpload");
  const heading=useId(),hint=useId();
  const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null);
  const drag=useRef<{id:number;x:number;y:number}>();
  const [settings,setSettings]=useState(initial);
  const [source,setSource]=useState<PhotoSource>();
  const [error,setError]=useState(""),[busy,setBusy]=useState(false);
  const {aspect,zoom,ratio}=settings;
  const image=source?.image;
  const size=image && exportSize(image,settings);
  const valid=size && allowedPhotoSize(size.width,size.height);
  useEffect(()=>{
    const element=dialog.current;
    element?.showModal();
    let closed=false;
    let loaded:PhotoSource|undefined;
    openPhoto(file).then(result=>{
      if (closed) {result.image.close();return;}
      loaded=result;setSource(result);
    }).catch(e=>{if (!closed) setError(u(e instanceof PhotoError?e.reason:"invalid"));});
    return ()=>{closed=true;loaded?.image.close();element?.close();};
  },[file,u]);
  useEffect(()=>{
    if (!image || !canvas.current) return;
    const context=canvas.current.getContext("2d");
    if (!context) {setError(u("compress"));return;}
    const frame=cropFrame(image,settings);
    const scale=1100/Math.max(frame.width,frame.height);
    context.canvas.width=Math.max(1,Math.round(frame.width*scale));
    context.canvas.height=Math.max(1,Math.round(frame.height*scale));
    drawCrop(context,image,settings);
  },[settings,image,u]);
  function pan(x:number,y:number) {
    if (!image || !canvas.current || busy) return;
    const viewport=canvas.current.getBoundingClientRect();
    setSettings(current=>({...current,...panCrop(image,cropFrame(image,current),viewport,current,{x,y})}));
  }
  function change(values:Partial<Framing>) {
    setError("");
    setSettings(current=>({...current,...values}));
  }
  function turn(degrees:number) {
    change({rotation:(settings.rotation+degrees+360)%360,positionX:0,positionY:0});
  }
  async function confirm() {
    if (!source || busy || !valid) return;
    setBusy(true);setError("");
    try {apply(await preparePhoto(source,settings),settings);}
    catch(e) {setError(u(e instanceof PhotoError?e.reason:"compress"));setBusy(false);}
  }
  const rotation=(degrees:number)=><button type="button" className="ed-sub" title={t(degrees<0?"left":"right")}
    aria-label={t(degrees<0?"left":"right")} onClick={()=>turn(degrees)}>{degrees<0?"↶":"↷"}</button>;
  return <dialog className="ed-crop" ref={dialog} aria-labelledby={heading} onCancel={event=>{event.preventDefault();if (!busy) cancel();}}>
    <header><h2 id={heading}>{t("title")}</h2><button className="ed-quiet" type="button" disabled={busy} onClick={cancel} aria-label={t("cancel")}>×</button></header>
    {image && <fieldset disabled={busy}>
      <div className="ed-crop-frame">
        <div className="ed-crop-grid">
          <canvas ref={canvas} aria-label={t("title")} aria-describedby={hint} tabIndex={0}
            onPointerDown={event=>{
              if (!event.isPrimary || event.button!==0 || busy) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current={id:event.pointerId,x:event.clientX,y:event.clientY};
            }}
            onPointerMove={event=>{
              const p=drag.current;
              if (!p || p.id!==event.pointerId) return;
              pan(event.clientX-p.x,event.clientY-p.y);
              p.x=event.clientX;p.y=event.clientY;
            }}
            onLostPointerCapture={()=>{drag.current=undefined;}}
            onKeyDown={event=>{
              const movement={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]}[event.key];
              if (movement) {event.preventDefault();pan(movement[0],movement[1]);}
            }}/>
        </div>
      </div>
      <small id={hint}>{t("hint")}</small>
      <div className="ed-crop-aspects" role="group" aria-label={t("shape")}>
        {aspects.map(key=><button type="button" key={key} aria-pressed={aspect===key} onClick={()=>{
          const frame=cropFrame(image,settings);
          change({aspect:key,ratio:Math.min(3,Math.max(.25,frame.width/frame.height)),positionX:0,positionY:0,zoom:1});
        }}>{t(key)}</button>)}
      </div>
      {aspect==="free" && <label>{t("shape")}<input type="range" min=".25" max="3" step=".01" value={ratio}
        onChange={event=>change({ratio:event.target.valueAsNumber})}/><output>{ratio.toFixed(2)}</output></label>}
      <label>{t("zoom")}<input type="range" min="1" max={MAX_CROP_ZOOM} step=".01" value={zoom}
        onChange={event=>change({zoom:event.target.valueAsNumber})}/><output>{Math.round(zoom*100)}%</output></label>
      <div className="ed-crop-tools">{rotation(-90)}{rotation(90)}
        <button type="button" className="ed-quiet" onClick={()=>change(original)}>{t("reset")}</button>
      </div>
    </fieldset>}
    {error?<div className="ed-error" role="alert">{error}</div>:!source||busy?<small role="status">{u("preparing")}</small>
      :!valid?<small role="alert" className="ed-error">{t("small")}</small>:null}
    <footer>
      <button className="ed-quiet" type="button" disabled={busy} onClick={cancel}>{t("cancel")}</button>
      <button className="ed-action" type="button" disabled={busy||!valid} onClick={()=>void confirm()}>{t("apply")}</button>
    </footer>
  </dialog>;
}
