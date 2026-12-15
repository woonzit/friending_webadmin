"use client";

import {useRef,useState} from "react";
import {useTranslations} from "next-intl";
import {photoTypes,type PhotoMode} from "@/lib/editorPhoto";
import {Icon,Instructions} from "./Controls";
import {Help} from "./Help";
import type {LocalPhoto} from "./preparePhoto";
import {original,type Framing} from "./photoFrame";
import PhotoCrop from "./PhotoCrop";
import type {Input} from "./client";

type Props={image:string;busy:boolean;cancel:()=>void;generate:(v:Input)=>void;modified?:()=>void};

export default function EditImage({image,busy,cancel,generate,modified}:Props) {
  const t=useTranslations("editor"),u=useTranslations("editor.photoUpload");
  const [instruction,setInstruction]=useState(""),[use,setUse]=useState(!!image);
  const input=useRef<HTMLInputElement>(null);
  const [photo,setPhoto]=useState<LocalPhoto & {file:File;frame:Framing}>();
  const [crop,setCrop]=useState<{file:File;frame:Framing}>();
  const [mode,setMode]=useState<PhotoMode>();
  const direct=!!photo && mode==="direct";
  const valid=!busy && !crop && (photo ? direct || (mode==="reference" && !!instruction.trim()) : !use || !!instruction.trim());

  function clearPhoto() {
    modified?.();setPhoto(undefined);setMode(undefined);
  }
  return <>
    {crop && <PhotoCrop initial={crop.frame} file={crop.file} cancel={()=>setCrop(undefined)} apply={(result,frame)=>{
      modified?.();
      if (photo?.file!==crop.file) setMode(undefined);
      setPhoto({...result,file:crop.file,frame});setCrop(undefined);
    }}/>}
    <form className="ed-inline" onSubmit={event=>{
    event.preventDefault();
    if (!valid) return;
    if (photo && mode) {
      generate({use_current:false,instruction:direct?"":instruction,upload:{mode,data:photo.data}});
    } else generate({use_current:use,instruction});
  }}>
    <fieldset disabled={busy||!!crop}>
      <input className="ed-photo-file" ref={input} type="file" accept={photoTypes.join(",")} aria-label={u("choose")}
        autoComplete="off" onChange={event=>{
          const file=event.target.files?.[0];
          event.target.value="";
          if (file) setCrop({file,frame:original});
        }}/>
      <div className="ed-upload">
        <div className="ed-upload-actions">
          <button type="button" className="ed-sub" onClick={()=>input.current?.click()}><Icon name="picture"/>{u(photo?"replace":"choose")}</button>
          {photo && <button type="button" className="ed-quiet" onClick={()=>setCrop({file:photo.file,frame:photo.frame})}>{u("adjust")}</button>}
          {photo && <button type="button" className="ed-quiet" onClick={clearPhoto}>{u("remove")}</button>}
          <Help topic="photo"/>
        </div>
        {photo?<div className="ed-upload-preview">
            <img src={photo.data} alt={u("preview")}/>
            <small>{photo.width} × {photo.height}{photo.optimized && " · "+u("optimized")}</small>
          </div>:<small>{u("hint")}</small>}
      </div>
      {photo?<div className="ed-upload-modes" role="group" aria-label={u("chooseMode")}>
        <strong>{u("chooseMode")}</strong>
        {(["reference","direct"] as const).map(type=><label key={type} className="ed-check">
          <input type="checkbox" checked={mode===type} onChange={event=>{modified?.();setMode(event.target.checked?type:undefined);}}/>
          {u(type)}
        </label>)}
      </div>:image && <label className="ed-check"><input type="checkbox" checked={use}
        onChange={event=>{modified?.();setUse(event.target.checked);}}/>{t("keep")}</label>}
      {direct?<small className="ed-direct-hint">{u("directHint")}</small>:(!photo||mode==="reference") &&
        <Instructions image required={!!photo} value={instruction} change={value=>{modified?.();setInstruction(value);}}
          label={photo?u("instruction"):use?t("imageChange"):t("imageRequest")}/>}
      <div className="ed-buttons">
        <button type="button" className="ed-quiet" onClick={cancel}>{t("cancel")}</button>
        <button type="submit" className="ed-action" disabled={!valid}>
          <Icon name={direct?"check":"spark"}/>{direct?u("usePhoto"):photo?t("newImage"):use?t("editImage"):t("newImage")}
        </button>
      </div>
    </fieldset>
  </form></>;
}
