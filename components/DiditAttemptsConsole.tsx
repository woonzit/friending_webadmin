"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import PageHeader from "@/components/PageHeader";
import { EmptyPanel, ErrorPanel, LoadingPanel } from "@/components/StatePanel";
import { adminCall } from "@/lib/adminClient";
import { formatDate, formatNumber } from "@/lib/format";
import { DIDIT_ATTEMPT_ACTION, parseDiditList, type DiditAttempt, type DiditFilter, type DiditList } from "@/lib/diditAttempts";

const TABS = ["all", "needs_decision", "in_progress", "didnt_go_through", "verified"] as const;
const FAILED = ["didnt_go_through", "declined", "expired", "start_refused"] as const;

export function DiditAttemptsView({ data, state, loading, error, previous, onState, onRefresh, onPrevious, onNext }: {
  data: DiditList | null; state: DiditFilter; loading: boolean; error: boolean; previous: boolean;
  onState: (state: DiditFilter) => void; onRefresh: () => void; onPrevious: () => void; onNext: () => void;
}) {
  const t = useTranslations("diditAttempts");
  const locale = useLocale();
  const failed = (FAILED as readonly string[]).includes(state);
  const count = (tab: typeof TABS[number]): string => !data ? "—" : formatNumber(tab === "didnt_go_through"
    ? data.counts.declined + data.counts.expired + data.counts.start_refused : data.counts[tab], locale);
  function member(item: DiditAttempt) {
    const name = item.display_name ?? t(item.member_exists ? "unnamed" : "deleted");
    return <><span className="didit-member-name">{item.member_exists ? <Link href={`/users/${item.uid}`}>{name}</Link> : name}</span>
      <span className="table-subline">{t("uid", { uid: item.uid })}</span></>;
  }
  return <div className="didit-attempts">
    <PageHeader eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")} actions={
      <button type="button" className="button button-secondary" disabled={loading} onClick={onRefresh}>{t("refresh")}</button>} />
    <div className="didit-tabs" role="group" aria-label={t("filters")}>
      {TABS.map(tab => <button key={tab} type="button" className={`didit-tab${(failed ? tab === "didnt_go_through" : state === tab) ? " active" : ""}`}
        aria-pressed={failed ? tab === "didnt_go_through" : state === tab} onClick={() => onState(tab)}>
        {t(`tabs.${tab}`)} <span>{count(tab)}</span>
      </button>)}
    </div>
    {failed && <label className="didit-failure-filter">{t("failureFilter")}
      <select value={state} onChange={event => onState(event.target.value as DiditFilter)}>
        {FAILED.map(value => <option key={value} value={value}>{t(`states.${value}`)}</option>)}
      </select>
    </label>}
    {loading ? <LoadingPanel /> : error || !data ? <ErrorPanel message={t("loadError")} retry={onRefresh} /> : <>
      {data.recent_start_refused.count > 0 && <div role="status" className="alert alert-warning didit-notice">
        <strong>{t("startNotice", { count: data.recent_start_refused.count })}</strong>
        <span>{t("startNoticeDetail", { date: formatDate(data.recent_start_refused.latest_at, locale, true) })}</span>
      </div>}
      {data.items.length === 0 ? <EmptyPanel title={t("empty")} copy={t("emptyCopy")} /> :
        <section className="panel didit-table-panel" aria-label={t("title")}>
          <div className="table-wrap"><table className="data-table didit-table">
            <thead><tr>{["member", "started", "reached", "result", "tries", "action"].map(key => <th scope="col" key={key}>{t(`columns.${key}`)}</th>)}</tr></thead>
            <tbody>{data.items.map(item => <tr key={item.attempt_id}>
              <td>{member(item)}</td>
              <td><time dateTime={new Date(item.started_at * 1000).toISOString()}>{formatDate(item.started_at, locale, true)}</time>
                {item.session_number !== null && <span className="table-subline">{t("session", { number: item.session_number })}</span>}</td>
              <td>{item.summary_observed_at === null ? <span className="didit-muted">{t("noSummary")}</span> :
                <ul className="didit-steps">{(["document", "selfie", "face_match"] as const).map(step => <li key={step}>
                  <span>{t(`stepNames.${step}`)}</span><span className={`didit-step step-${item.steps[step] ?? "unknown"}`}>{t(`steps.${item.steps[step] ?? "unknown"}`)}</span>
                </li>)}</ul>}</td>
              <td><span className={`status-badge ${item.state === "verified" ? "status-accepted" : item.state === "declined" ? "status-denied" : "status-pending"}`}>{t(`states.${item.state}`)}</span>
                {item.reason !== null && <p className="didit-reason">{t(`reasons.${item.reason}`)}</p>}
                {(item.state === "verified" || item.state === "declined") && item.decided_by !== null && <span className="table-subline">{t(`decidedBy.${item.decided_by}`)}</span>}
                {item.state === "expired" && <p className="didit-reason">{t("expiredCopy")}</p>}
                {item.state === "start_refused" && <p className="didit-reason">{t("refusedCopy")}</p>}
              </td>
              <td>{item.declines_this_month === null ? "—" : item.decline_limit_applies
                ? t("declineCount", { count: item.declines_this_month, limit: item.decline_limit })
                : t("declinesOnly", { count: item.declines_this_month })}
                {item.decline_limit_applies && (item.declines_this_month ?? 0) >= item.decline_limit && <span className="table-subline">{t("limitReached")}</span>}</td>
              <td><div className="didit-actions">
                {item.didit_url !== null && <a className="button button-secondary button-small" href={item.didit_url} target="_blank" rel="noopener noreferrer">{t("openDidit")}</a>}
                {data.can_grant && item.member_exists && item.state === "needs_decision" && <Link className="button button-primary button-small" href={`/users/${item.uid}#admin-granted-verification`}>{t("letIn")}</Link>}
                {item.didit_url === null && <span className="didit-muted">{t("linkUnavailable")}</span>}
              </div></td>
            </tr>)}</tbody>
          </table></div>
        </section>}
      <div className="didit-footer"><p>{t("countNote")} {t("monthNote")}</p>
        <div className="didit-pagination"><button type="button" className="button button-secondary button-small" disabled={!previous} onClick={onPrevious}>{t("previous")}</button>
          <button type="button" className="button button-secondary button-small" disabled={data.next_cursor === null} onClick={onNext}>{t("next")}</button></div>
      </div>
    </>}
  </div>;
}

