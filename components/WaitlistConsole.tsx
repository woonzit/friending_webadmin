"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import ConfirmDialog from "@/components/ConfirmDialog";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "@/components/StatePanel";
import WaitlistPager from "@/components/WaitlistPager";
import WaitlistAreaPanel from "@/components/WaitlistAreaPanel";
import { adminCall } from "@/lib/adminClient";
import { ADMIN_REQUEST_HEADER, ADMIN_REQUEST_HEADER_VALUE, DEFAULT_ADMIN_REQUEST_TIMEOUT_MS } from "@/lib/requestGuard";
import { CHANNELS, STATUSES, waitlistMemberName, waitlistData, type Area, type Campaign } from "@/lib/waitlist";
import { pendingTarget, readPending, savePending, useWaitlistRead, type Confirm, type Fields, type Mutation, type Pending } from "@/lib/waitlistClient";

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
  const [dialog, setDialog] = useState<{ action: Mutation; fields: Fields; title: string; copy: string; detail?: ReactNode } | null>(null);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);
  const [notice, setNotice] = useState("");
  const [sent, setSent] = useState<Campaign | null>(null);
  const { data, error } = useWaitlistRead("waitlist_areas", filters, revision);
  const hasFilters = Boolean(filters.q || filters.country || filters.status);
  const active = data?.rows.find(r => r.area_key === picked) ?? data?.rows[0];
  const blocked = (target: string) => busy || pending.some(command => pendingTarget(command) === target);
  const reload = () => refresh(v => v + 1);
  useEffect(() => { setPending(readPending(operator)); }, [operator]);
  useEffect(() => { if (data) setDefaultGoal(String(data.settings.goal_default)); }, [data]);
  function filter(key: keyof typeof filters, value: string) {
    setFilters(f => ({ ...f, page: "1", [key]: value }));
    setPicked("");
  }
  const confirm: Confirm = (action, fields, title, copy, detail) => {
    if (blocked(pendingTarget({ fields }))) return;
    setReason(""); setNotice(""); setDialog({ action, fields, title, copy, detail });
  };
  function remember(command: Pending, add: boolean) {
    const commands = readPending(operator).filter(item => item.fields.request_id !== command.fields.request_id);
    if (add) commands.push(command);
    if (!savePending(commands)) { setNotice(t("storageError")); return false; }
    setPending(commands);
    return true;
  }
  function budgetLine(budget: { cap_micro_usd: number; remaining_micro_usd: number; research_remaining_micro_usd: number }) {
    const money = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(n / 1000000);
    return t("openedBudget", { cap: money(budget.cap_micro_usd), remaining: money(budget.remaining_micro_usd), headroom: money(budget.research_remaining_micro_usd) });
  }
  async function checkStatus(command: Pending) {
    if (inflight.current) return;
    const pastTimeout = Date.now() - command.sentAt >= DEFAULT_ADMIN_REQUEST_TIMEOUT_MS;
    inflight.current = true; setBusy(true);
    try {
      const reply = await adminCall("waitlist_command_status", { operation: command.action, request_id: command.fields.request_id });
      const receipt = reply?.success && waitlistData("waitlist_command_status", reply.data);
      if (!receipt) { setNotice(t("statusFailed")); return; }
      if (receipt.state === "pending") { setNotice(t("statusPending")); return; }
      if (receipt.state === "absent" && !pastTimeout) { setNotice(t("statusNotRecordedYet")); return; }
      if (remember(command, false)) {
        setNotice(receipt.budget ? budgetLine(receipt.budget) : t(receipt.state === "absent" ? "statusAbsent" : "statusCreated"));
        reload();
      }
    } finally { inflight.current = false; setBusy(false); }
  }
  async function submit(input: Omit<Pending, "sentAt">) {
    const command = { ...input, sentAt: Date.now() };
    if (inflight.current || !remember(command, true)) return;
    inflight.current = true; setBusy(true); setDialog(null); setNotice("");
    try {
      const reply = await adminCall(command.action, command.fields);
      const result = reply?.success === true ? waitlistData(command.action, reply.data) : null;
      if (result) {
        const campaign = command.action === "waitlist_message_send" ? waitlistData("waitlist_message_send", reply?.data) : null;
        const opened = command.action === "waitlist_open" ? waitlistData("waitlist_open", reply?.data) : null;
        setSent(campaign); setNotice(opened ? budgetLine(opened.budget) : t(campaign ? "campaignSaved" : "saved")); reload();
      } else {
        const code = String(reply?.error ?? "");
        const status = Number(reply?.status_code);
        if (!(status >= 400 && status < 500) || ["dates-admin-command-in-progress", "outbound-message-request-in-progress"].includes(code)) {
          setNotice(t("unknown")); return;
        }
        setNotice(t.has("refusal." + code) ? t("refusal." + code) : t("refused", { code }));
        reload();
      }
      remember(command, false);
    } finally { inflight.current = false; setBusy(false); }
  }
  async function exportCsv() {
    setNotice("");
    try {
      const response = await fetch("/api/admin/waitlist-export", { method: "POST",
        headers: { "Content-Type": "application/json", [ADMIN_REQUEST_HEADER]: ADMIN_REQUEST_HEADER_VALUE },
        body: JSON.stringify(filters), cache: "no-store" });
      if (!response.ok) {
        const refused = await response.json().catch(() => null);
        const code = typeof refused?.error === "string" ? refused.error : "";
        setNotice(code && t.has("refusal." + code) ? t("refusal." + code) : t("exportFailed"));
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a"); a.href = url; a.download = "waiting-list.csv"; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (response.headers.get("X-Waitlist-Truncated") === "1") setNotice(t("exportTruncated"));
    } catch { setNotice(t("exportFailed")); }
  }
  function select(row: Area) { setPicked(row.area_key); setSent(null); }
  const filterForm = <form className="wl-filters" onSubmit={e => { e.preventDefault(); setFilters(f => ({ ...f, q: search.trim(), country, page: "1" })); setPicked(""); }}>
          <label>{t("search")}<input type="search" value={search} maxLength={100} onChange={e => setSearch(e.target.value)} placeholder={t("areaName")} /></label>
          <label>{t("country")}<input aria-label={t("country")} placeholder={t("countryHint")} value={country} maxLength={2} pattern="([A-Z]{2})?"
            onChange={e => setCountry(e.target.value.toUpperCase())} /></label>
          <label>{t("status")}<select value={filters.status} onChange={e => filter("status", e.target.value)}><option value="">{t("all")}</option>
            {STATUSES.map(s => <option key={s} value={s}>{t("state." + s)}</option>)}</select></label>
          <label>{t("sort")}<select value={filters.sort} onChange={e => filter("sort", e.target.value)}>
            {["signups","recent","name"].map(s => <option key={s} value={s}>{t(s)}</option>)}</select></label>
          <button>{t("apply")}</button>
        </form>;
  return <div className="wl-console">
    <header className="wl-header"><div><h1>{t("title")}</h1><p>{t("subtitle")}</p></div>
      {data?.can_write && <button className="button button-secondary" onClick={exportCsv}>{t("export")}</button>}</header>
    {notice && <p className="notice" role="status">{notice}</p>}
    {pending.map(command => <div key={command.fields.request_id} className="notice notice-error" role="status">{t("pending")}{" "}
      <strong>{data?.rows.find(row => row.area_key === command.fields.area_key)?.label || t(command.fields.key === "dates_waitlist_goal_default" ? "defaultGoal" : command.fields.key ? "switch" : "area")}</strong>{" "}
      <button disabled={busy} onClick={() => checkStatus(command)}>{t("checkStatus")}</button>{" "}
      <button disabled={busy} onClick={() => submit(command)}>{t("retryCommand")}</button></div>)}
    {sent && data?.can_write && <div className="notice" role="status"><strong>{t(sent.counts.failed || sent.counts.skipped ? "partial" : "completed")}</strong>{" · "}
      {t("outcomes", sent.counts)}<details><summary>{t("results")}</summary>{sent.results.map(r =>
        <div key={r.uid}><a href={"/users/" + r.uid}>{waitlistMemberName(r.display_name, t("unnamedMember"))}</a> · {t("outcome." + r.outcome)} {r.reason && " · "}{r.reason && (t.has("refusal." + r.reason) ? t("refusal." + r.reason) : t.has("state." + r.reason) ? t("state." + r.reason) : r.reason)}</div>)}</details></div>}
    {error ? <>{filterForm}<ErrorPanel message={t.has("refusal." + error) ? t("refusal." + error) : t("failed")} retry={reload} /></> : !data ? <LoadingPanel /> : <>
      {data.totals_scope === "location" && <p className="notice">{t("totalsLocation")}</p>}
      <section className="wl-stats" aria-label={t("overview")}>{(["signups","areas","goal_reached"] as const).map(k =>
        <div key={k}><span>{t(k)}</span><strong>{data.totals[k]}</strong></div>)}
        <div><span>{t("reach")}</span><section className="wl-reach">{CHANNELS.map(c => <span key={c}>{t(c)} <b>{data.totals[c]}</b></span>)}</section></div></section>
      <section className="panel wl-settings wl-app-settings">
        <div className="wl-switch-control"><strong id="wl-switch-label">{t("switch")}</strong>
          <button type="button" className="wl-switch" role="switch" aria-checked={data.settings.enabled} aria-labelledby="wl-switch-label"
            disabled={!data.can_write || blocked("dates_waitlist")} title={!data.can_write ? t("writerOnly") : undefined} onClick={() => confirm("waitlist_setting_save",
              { key: "dates_waitlist", value: data.settings.enabled ? "0" : "1", expected_revision: String(data.settings.switch_revision) },
              t("switch"), t(data.settings.enabled ? "disableConfirm" : "enableConfirm"))}>
            <span className="wl-switch-track" aria-hidden="true" />{t(data.settings.enabled ? "on" : "off")}</button></div>
        <div className="wl-goal-control"><label>{t("defaultGoal")} <input type="number" min="0" max="10000" value={defaultGoal} disabled={!data.can_write || blocked("dates_waitlist_goal_default")} title={!data.can_write ? t("writerOnly") : undefined}
          onChange={e => setDefaultGoal(e.target.value)} /></label>
        {data.can_write && <button disabled={blocked("dates_waitlist_goal_default") || !/^(0|[1-9][0-9]{0,4})$/.test(defaultGoal) || +defaultGoal > 10000 || +defaultGoal === data.settings.goal_default}
          onClick={() => confirm("waitlist_setting_save", { key: "dates_waitlist_goal_default", value: defaultGoal, expected_revision: String(data.settings.goal_revision) }, t("defaultGoal"), t("goalConfirm", { goal: defaultGoal }))}>{t("save")}</button>}</div>
        {!data.can_write && <small>{t("writerOnly")}</small>}
      </section>
      <section className="panel wl-list">
        {filterForm}
        {!data.rows.length ? <EmptyPanel title={t(hasFilters || data.totals.areas ? "noMatches" : "empty")} copy={t(hasFilters || data.totals.areas ? "noMatchesHelp" : "emptyHelp")} />
          : <div className="wl-scroll"><table><thead><tr>{["area","signups","recent","goal","reach","nearest","status"].map(k => <th key={k}>{t(k)}</th>)}</tr></thead>
          <tbody>{data.rows.map(r => <tr key={r.area_key} className={r.area_key === active?.area_key ? "wl-selected" : ""}>
            <td><button className="wl-link" onClick={() => select(r)} aria-pressed={r.area_key === active?.area_key}>{r.label}</button><small>{r.country_code ? countries.of(r.country_code) : r.country}</small></td>
            <td><b>{r.signups}</b></td><td>{r.last_7_days ? "+" + r.last_7_days : "0"}</td><td>{r.goal > 0 ? <>{r.signups} / {r.goal}<progress value={r.signups} max={r.goal} /></> : "—"}</td>
            <td className="wl-nowrap">{CHANNELS.map(c => <small key={c}>{t(c)} {r.reach[c]}</small>)}</td>
            <td>{r.nearest ? <>{r.nearest.label}<small>{t("miles", { n: r.nearest.miles })}</small></> : t("noneNear")}</td>
            <td><span className={"wl-status " + r.status}>{t("state." + r.status)}</span></td></tr>)}</tbody></table></div>}
        <WaitlistPager page={data.page} more={data.has_more} onPage={p => filter("page", String(p))} />
      </section>
      {active && <WaitlistAreaPanel key={active.area_key + ":" + data.can_write} areaKey={active.area_key} revision={revision} canWrite={data.can_write} blocked={blocked(active.area_key)} confirm={confirm}
        resume={row => { if (!blocked(active.area_key) && row.resume) void submit({ operator, action: "waitlist_message_send", fields: {
          area_key: active.area_key, reason: row.reason, ...row.resume } }); }} />}
    </>}
    {dialog && <ConfirmDialog title={dialog.title} copy={dialog.copy} tone="primary" confirmLabel={t("confirm")} confirmDisabled={reason.trim().length < 3}
      onCancel={() => setDialog(null)} onConfirm={() => submit({ operator, action: dialog.action, fields: { ...dialog.fields, reason: reason.trim(), request_id: crypto.randomUUID() } })}>
      {dialog.detail}
      <label className="wl-field">{t("reason")}<textarea value={reason} onChange={e => setReason(e.target.value)} maxLength={500} /></label>
    </ConfirmDialog>}
  </div>;
}
