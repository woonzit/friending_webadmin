"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "@/components/StatePanel";
import WaitlistDelivery from "@/components/WaitlistDelivery";
import WaitlistPager from "@/components/WaitlistPager";
import WaitlistMemberMarks from "@/components/WaitlistMemberMarks";
import { adminCall } from "@/lib/adminClient";
import { formatDate } from "@/lib/format";
import { CHANNELS, waitlistAnnouncementRefusal, waitlistMemberName, waitlistData, type Answer, type Campaign, type Channel } from "@/lib/waitlist";
import { useWaitlistRead, type Confirm } from "@/lib/waitlistClient";

function announcementInProgress(area: Answer<"waitlist_area">): boolean {
  return area.announcement?.state === "requested" || area.announcement?.state === "running";
}

function hasPendingCampaign(history: Answer<"waitlist_campaigns">): boolean {
  return history.rows.some(row => row.status === "pending");
}

export default function WaitlistAreaPanel({ areaKey, revision, canWrite, blocked, confirm, resume }: { areaKey: string; revision: number; canWrite: boolean; blocked: boolean; confirm: Confirm; resume: (campaign: Campaign) => void }) {
  const t = useTranslations("waitlist");
  const locale = useLocale();
  const [page, setPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [reload, retry] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [audience, setAudience] = useState("area");
  const [channel, setChannel] = useState<Channel>("push");
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState("");
  const [preview, setPreview] = useState<Answer<"waitlist_message_preview"> | null>(null);
  const [launch, setLaunch] = useState<Answer<"waitlist_announce_preview"> | null>(null);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [edit, setEdit] = useState<"goal_override" | "label_override" | null>(null);
  const [value, setValue] = useState("");
  const [errorText, setErrorText] = useState("");
  const [working, setWorking] = useState(false);
  const active = useRef<AbortController | null>(null);
  const { data, error } = useWaitlistRead("waitlist_area", { area_key: areaKey, page: String(page) }, revision + reload, announcementInProgress);
  const history = useWaitlistRead("waitlist_campaigns", { area_key: areaKey, page: String(historyPage), campaign_id: "" }, revision + reload, hasPendingCampaign);
  function invalidate() {
    active.current?.abort(); setWorking(false); setPreview(null); setErrorText("");
  }
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => { invalidate(); setLaunch(null); setEdit(null); setCampaign(null); }, [revision]);
  useEffect(() => {
    if (!preview) return;
    const timer = window.setTimeout(() => { setPreview(null); setErrorText(t("expired")); }, Math.max(0, preview.expires_at * 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [preview, t]);
  function select(uids: number[]) { invalidate(); setSelected([...new Set(uids)].sort((a,b) => a-b)); setAudience("selected"); }
  async function operation<A extends "waitlist_message_preview" | "waitlist_announce_preview" | "waitlist_open_preview" | "waitlist_campaigns">(action: A, fields: Record<string,string>) {
    active.current?.abort();
    const abort = new AbortController(); active.current = abort; setWorking(true); setErrorText("");
    try {
      const result = await adminCall(action, { area_key: areaKey, ...fields }, abort.signal);
      if (abort.signal.aborted) return null;
      const parsed = result?.success === true ? waitlistData(action, result.data) : null;
      if (!parsed) {
        const code = String(result?.error ?? "");
        setErrorText(t.has("refusal." + code) ? t("refusal." + code) : t("failed"));
      }
      return parsed;
    } finally { if (!abort.signal.aborted) setWorking(false); }
  }
  async function selectReachable() {
    if (!data) return;
    if (data.area.signups > 100) {
      select([...selected, ...data.members.filter(m => m.channels[channel] === "available").map(m => m.uid)].slice(0,100));
      return;
    }
    active.current?.abort();
    const abort = new AbortController(); active.current = abort; setWorking(true);
    const uids: number[] = [];
    try {
      for (let p = 1; p <= Math.ceil(data.area.signups / 25); ++p) {
        const read = p === data.page ? data : waitlistData("waitlist_area", (await adminCall("waitlist_area", { area_key: areaKey, page: String(p) }, abort.signal))?.data);
        if (abort.signal.aborted) return;
        if (!read) { setErrorText(t("failed")); return; }
        uids.push(...read.members.filter(m => m.channels[channel] === "available").map(m => m.uid));
      }
      select(uids);
    } finally { if (!abort.signal.aborted) setWorking(false); }
  }
  if (error) return <ErrorPanel message={t.has("refusal." + error) ? t("refusal." + error) : t("failed")} retry={() => retry(v => v + 1)} />;
  if (!data) return <LoadingPanel />;
  const { area, opening } = data;
  const money = (micro: number) => new Intl.NumberFormat(locale === "hu" ? "hu-HU" : "en-US", { style: "currency", currency: "USD" }).format(micro / 1000000);
  async function reviewOpen() {
    const preview = await operation("waitlist_open_preview", {});
    if (!preview) return;
    const scope = preview.scope.kind === "city" ? t("namedCity", { city: preview.city, region: preview.region })
      : t("namedRadius", { miles: Number(((preview.scope.radius_km ?? 0) / 1.609344).toFixed(1)) });
    const budget = preview.budget;
    const copy = t("researchConfirm", { area: area.label, scope, hours: preview.cadence_hours,
      cap: money(budget.cap_micro_usd), spent: money(budget.spent_micro_usd), reserved: money(budget.reserved_micro_usd),
      remaining: money(budget.remaining_micro_usd), stop: money(budget.research_stop_at_micro_usd), headroom: money(budget.research_remaining_micro_usd) });
    confirm("waitlist_open", { area_key: areaKey, expected_revision: String(preview.revision), scope_token: preview.scope_token }, t("open"), copy);
  }
  const count = audience === "selected" ? selected.length : area.signups;
  function setEditField(field: "label_override" | "goal_override") { setValue(String(area[field] ?? "")); setEdit(field); }
  const eligible = canWrite && !blocked && !working;
  const announceRefusal = waitlistAnnouncementRefusal(area.status === "announced", data.events);
  const launchRefusal = launch && waitlistAnnouncementRefusal(launch.announced, launch.events);
  return <section className="panel wl-detail">
    <div className="wl-area-head"><div><h2>{area.label} <span className={"wl-status " + area.status}>{t("state." + area.status)}</span></h2>
      <p>{t("areaFacts", { count: area.signups, goal: area.goal || "—", date: formatDate(area.first_joined_at, locale) })}</p></div>
      <div className="wl-tools">
        <div><button disabled={!eligible || !!opening.refusal} aria-describedby={!canWrite || opening.refusal ? "wl-open-reason" : undefined}
          onClick={reviewOpen}>{t("open")}</button>
          {!canWrite && <small id="wl-open-reason">{t("writerOnly")}</small>}{canWrite && opening.refusal && <small id="wl-open-reason">{t.has("refusal." + opening.refusal) ? t("refusal." + opening.refusal) : t("failed")}</small>}</div>
        <div><button disabled={!eligible || !!announceRefusal} aria-describedby={!canWrite || announceRefusal ? "wl-announce-reason" : undefined} onClick={async () => {
          const result = await operation("waitlist_announce_preview", {}); if (result) setLaunch(result);
        }}>{t("announce")}</button>
          {!canWrite && <small id="wl-announce-reason">{t("writerOnly")}</small>}{canWrite && announceRefusal && <small id="wl-announce-reason">{t("refusal." + announceRefusal)}</small>}</div>
      </div>
    </div>
    <p>{t("openingHelp")} {data.events.complete ? t("eventCounts", { live: data.events.live, upcoming: data.events.upcoming })
      : data.events.live + data.events.upcoming > 0 && t("eventLowerBound", { n: data.events.live + data.events.upcoming })}</p>
    {launch && <div className="wl-confirm"><strong>{t("launchPreview")}</strong><WaitlistDelivery counts={launch.delivery} />
      {!launch.events.complete && launch.events.live + launch.events.upcoming > 0 && <p>{t("eventLowerBound", { n: launch.events.live + launch.events.upcoming })}</p>}
      <button disabled={!eligible || !!launchRefusal} aria-describedby={launchRefusal ? "wl-launch-reason" : undefined}
        onClick={() => confirm("waitlist_announce", { area_key: areaKey }, t("announce"), t("announceConfirm", { area: area.label }), <>
          {!launch.events.complete && <p>{t("eventLowerBound", { n: launch.events.live + launch.events.upcoming })}</p>}
          <WaitlistDelivery counts={launch.delivery} /></>)}>{t("confirmAnnouncement")}</button>
      {launchRefusal && <small id="wl-launch-reason">{t("refusal." + launchRefusal)}</small>}</div>}
    {data.announcement && <div role="status">{t("announcementState", { state: t("state." + data.announcement.state) })}
      <WaitlistDelivery completed counts={data.announcement.delivery} /></div>}
    {canWrite && <div className="wl-settings"><button disabled={blocked} onClick={() => setEditField("goal_override")}>{t("editGoal")}</button>
      <button disabled={blocked} onClick={() => setEditField("label_override")}>{t("rename")}</button>
      {edit && <form className="wl-inline" onSubmit={e => { e.preventDefault(); confirm("waitlist_area_save",
        { area_key: areaKey, expected_revision: String(area.revision), field: edit, value },
        t(edit === "goal_override" ? "editGoal" : "rename"), value ? t("changeTo", { value }) : t("useDefault")); }}>
        <label>{t(edit === "goal_override" ? "goalOverride" : "labelOverride")}<input type={edit === "goal_override" ? "number" : "text"}
          min="0" max="10000" maxLength={160} value={value} onChange={e => setValue(e.target.value)} placeholder={t("useDefault")} /></label><button>{t("save")}</button>
      </form>}</div>}
    {errorText && <p className="notice notice-error" role="alert">{errorText}</p>}
    <div className="wl-columns"><section><div className="wl-section-head"><h3>{t("members", { n: area.signups })}</h3>
      {canWrite && <button disabled={working} onClick={selectReachable}>{t(area.signups > 100 ? "selectPage" : "selectAll")}</button>}</div>
      {!data.members.length ? <EmptyPanel title={t("noMembers")} /> : <ul className="wl-members">{data.members.map(member =>
        <li key={member.uid}>
          {canWrite && <input aria-label={t("selectMember", { name: waitlistMemberName(member.display_name, t("unnamedMember")) })} type="checkbox" checked={selected.includes(member.uid)}
            disabled={!selected.includes(member.uid) && selected.length >= 100} onChange={e => select(e.target.checked ? [...selected, member.uid] : selected.filter(uid => uid !== member.uid))} />}
          <div className="wl-person"><div className="wl-name"><Link href={"/users/" + member.uid}>{waitlistMemberName(member.display_name, t("unnamedMember"))}</Link>
            <WaitlistMemberMarks verified={member.verified} supporter={member.supporter} /></div>
            <small>{t("joined", { date: formatDate(member.joined_at, locale) })} · {t(member.source)} · {t("lastSeen", { date: formatDate(member.last_seen, locale) })}</small>
            <div className="wl-channels">{CHANNELS.map(c => <span className={member.channels[c] === "available" ? "available" : ""} key={c}
              title={t("state." + member.channels[c])}>{t(c)} · {t("state." + member.channels[c])}</span>)}</div></div>
        </li>)}</ul>}
      <WaitlistPager page={page} more={data.has_more} onPage={setPage} /></section>
      {canWrite && <section className="wl-composer"><h3>{t("message", { n: count })}</h3>
        <label>{t("audience")}<select value={audience} onChange={e => { invalidate(); setAudience(e.target.value); }}>
          <option value="area">{t("wholeArea")}</option><option value="selected">{t("selection", { n: selected.length })}</option></select></label>
        <div className="wl-segment">{CHANNELS.map(c => <button key={c} aria-pressed={channel === c} onClick={() => { invalidate(); setChannel(c); }}>{t(c)}</button>)}</div>
        {channel === "push" && <p className="wl-channel-hint">{t("pushHint")}</p>}{channel === "sms" && <p className="wl-channel-hint">{t("smsHint")}</p>}
        {channel !== "sms" && <label>{t("subject")}<input value={subject} maxLength={channel === "push" ? 80 : 200} onChange={e => { invalidate(); setSubject(e.target.value); }} /></label>}
        <label>{t("body")}<textarea value={body} rows={4} maxLength={channel === "push" ? 1000 : channel === "sms" ? 1600 : 50000} onChange={e => { invalidate(); setBody(e.target.value); }} /></label>
        {area.signups > 100 && <p>{t("overCap")}</p>}
        <button disabled={blocked || working || !body.trim() || (channel !== "sms" && !subject.trim()) || count < 1 || count > 100}
          onClick={async () => { const result = await operation("waitlist_message_preview", { channel, audience, uids: audience === "selected" ? selected.join(",") : "", subject: channel === "sms" ? "" : subject, body }); setPreview(result); }}>{t("preview")}</button>
        {preview && <section className="wl-confirm"><strong>{preview.rendered.subject}</strong>
          {channel === "email" ? <iframe title={t("preview")} sandbox="" srcDoc={preview.rendered.body} /> : <p className="wl-rendered">{preview.rendered.body}</p>}
          <ul>{Object.entries(preview.counts).filter(([,n]) => n > 0).map(([k,n]) => <li key={k}>{t("state." + k)} · {n}</li>)}</ul>
          <small>{t("rate", preview.remaining)}</small>
          <button className="button button-primary" disabled={blocked || working || preview.counts.available === 0 || Date.now() >= preview.expires_at * 1000}
            onClick={() => confirm("waitlist_message_send", { area_key: areaKey, preview_id: preview.preview_id }, t("send", { n: preview.counts.available }),
              t("sendConfirm", { area: area.label, channel: t(channel), count: preview.counts.available }))}>{t("send", { n: preview.counts.available })}</button></section>}
      </section>}
    </div>
    <section className="wl-history"><h3>{t("history")}</h3>
      {history.error ? <ErrorPanel message={t.has("refusal." + history.error) ? t("refusal." + history.error) : t("failed")} retry={() => retry(n => n+1)} /> : !history.data ? <LoadingPanel /> :
        <>{history.data.rows.length ? history.data.rows.map(row => <div key={row.campaign_id}><button className="wl-link" onClick={async () => {
          const result = await operation("waitlist_campaigns", { page: "1", campaign_id: row.campaign_id }); if (result) setCampaign(result.rows[0]);
        }}>{formatDate(row.created_at, locale, true)} · {t(row.channel)}</button> · {row.actor} · {row.reason} · {t("state." + row.status)} · {t("outcomes", row.counts)} {row.resume && canWrite && <button disabled={blocked} onClick={() => resume(row)}>{t("retryCommand")}</button>}
        {canWrite && row.close_at !== null && <button disabled={blocked || Date.now() < row.close_at * 1000}
          onClick={() => confirm("waitlist_campaign_close", { area_key: areaKey, campaign_id: row.campaign_id }, t("closeCampaign"), t("closeCampaignConfirm"))}>{t("closeCampaign")}</button>}
        {row.closure && <small>{t("closedBy", { actor: row.closure.by, reason: row.closure.reason })}</small>}</div>) : <p>{t("noHistory")}</p>}
        <WaitlistPager page={historyPage} more={history.data.has_more} onPage={setHistoryPage} /></>}
      {campaign && <ul>{campaign.results.map(r => <li key={r.uid}><Link href={"/users/" + r.uid}>{waitlistMemberName(r.display_name, t("unnamedMember"))}</Link> · {t("outcome." + r.outcome)} {r.reason && (t.has("state." + r.reason) ? t("state." + r.reason) : t.has("refusal." + r.reason) ? t("refusal." + r.reason) : r.reason)}</li>)}</ul>}
    </section>
  </section>;
}
