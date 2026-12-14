"use client";

import {createContext, useContext, useEffect, useId, useRef, useState, type ReactNode} from "react";
import {useTranslations} from "next-intl";
import type {Destination} from "@/lib/editorWire";
import {helpSections, type HelpTopic} from "@/lib/editorHelp";
import HelpExample from "./HelpExample";

type Page = HelpTopic | "index";
const HelpDestination = createContext<Destination>("friending");
function topicKey(topic: HelpTopic, destination: Destination) {
  if (destination==="budapest" && ["start","login","library","destination","home","featured","news","linkedin"].includes(topic)) return "city."+topic;
  return destination === "attendeematch" && ["library","home","featured","news"].includes(topic)
    ? "attendee." + topic : topic;
}
const OpenHelp = createContext<(page: Page) => void>(() => {});

export function Help({topic, label = false}: {topic: Page; label?: boolean}) {
  const t = useTranslations("editor.guide");
  const open = useContext(OpenHelp);
  const destination = useContext(HelpDestination);
  const title = topic === "index" ? t("help") : t("open", {topic: t(topicKey(topic, destination) + ".title")});
  return <button type="button" className="ed-question" title={title} aria-label={title} aria-haspopup="dialog"
    data-help={topic} onClick={() => open(topic)}>
    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9.5"/><path d="M9.3 9a2.8 2.8 0 0 1 5.5.5c0 2.2-2.8 2.2-2.8 4.2M12 17h.01"/>
    </svg>
    {label && <span>{t("help")}</span>}
  </button>;
}

// One native dialog lives outside the forms and disabled fieldsets. Opening it
// leaves the current draft, input values and pending operations mounted.
export function EditorHelp({children, destination}: {children: ReactNode; destination: Destination}) {
  const [page, setPage] = useState<Page | null>(null);
  return <HelpDestination.Provider value={destination}><OpenHelp.Provider value={setPage}>
    {children}
    {page && <Guide page={page} navigate={setPage} dismiss={() => setPage(null)}/>}
  </OpenHelp.Provider></HelpDestination.Provider>;
}

function Guide({page, navigate, dismiss}: {page: Page; navigate: (page: Page) => void; dismiss: () => void}) {
  const t = useTranslations("editor.guide");
  const destination = useContext(HelpDestination);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    heading.current?.focus({preventScroll: true});
  }, [page]);
  const close = () => dialog.current?.close();
  return <dialog className="ed-guide" ref={dialog} aria-labelledby={id} onClose={dismiss}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="ed-guide-bar">
      {page === "index" ? <strong>{t("help")}</strong> :
        <button type="button" className="ed-guide-back" onClick={() => navigate("index")}>
          <span aria-hidden="true">‹</span>{t("all")}
        </button>}
      <button type="button" className="ed-guide-close" aria-label={t("close")} onClick={close}>×</button>
    </div>
    <div className="ed-guide-body" key={page}>
      <h2 tabIndex={-1} ref={heading} id={id}>{page === "index" ? t("heading") : t(topicKey(page, destination) + ".title")}</h2>
      {page === "index" ? <div className="ed-guide-index">
        {Object.entries(helpSections).map(([group, topics]) => <section key={group}>
          <h3>{t("sections." + group)}</h3>
          {topics.map(topic => <button type="button" key={topic} onClick={() => navigate(topic)}>
            {t(topicKey(topic, destination) + ".title")}<span aria-hidden="true">›</span>
          </button>)}
        </section>)}
      </div> : <Topic topic={page}/>}
    </div>
    <div className="ed-guide-footer">
      <button type="button" className="ed-action" onClick={close}>{t("done")}</button>
    </div>
  </dialog>;
}

function Topic({topic}: {topic: HelpTopic}) {
  const t = useTranslations("editor.guide");
  const destination = useContext(HelpDestination);
  const key = topicKey(topic, destination);
  const content = (part: string) => t.rich(key + "." + part, {b: words => <strong>{words}</strong>});
  return <>
    <ol className="ed-guide-steps">
      {["first", "second", "third"].map(part => <li key={part}><div>{content(part)}</div></li>)}
    </ol>
    {t.has(key + ".tip") && <p className="ed-guide-tip">{content("tip")}</p>}
    <HelpExample topic={topic} destination={destination}/>
  </>;
}
