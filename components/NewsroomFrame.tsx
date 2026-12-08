"use client";

import { useEffect, useRef, useState } from "react";
import { newsroomPost, newsroomRequest, studioURL } from "@/lib/newsroom";

export default function NewsroomFrame({locale, title, publication}: {locale: string; title: string; publication: "friending" | "attendeematch"}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    const origin = new URL(studioURL).origin;
    async function receive(event: MessageEvent) {
      const sender = frame.current?.contentWindow;
      if (!sender || event.source !== sender || event.origin !== origin || event.data?.type !== "friending-newsroom-command") return;
      const {id} = event.data;
      if (typeof id !== "string" || id.length !== 36) return;
      const command = newsroomRequest(event.data);
      if (!command) return;
      let reply;
      try {
        const response = await fetch("/api/newsroom", newsroomPost(command,abort.signal));
        reply = await response.json();
        if (response.status === 401 || response.status === 403) reply = {success:false,error:"newsroom-forbidden"};
      } catch { reply = {success:false,error:"newsroom-unavailable"}; }
      if (!abort.signal.aborted && frame.current?.contentWindow === sender) {
        sender.postMessage({type:"friending-newsroom-reply",id,reply}, origin);
      }
    }
    window.addEventListener("message", receive);
    setReady(true);
    return () => { abort.abort(); window.removeEventListener("message", receive); };
  }, []);
  return ready ? <iframe ref={frame} title={title} src={studioURL + "?lang=" + (locale === "hu" ? "hu" : "en") + "&site=" + publication}
    sandbox="allow-scripts allow-same-origin" allow="microphone https://friending.com" referrerPolicy="no-referrer"
    style={{width:"100%",height:"calc(100dvh - 5rem)",minHeight:"440px",border:0,borderRadius:"12px"}} /> : null;
}

