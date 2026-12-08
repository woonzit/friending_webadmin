"use client";

import React, { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { adminCall } from "@/lib/adminClient";
import { createAdminIdempotencyKey } from "@/lib/datesAdmin";
import { datesCommandOutcome } from "@/lib/datesExternalAdmin";
import { TRAVEL_GATE_KEY, TRAVEL_GATE_METRICS, travelGateCommand, travelGateReceipt, type TravelGateCommand, type TravelGateRead } from "@/lib/datesTravelGate";

type Ready = Extract<TravelGateRead, { status: "ready" }>;
type Props = { read: TravelGateRead; operator: string; reload: () => Promise<void>; saved: () => void };
function pendingCommand(storageKey: string, revision: number): TravelGateCommand | null {
  try {
    const command = travelGateCommand(JSON.parse(sessionStorage.getItem(storageKey) || "null"));
    return command?.expected_revision === revision ? command : null;
  } catch { return null; }
}

function TravelGateEditor({ read, operator, reload, saved }: Omit<Props, "read"> & { read: Ready }) {
  const t = useTranslations("datesAdmin.configuration.travelGate");
  const shared = useTranslations("datesAdmin.configuration");
  const common = useTranslations("common");
  const outcomeText = useTranslations("datesAdmin.commandOutcome");
  const number = new Intl.NumberFormat(useLocale());
  const { block } = read;
  const storageKey = `dates.travel-gate.pending.${operator}`;
  const [pending, setPending] = useState(() => pendingCommand(storageKey, block.revision));
  const [enabled, setEnabled] = useState(pending?.value ?? block.enabled);
  const [reason, setReason] = useState(pending?.reason ?? "");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const changed = enabled !== block.enabled && reason.trim().length >= 3;
  const inputLocked = !block.can_write || busy || pending !== null;

  function keep(command: TravelGateCommand | null) {
    setPending(command);
    try {
      if (command) sessionStorage.setItem(storageKey, JSON.stringify(command));
      else sessionStorage.removeItem(storageKey);
    } catch { /* The component still retains the same command for a retry. */ }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!block.can_write || busy || (!pending && !changed)) return;
    const command = pending ?? travelGateCommand({ key: TRAVEL_GATE_KEY, value: enabled, expected_revision: block.revision,
      reason, idempotency_key: createAdminIdempotencyKey("travel-gate") });
    if (!command) return;
    setBusy(true);
    keep(command);
    try {
      const response = await adminCall("dates_configuration_save", command);
      const outcome = datesCommandOutcome(response, travelGateReceipt(response, command), pending ? "kept" : "fresh");
      if (outcome.kind === "uncertain") {
        setFeedback(outcomeText(outcome.error ? "unknownAnswered" : "unknown", { error: outcome.error ?? "" }));
      } else {
        keep(null);
        if (outcome.kind === "refused") setFeedback(shared("operationFailed", { error: outcome.error }));
        else { setFeedback(null); saved(); }
        await reload();
      }
    } catch {
      setFeedback(outcomeText("unknown"));
    } finally { setBusy(false); }
  }
  return <form className="travel-gate-form" onSubmit={submit}>
    <div className="travel-gate-heading"><h2 id="travel-gate-title">{t("title")}</h2>
      <button type="button" className="travel-gate-toggle" role="switch" aria-checked={enabled} aria-labelledby="travel-gate-title"
        disabled={inputLocked} onClick={() => setEnabled(!enabled)}><span className="travel-gate-track" aria-hidden="true" />
        <span>{shared(enabled ? "plusLock.on" : "plusLock.off")}</span></button></div>
    <p>{t("copy")}</p>
    <dl className="travel-gate-counts">{TRAVEL_GATE_METRICS.map(key => <div key={key}>
      <dt>{t(`counts.${key}.title`)}</dt><dd>{number.format(block.counts[key])}</dd><dd>{t(`counts.${key}.hint`)}</dd></div>)}</dl>
    {block.can_write ? <div className="travel-gate-actions"><label className="field" htmlFor="travel-gate-reason"><span>{t("reason")}</span>
      <input id="travel-gate-reason" value={reason} onChange={(event) => setReason(event.target.value)} minLength={3} maxLength={1000}
        required placeholder={t("reasonHint")} disabled={inputLocked} /></label>
      <button type="submit" className="button button-primary" disabled={busy || (!pending && !changed)}>
        {busy ? common("saving") : pending ? t("retry") : common("save")}</button></div> : <p>{t("readOnly")}</p>}
    {(feedback || (pending && !busy)) && <p className="alert alert-info" role="status">{feedback || outcomeText("unknown")}</p>}
    <p className="field-hint">{t("rollout")}</p>
  </form>;
}

export default function DatesTravelGateCard(props: Props) {
  const t = useTranslations("datesAdmin.configuration.travelGate");
  if (props.read.status === "absent") return null;
  return <section className="panel dates-section travel-gate-card" aria-labelledby="travel-gate-title">
    {props.read.status === "ready" ? <TravelGateEditor key={`${props.operator}:${props.read.block.revision}`} {...props} read={props.read} />
      : <><h2 id="travel-gate-title">{t("title")}</h2><p className="alert alert-error" role="status">{t("unreadable")}</p></>}
  </section>;
}
