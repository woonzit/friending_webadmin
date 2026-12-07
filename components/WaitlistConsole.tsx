"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import ConfirmDialog from "@/components/ConfirmDialog";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "@/components/StatePanel";
import WaitlistPager from "@/components/WaitlistPager";
import WaitlistAreaPanel from "@/components/WaitlistAreaPanel";
import { adminCall } from "@/lib/adminClient";
import { ADMIN_REQUEST_HEADER, ADMIN_REQUEST_HEADER_VALUE } from "@/lib/requestGuard";
import { CHANNELS, STATUSES, waitlistData, type Area, type Campaign } from "@/lib/waitlist";
import { readPending, savePending, useWaitlistRead, type Confirm, type Fields, type Mutation, type Pending } from "@/lib/waitlistClient";

export default function WaitlistConsole({ operator }: { operator: string }) {
  const t = useTranslations("waitlist");
  const locale = useLocale();
  const countries = useMemo(() => new Intl.DisplayNames([locale], { type: "region" }), [locale]);
  const [revision, refresh] = useState(0);
  const [filters, setFilters] = useState({ q: "", country: "", status: "", sort: "signups", page: "1" });
  const [search, setSearch] = useState("");
  const [country, setCountry] = useState("");
  const [picked, setPicked] = useState("");
  const [defaultGoal, setDefaultGoal] = useState("");
  const [dialog, setDialog] = useState<{ action: Mutation; fields: Fields; title: string; copy: string } | null>(null);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);
  const [notice, setNotice] = useState("");
  const [sent, setSent] = useState<Campaign | null>(null);
  const { data, error } = useWaitlistRead("waitlist_areas", filters, revision);
  const active = data?.rows.find(r => r.area_key === picked) ?? data?.rows[0];
  const locked = busy || !!pending;
  const reload = () => refresh(v => v + 1);
  useEffect(() => { setPending(readPending(operator) ?? null); }, [operator]);
  useEffect(() => { if (data) setDefaultGoal(String(data.settings.goal_default)); }, [data]);
  function filter(key: keyof typeof filters, value: string) {
    setFilters(f => ({ ...f, page: "1", [key]: value }));
    setPicked("");
  }
  const confirm: Confirm = (action, fields, title, copy) => {
    if (locked) return;
    setReason(""); setNotice(""); setDialog({ action, fields, title, copy });
  };
  async function submit(command: Pending) {
    if (inflight.current) return;
    if (!savePending(command)) { setNotice(t("storageError")); return; }
    inflight.current = true;
    setPending(command); setBusy(true); setDialog(null); setNotice("");
    try {
      const reply = await adminCall(command.action, command.fields);
      const result = reply?.success === true ? waitlistData(command.action, reply.data) : null;
      if (result) {
        const campaign = command.action === "waitlist_message_send" ? waitlistData("waitlist_message_send", reply?.data) : null;
        setSent(campaign); setNotice(t(campaign ? "campaignSaved" : "saved")); reload();
      } else {
        const code = String(reply?.error ?? "");
        const status = Number(reply?.status_code);
        if (!(status >= 400 && status < 500) || ["waitlist-campaign-busy", "dates-admin-command-in-progress", "outbound-message-request-in-progress"].includes(code)) {
          setNotice(t("unknown")); return;
        }
        setNotice(t.has("refusal." + code) ? t("refusal." + code) : t("refused", { code }));
        reload();
      }
      savePending(null); setPending(null);
    } finally { inflight.current = false; setBusy(false); }
  }
  async function exportCsv() {
    setNotice("");
    try {
      const response = await fetch("/api/admin/waitlist-export", { method: "POST",
        headers: { "Content-Type": "application/json", [ADMIN_REQUEST_HEADER]: ADMIN_REQUEST_HEADER_VALUE },
        body: JSON.stringify(filters), cache: "no-store" });
      if (!response.ok) throw new Error();
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a"); a.href = url; a.download = "waiting-list.csv"; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (response.headers.get("X-Waitlist-Truncated") === "1") setNotice(t("exportTruncated"));
    } catch { setNotice(t("exportFailed")); }
  }
  function select(row: Area) { setPicked(row.area_key); setSent(null); }
  return <div className="wl-console">
    <header className="wl-header"><div><h1>{t("title")}</h1><p>{t("subtitle")}</p></div>
      {data?.can_write && <button className="button button-secondary" onClick={exportCsv}>{t("export")}</button>}</header>
    {notice && <p className="notice" role="status">{notice}</p>}
    {pending && <div className="notice notice-error" role="status">{t("pending")} <button disabled={busy} onClick={() => submit(pending)}>{t("retryCommand")}</button></div>}
    {sent && <div className="notice" role="status"><strong>{t(sent.counts.failed || sent.counts.skipped ? "partial" : "completed")}</strong>{" · "}
      {t("outcomes", sent.counts)}<details><summary>{t("results")}</summary>{sent.results.map(r =>
        <div key={r.uid}><a href={"/users/" + r.uid}>{r.display_name || t("unnamedMember")}</a> · {t("outcome." + r.outcome)} {r.reason && " · "}{r.reason && (t.has("refusal." + r.reason) ? t("refusal." + r.reason) : t.has("state." + r.reason) ? t("state." + r.reason) : r.reason)}</div>)}</details></div>}
    {error ? <ErrorPanel message={t("failed")} retry={reload} /> : !data ? <LoadingPanel /> : <>
      <section className="wl-stats" aria-label={t("overview")}>{(["signups","areas","goal_reached"] as const).map(k =>
        <div key={k}><span>{t(k)}</span><strong>{data.totals[k]}</strong></div>)}
        <div><span>{t("reach")}</span><section className="wl-reach">{CHANNELS.map(c => <span key={c}>{t(c)} <b>{data.totals[c]}</b></span>)}</section></div></section>
      <section className="panel wl-settings wl-app-settings">
        <div className="wl-switch-control"><strong id="wl-switch-label">{t("switch")}</strong>
          <button type="button" className="wl-switch" role="switch" aria-checked={data.settings.enabled} aria-labelledby="wl-switch-label"
            disabled={!data.can_write || locked} onClick={() => confirm("waitlist_setting_save",
              { key: "dates_waitlist", value: data.settings.enabled ? "0" : "1", expected_revision: String(data.settings.switch_revision) },
              t("switch"), t(data.settings.enabled ? "disableConfirm" : "enableConfirm"))}>
            <span className="wl-switch-track" aria-hidden="true" />{t(data.settings.enabled ? "on" : "off")}</button></div>
        <div className="wl-goal-control"><label>{t("defaultGoal")} <input type="number" min="0" max="10000" value={defaultGoal} disabled={!data.can_write || locked}
          onChange={e => setDefaultGoal(e.target.value)} /></label>
        {data.can_write && <button disabled={locked || !/^(0|[1-9][0-9]{0,4})$/.test(defaultGoal) || +defaultGoal > 10000 || +defaultGoal === data.settings.goal_default}
          onClick={() => confirm("waitlist_setting_save", { key: "dates_waitlist_goal_default", value: defaultGoal, expected_revision: String(data.settings.goal_revision) }, t("defaultGoal"), t("goalConfirm", { goal: defaultGoal }))}>{t("save")}</button>}</div>
      </section>
      <section className="panel wl-list">
        <form className="wl-filters" onSubmit={e => { e.preventDefault(); setFilters(f => ({ ...f, q: search.trim(), country, page: "1" })); setPicked(""); }}>
          <label>{t("search")}<input type="search" value={search} maxLength={100} onChange={e => setSearch(e.target.value)} placeholder={t("areaName")} /></label>
          <label>{t("country")}<input aria-label={t("country")} placeholder={t("countryHint")} value={country} maxLength={2} pattern="([A-Z]{2})?"
            onChange={e => setCountry(e.target.value.toUpperCase())} /></label>
          <label>{t("status")}<select value={filters.status} onChange={e => filter("status", e.target.value)}><option value="">{t("all")}</option>
            {STATUSES.map(s => <option key={s} value={s}>{t("state." + s)}</option>)}</select></label>
          <label>{t("sort")}<select value={filters.sort} onChange={e => filter("sort", e.target.value)}>
            {["signups","recent","name"].map(s => <option key={s} value={s}>{t(s)}</option>)}</select></label>
          <button>{t("apply")}</button>
        </form>
        {!data.rows.length ? <EmptyPanel title={t(data.totals.areas ? "noMatches" : "empty")} copy={t(data.totals.areas ? "noMatchesHelp" : "emptyHelp")} />
          : <div className="wl-scroll"><table><thead><tr>{["area","signups","recent","goal","reach","nearest","status"].map(k => <th key={k}>{t(k)}</th>)}</tr></thead>
          <tbody>{data.rows.map(r => <tr key={r.area_key} className={r.area_key === active?.area_key ? "wl-selected" : ""}>
            <td><button className="wl-link" onClick={() => select(r)} aria-pressed={r.area_key === active?.area_key}>{r.label}</button><small>{r.country_code ? countries.of(r.country_code) : r.country}</small></td>
            <td><b>{r.signups}</b></td><td>{r.last_7_days ? "+" + r.last_7_days : "0"}</td><td>{r.goal > 0 ? <>{r.signups} / {r.goal}<progress value={r.signups} max={r.goal} /></> : "—"}</td>
            <td className="wl-nowrap">{CHANNELS.map(c => <small key={c}>{t(c)} {r.reach[c]}</small>)}</td>
            <td>{r.nearest ? <>{r.nearest.label}<small>{t("miles", { n: r.nearest.miles })}</small></> : t("noneNear")}</td>
            <td><span className={"wl-status " + r.status}>{t("state." + r.status)}</span></td></tr>)}</tbody></table></div>}
        <WaitlistPager page={data.page} more={data.has_more} onPage={p => filter("page", String(p))} />
      </section>
      {active && <WaitlistAreaPanel key={active.area_key} areaKey={active.area_key} revision={revision} canWrite={data.can_write && !locked} confirm={confirm}
        resume={row => { if (!locked && row.resume) void submit({ operator, action: "waitlist_message_send", fields: {
          area_key: active.area_key, reason: row.reason, ...row.resume } }); }} />}
    </>}
    {dialog && <ConfirmDialog title={dialog.title} copy={dialog.copy} tone="primary" confirmLabel={t("confirm")} confirmDisabled={reason.trim().length < 3}
      onCancel={() => setDialog(null)} onConfirm={() => submit({ operator, action: dialog.action, fields: { ...dialog.fields, reason: reason.trim(), request_id: crypto.randomUUID() } })}>
      <label className="wl-field">{t("reason")}<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={500} /></label>
    </ConfirmDialog>}
  </div>;
}
