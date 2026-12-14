"use client";

import {useState} from "react";
import {useLocale, useTranslations} from "next-intl";
import {placementLinks, type HelpTopic} from "@/lib/editorHelp";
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

export default function HelpExample({topic}: {topic: HelpTopic}) {
  const t = useTranslations("editor.guide");
  const lang = useLocale() === "hu" ? "hu" : "en";
  const [current, select] = useState<keyof typeof placements>(topic === "news" ? "news" : "home");
  if (topic === "home" || topic === "news" || topic === "featured") {
    const image = placements[current];
    return <figure className="ed-guide-example">
      <div className="ed-guide-switch" role="group" aria-label={t("placements")}>
        {(["home","news"] as const).map(key =>
          <button type="button" key={key} aria-pressed={key === current} onClick={() => select(key)}>{t("pages." + key)}</button>)}
      </div>
      <figcaption>{t("examples." + current)}</figcaption>
      <img src={image.src} width={image.width} height={image.height} alt={t("slots")}/>
      <a href={placementLinks[current]} target="_blank" rel="noopener noreferrer">{t("visit", {page: t("pages." + current)})} ↗</a>
    </figure>;
  }
  if (!(topic in examples)) return null;
  const image = examples[topic as keyof typeof examples][lang];
  return <figure className="ed-guide-example">
    <figcaption>{t("examples." + topic)}</figcaption>
    <img alt="" src={image.src} width={image.width} height={image.height}/>
  </figure>;
}
