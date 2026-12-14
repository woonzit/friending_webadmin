"use client";

import {useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import type {Destination} from "@/lib/editorWire";
import {attendeePlacementLinks, placementLinks, type HelpTopic} from "@/lib/editorHelp";
import attendeeHome from "./help/attendee-home.jpg";
import attendeeNews from "./help/attendee-news.jpg";
import home from "./help/home.jpg";
import news from "./help/newsroom.jpg";
import sourceEn from "./help/source-en.jpg";
import sourceHu from "./help/source-hu.jpg";
import pencilEn from "./help/pencil-en.jpg";
import pencilHu from "./help/pencil-hu.jpg";
import textEn from "./help/text-en.jpg";
import textHu from "./help/text-hu.jpg";
import photoEn from "./help/photo-en.jpg";
import photoHu from "./help/photo-hu.jpg";
import tagsEn from "./help/tags-en.jpg";
import tagsHu from "./help/tags-hu.jpg";

const examples = {
  source: {en: sourceEn, hu: sourceHu},
  article: {en: pencilEn, hu: pencilHu},
  text: {en: textEn, hu: textHu},
  photo: {en: photoEn, hu: photoHu},
  tags: {en: tagsEn, hu: tagsHu},
};
const placements = {home, news};
const attendeePlacements = {home: attendeeHome, news: attendeeNews};

export default function HelpExample({topic, destination}: {topic: HelpTopic; destination: Destination}) {
  const t = useTranslations("editor.guide");
  const lang = useLocale() === "hu" ? "hu" : "en";
  const [current, select] = useState<keyof typeof placements>(topic === "news" ? "news" : "home");
  if (topic === "home" || topic === "news" || topic === "featured") {
    if (destination==="budapest") return <div className="ed-guide-example">
      {(["home","news"] as const).map(page=><a key={page} target="_blank" rel="noopener noreferrer"
        href={page==="home"?"https://budapest.app/#news":"https://budapest.app/news"}>
        {t("visit",{page:t("attendee.pages."+page)})} ↗</a>)}
    </div>;
    const attendee = destination === "attendeematch";
    const image = (attendee ? attendeePlacements : placements)[current];
    const link = (attendee ? attendeePlacementLinks : placementLinks)[current];
    const prefix = attendee ? "attendee." : "";
    return <figure className="ed-guide-example">
      <div className="ed-guide-switch" role="group" aria-label={t("placements")}>
        {(["home","news"] as const).map(key =>
          <button type="button" key={key} aria-pressed={key === current} onClick={() => select(key)}>{t(prefix + "pages." + key)}</button>)}
      </div>
      <figcaption>{t(prefix + "examples." + current)}</figcaption>
      <img src={image.src} width={image.width} height={image.height} alt={t(prefix + "slots")}/>
      <a href={link} target="_blank" rel="noopener noreferrer">{t("visit", {page: t(prefix + "pages." + current)})} ↗</a>
    </figure>;
  }
  if (!(topic in examples)) return null;
  const image = examples[topic as keyof typeof examples][lang];
  return <figure className="ed-guide-example">
    <figcaption>{t("examples." + topic)}</figcaption>
    <img alt="" src={image.src} width={image.width} height={image.height}/>
  </figure>;
}
