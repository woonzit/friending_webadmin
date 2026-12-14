"use client";

import {useTranslations} from "next-intl";
import {destinationDomains,destinations,type Destination} from "@/lib/editorWire";
import {Help} from "./Help";
import {Icon} from "./Controls";

type Props={value:Destination; change:(value:Destination)=>void; disabled:boolean; creating?:boolean};

export function DestinationPicker({value,change,disabled,creating}:Props) {
  const t=useTranslations("editor");
  if (value==="budapest") return <ArticleDestination value={value}/>;
  const label=creating?t("destination"):t("website");
  return <div className="ed-destination">
    <div className="ed-pair">{label}<Help topic="destination"/></div>
    <div className="ed-destinations" role="group" aria-label={label}>
      {destinations.map(site=><button type="button" key={site} disabled={disabled}
        aria-pressed={site===value} onClick={()=>change(site)}>
        <span aria-hidden="true">{site===value && <Icon name="check"/>}</span>
        {destinationDomains[site]}
      </button>)}
    </div>
  </div>;
}

export function ArticleDestination({value}:{value:Destination}) {
  const t=useTranslations("editor");
  return <div className="ed-target">
    <span>{t("website")}</span><strong>{destinationDomains[value]}</strong><Help topic="destination"/>
  </div>;
}