export default function DiditAttemptsConsole() {
  const [state, setState] = useState<DiditFilter>("all");
  const [cursors, setCursors] = useState<string[]>([""]);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<DiditList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const cursor = cursors[cursors.length - 1];
  useEffect(() => {
    const controller = new AbortController();
    setData(null); setLoading(true); setError(false);
    const request = { contract_version: 1 as const, state, limit: 25, cursor };
    void adminCall(DIDIT_ATTEMPT_ACTION, { state, limit: 25, cursor }, controller.signal).then(response => {
      if (controller.signal.aborted) return;
      const parsed = response?.success === true && response.status_code === 200 ? parseDiditList(response.data, request) : null;
      setData(parsed); setError(parsed === null); setLoading(false);
    });
    return () => controller.abort();
  }, [state, cursor, revision]);
  return <DiditAttemptsView data={data} state={state} loading={loading} error={error} previous={cursors.length > 1}
    onState={next => { setData(null); setLoading(true); setCursors([""]); setState(next); setRevision(value => value + 1); }}
    onRefresh={() => { setCursors([""]); setRevision(value => value + 1); }}
    onPrevious={() => setCursors(value => value.slice(0, -1))}
    onNext={() => { if (data?.next_cursor) setCursors(value => [...value, data.next_cursor as string]); }} />;
}
