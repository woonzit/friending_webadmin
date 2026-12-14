"use client";

import {useEffect, useState} from "react";
import {useTranslations} from "next-intl";
import {adminCall} from "@/lib/adminClient";
import {editorHost,editorResult,providers,type Models,type Settings} from "@/lib/editorWire";

export default function EditorSettings() {
  const t=useTranslations("admins.editor");
  const [settings,setSettings]=useState<Settings>();
  const [models,setModels]=useState<Models["models"]>();
  const [email,setEmail]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState(false);
  async function load() {
    setBusy(true);
    setError(false);
    setMessage("");
    const [access,available]=await Promise.all(["read","models"].map(action=>adminCall("editor-settings",{action})));
    if (access?.success && editorResult("settings",access.data)) setSettings(access.data as Settings);
    else { setSettings(undefined); setError(true); setMessage(t("error")); }
    setModels(available?.success && editorResult("models",available.data) ? (available.data as Models).models : undefined);
    setBusy(false);
  }
  useEffect(()=>{void load();},[]); // eslint-disable-line react-hooks/exhaustive-deps
  async function change(input:Record<string,string>) {
    if (!settings || busy) return;
    setBusy(true);
    setMessage("");
    const response=await adminCall("editor-settings",{...input,revision:settings.revision});
    if (response?.success && editorResult("settings",response.data)) {
      setSettings(response.data as Settings);
      setError(false);
      setMessage(t("saved"));
      if (input.action==="grant") setEmail("");
    } else {
      await load();
      setError(true);
      setMessage(response?.error==="newsroom-already-granted" ? t("duplicate") : t("error"));
    }
    setBusy(false);
  }
  return <section className="panel editor-settings">
    <div className="panel-header"><h2>{t("title")}</h2><a href={"https://"+editorHost} target="_blank" rel="noreferrer">{editorHost} ↗</a></div>
    <div className="panel-body">
      <p>{t("hint")}</p>
      {settings && <>
        <form className="admin-add-form" onSubmit={event=>{event.preventDefault();void change({action:"grant",email:email.trim().toLowerCase()});}}>
          <label className="field"><span className="sr-only">{t("email")}</span>
            <input type="email" placeholder={t("email")} maxLength={190} required value={email} onChange={event=>setEmail(event.target.value)} />
          </label>
          <button className="button button-primary" disabled={busy || !email.trim()}>{t("grant")}</button>
        </form>
        <div>{settings.editors.length===0 && <p>{t("empty")}</p>}
          {settings.editors.map(address=><div className="editor-user" key={address}><span>{address}</span>
            <button type="button" className="button button-danger button-small" disabled={busy} onClick={()=>{
              if (window.confirm(t("confirm",{email:address}))) void change({action:"revoke",email:address});
            }}>{t("remove")}</button></div>)}
        </div>
        {models ? <label className="field"><span>{t("model")}</span>
          <select value={settings.model} disabled={busy} onChange={event=>void change({action:"model",model:event.target.value})}>
            {!models[settings.model] && <option value={settings.model} disabled>{t("missing")}</option>}
            {providers.filter(p=>models[p]).map(p=><option key={p} value={p}>{({openai:"OpenAI",google:"Google",freepik:"Freepik"})[p]} · {models[p]}</option>)}
          </select>
        </label> : <p>{t("unavailable")}</p>}
      </>}
      {message && <div role="status" className={"alert "+(error?"alert-error":"alert-success")}>{message}</div>}
      {(!models || error) && <button className="button button-secondary" disabled={busy} onClick={()=>void load()}>{t("reload")}</button>}
    </div>
  </section>;
}
