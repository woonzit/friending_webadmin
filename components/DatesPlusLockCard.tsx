"use client";

// The default import keeps the component renderable where JSX compiles to React.createElement (the test runner).
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { adminCall } from "@/lib/adminClient";
import { authPolicyVocabularyResponse, localizedAuthPolicyStorefronts, type AuthPolicyVocabulary } from "@/lib/authPolicyConfiguration";
import { createAdminIdempotencyKey } from "@/lib/datesAdmin";
import { PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, plusLockSummary, type PlusLockAuthority, type PlusLockRead, type PlusLockSummaryLine } from "@/lib/datesPlusLock";
import {
  PLUS_LOCK_CHOICES, PLUS_LOCK_EDITOR_INITIAL, PLUS_LOCK_REASON_MAX, PLUS_LOCK_REASON_MIN, plusLockEdited, plusLockEditorReducer, plusLockHold, plusLockReadBlock,
  plusLockReadFirst, plusLockSaveBlock, plusLockSaveQueue, plusLockTypedDays, plusLockUnconfirmed, plusLockWithNewRow,
  type PlusLockChoice, type PlusLockDraft, type PlusLockEditorAction, type PlusLockEditorState, type PlusLockRow,
} from "@/lib/datesPlusLockEditor";

/** Core's country vocabulary (the countries a row may name): being read, not readable, or here. */
type Vocabulary = { status: "loading" } | { status: "error" } | { status: "ready"; vocabulary: AuthPolicyVocabulary };
/** What the operator is told when nothing more was sent (the editor's `review` outcome). */
const REVIEW_TEXT = { changed: "reviewChanged", unread: "reviewUnread", retryChanged: "reviewRetryChanged", retryUnread: "reviewRetryUnread" } as const;

/**
 * "Live and upcoming events need PLUS": where members need PLUS, and after how many active days they meet the paywall.
 * One global switch, one default row and one row per country, in which each of the two answers can stay on the default.
 * The settings behind it are rows of the Dates configuration, read by the page and saved here under one reason, one
 * command per changed row (lib/datesPlusLock.ts says what the rows are, lib/datesPlusLockEditor.ts holds the rules).
 */
export default function DatesPlusLockCard({ read, canManage, onReload, readNow, latestRead, onWritten, onHoldChange, initialState = PLUS_LOCK_EDITOR_INITIAL, initialVocabulary }: {
  /** The lock's rows of the page's last successful configuration read. */
  read: PlusLockRead;
  /** `null`: the page's last read failed, so what this operator may do is not known. No save starts then. */
  canManage: boolean | null;
  /** Reads the page again; the answer arrives as a new `read`. */
  onReload: () => Promise<PlusLockRead | null>;
  /**
   * The same, and hands over the lock's rows as soon as the configuration itself is here, whatever else the page waits for:
   * what a command that can make the lock stricter is sent on. `null`: no answer.
   */
  readNow: () => Promise<PlusLockRead | null>;
  /** The number (`order`) of the last read that the page has asked for, by this card or not, answered or not, as of this very moment. */
  latestRead: () => number;
  /** Told after every command, whatever came back: the reads that the page started before may be out of date. */
  onWritten: () => void;
  /** Told whenever the card starts or stops holding unsaved edits or a save in doubt, so that the page does not unmount it. */
  onHoldChange?: (hold: boolean) => void;
  /** Only a server render (a test, a preview) gives these; the page starts empty and reads. */
  initialState?: PlusLockEditorState;
  initialVocabulary?: AuthPolicyVocabulary;
}) {
  const t = useTranslations("datesAdmin.configuration.plusLock"), outcomes = useTranslations("datesAdmin.eventIcons"), common = useTranslations("common"), locale = useLocale();
  // `state` is what is drawn, `editor` what the card knows, which can be ahead of it for a moment.
  const [state, setState] = useState(initialState), editor = useRef(state);
  const dispatch = useCallback((action: PlusLockEditorAction) => { editor.current = plusLockEditorReducer(editor.current, action); setState(editor.current); }, []);
  const [vocabulary, setVocabulary] = useState<Vocabulary>(initialVocabulary ? { status: "ready", vocabulary: initialVocabulary } : { status: "loading" });
  // The operator asked for what is stored: the next read replaces the edits and a command in doubt.
  const forceNext = useRef(false);
  const id = useId();

  const served = read.status !== "absent";
  // The countries come from the shared settings read, as in the submission leaderboard; not asked for where there is no card.
  const loadVocabulary = useCallback(async () => {
    setVocabulary({ status: "loading" });
    let next: AuthPolicyVocabulary | null = null;
    try { next = authPolicyVocabularyResponse(await adminCall("get_settings")); } catch { next = null; }
    setVocabulary(next ? { status: "ready", vocabulary: next } : { status: "error" });
  }, []);
  useEffect(() => { if (served && !initialVocabulary) void loadVocabulary(); }, [served, initialVocabulary, loadVocabulary]);

  const authority = read.status === "ready" ? read.authority : null;
  useEffect(() => {
    if (authority === null) return;
    dispatch({ type: "authority", authority, order: read.order, force: forceNext.current });
    forceNext.current = false;
  }, [authority, read.order, dispatch]);

  const hold = plusLockHold(state);
  useEffect(() => { onHoldChange?.(hold); }, [hold, onHoldChange]);

  const countries = useMemo(() => vocabulary.status === "ready" ? localizedAuthPolicyStorefronts(vocabulary.vocabulary, locale) : [], [locale, vocabulary]);
  const known = useMemo(() => vocabulary.status === "ready" ? new Set(countries.map((country) => country.alpha3)) : null, [countries, vocabulary.status]);
  // Without a readable set of switches from the page's last read no save starts, and nothing is said to be in effect now.
  const readBlock = plusLockReadBlock(canManage, read);
  const block = readBlock ?? plusLockSaveBlock(state, canManage === true, known), unconfirmed = readBlock !== null || plusLockUnconfirmed(state);
  const pending = state.queue.length > 0 && !state.busy;
  const locked = !canManage || state.busy || state.queue.length > 0;
  // Without the vocabulary a country cannot be checked: the country rows stay as they are stored.
  const rowsLocked = locked || known === null;

  function change(draft: PlusLockDraft) {
    // An edit after a reload that did not answer: the next read is no longer one the operator asked to replace it with.
    forceNext.current = false;
    dispatch({ type: "edited", draft });
  }
  function reload() {
    if (state.queue.length > 0 ? !window.confirm(t("discardPending")) : plusLockEdited(state) && !window.confirm(t("discard"))) return;
    forceNext.current = true;
    void onReload();
  }
  /**
   * Sends what the editor says is next, one request at a time, for as long as it says that the save goes on. Every command
   * of this card leaves from here, and one that can make the lock stricter only right after a read of its own that says what
   * the save expects ("read before tighten" in lib/datesPlusLockEditor.ts). What is left between that answer and Core's
   * write is the accepted limit D11: only Core can close it.
   */
  async function save() {
    // A save starts from what the operator has seen. After a second click, or where something newer is about to be drawn, there is none.
    if (editor.current !== state || state.busy || block !== null) return;
    forceNext.current = false;
    const now = () => editor.current;
    const start = () => dispatch({ type: "saveStarted", queue: plusLockSaveQueue(now(), canManage === true, known, () => createAdminIdempotencyKey("plus-lock")) });
    /** `confirmed`: the settings were read for what is next, and nothing was waited for since. */
    let confirmed = false, readLast = false;
    if (state.check) dispatch({ type: "checkStarted" }); else start();
    while (now().busy) {
      if (!confirmed && plusLockReadFirst(now())) {
        // Always a read that starts here; and if the page asks for another one before it has answered, a new one after that.
        let current: PlusLockRead | null = null;
        do { try { current = await readNow(); } catch { current = null; } } while (current?.order !== undefined && latestRead() > current.order);
        readLast = true;
        dispatch({ type: "checked", read: current });
        // After a repeated command the rest is planned anew.
        if (!now().busy && now().outcome === null) start();
        confirmed = now().busy;
      } else {
        // A call that fails without an answer is an answer that did not arrive: the outcome is unknown.
        let response: unknown = null;
        try { response = await adminCall("dates_configuration_save", now().queue[0]); } catch { response = null; }
        confirmed = readLast = false;
        onWritten();
        dispatch({ type: "commandAnswered", response });
      }
    }
    // An answered save is followed by a read of the page's configuration: the stored revisions after a save, the
    // current values after a refusal (the edits stay). An outcome in doubt is settled by its own command, not by a read.
    if (!readLast && now().queue.length === 0) void onReload();
  }

  function summaryText(line: PlusLockSummaryLine): string {
    if (line.message === "summaryOff") return t(unconfirmed ? "summaryOffConfirmed" : "summaryOff");
    if (line.message === "summaryGate") return t("summaryGate", { build: line.build });
    if (line.message === "summaryDays") {
      const own = line.countries.map(({ name, days }) => t("summaryDaysCountry", { country: name, days })).join(" · ");
      return `${t("summaryDays", { days: line.days })}${own ? ` ${t("summaryDaysCountries", { countries: own })}` : ""}`;
    }
    const builds = line.builds === "all" ? t(unconfirmed ? "buildsAllConfirmed" : "buildsAll") : line.builds === null ? t("buildsUnknown") : t("buildsBefore", { build: line.builds.before });
    return t(line.message, { builds, countries: line.countries });
  }

  // Edits stay on the page while the last read had no readable rows; without any, a card that may be out of date is not shown.
  const body = state.draft !== null && state.authority !== null && (read.status === "ready" || hold) ? renderBody(state, state.authority, state.draft) : null;

  function renderBody(loaded: PlusLockEditorState, stored: PlusLockAuthority, draft: PlusLockDraft) {
    const field = (name: string) => `${id}-${name}`;
    const { gateBuild } = stored, days = stored.days.status === "ready" ? stored.days : null;
    const used = new Set(draft.rows.map((row) => row.country).filter(Boolean));
    const unknown = known === null ? [] : [...used].filter((code) => !known.has(code)).sort();
    const patchRow = (row: PlusLockRow, patch: Partial<PlusLockRow>) => change({ ...draft, rows: draft.rows.map((item) => item === row ? { ...item, ...patch } : item) });
    const outcome = loaded.outcome;
    const settingName = (key: string) => t(`settings.${key}`);
    const savedBefore = (keys: readonly string[]) => keys.length > 0 ? ` ${t("savedBefore", { settings: keys.map(settingName).join(", ") })}` : "";
    const savedSoFar = (keys: readonly string[]) => keys.length > 0 ? ` ${t("savedSoFar", { settings: keys.map(settingName).join(", ") })}` : "";
    const blockText = block === null ? null : block === "reason" ? t("blockReason", { min: PLUS_LOCK_REASON_MIN }) : t(`block.${block}`);
    const defaultDays = days ? plusLockTypedDays(draft.days, days) : null;
    const defaultDaysBad = days !== null && defaultDays === null;
    const lockText = (needed: boolean) => t(needed ? "needed" : "free");
    // The build rule stands above a country's own "Free" (and above a free default) while the lock is on at all.
    const freeNote = (free: boolean) => free && draft.global && gateBuild !== null && gateBuild > 0
      ? <small className="dates-plus-lock-note">{t("freeOlderOnly", { build: gateBuild })}</small> : null;

    return (
      <div className="dates-leaderboard-body">
        <div className="alert alert-info dates-plus-lock-now" role="status">
          {/* Core may have stored a write whose answer is not here, or the last read is no use: nothing below is said to be in effect now. */}
          {unconfirmed && <p><strong>{t("lastConfirmed")}</strong></p>}
          {plusLockSummary(stored, locale).map((line) => <p key={line.message}>{summaryText(line)}</p>)}
        </div>
        {stored.days.status === "absent" && <p className="alert alert-info" role="status">{t("daysAbsent")}</p>}
        {stored.days.status === "unreadable" && <p className="alert alert-error" role="alert">{t("daysUnreadable")}</p>}
        {gateBuild === null && <p className="alert alert-error" role="alert">{t("buildUnknown")}</p>}
        {!unconfirmed && stored.invalid.length > 0 && <p className="alert alert-warning" role="status">{t("invalidStored", { settings: stored.invalid.map(settingName).join(", ") })}</p>}
        {!unconfirmed && stored.invalid.includes(PLUS_LOCK_TRIGGER_DAYS_OVERRIDES) && <p className="alert alert-warning" role="status">{t("daysMapInvalid")}</p>}
        {/* A review says itself what became of the edits: "kept, save again" beside it would invite a quick save. */}
        {loaded.rebased !== null && outcome?.kind !== "review" && <p className="alert alert-warning" role="status">{t(loaded.rebased === "kept" ? "rebased" : "rebasedDaysGone")}</p>}
        {unknown.length > 0 && <p className="alert alert-error" role="alert">{t("vocabularyWarning", { codes: unknown.join(", ") })}</p>}
        {vocabulary.status === "loading" && draft.rows.length > 0 && <p className="page-subtitle" role="status">{t("countriesLoading")}</p>}
        {vocabulary.status === "error" && (
          <p className="alert alert-error" role="alert">{t("countriesError")} <button type="button" className="dates-event-link" onClick={() => void loadVocabulary()}>{common("retry")}</button></p>
        )}

        <fieldset className="dates-leaderboard-fields" disabled={locked}>
          <div className="dates-leaderboard-row dates-plus-lock-row default">
            <div className="dates-leaderboard-name">
              <strong id={field("global")}>{t("globalLabel")}</strong>
              <small>{t("globalHint")}</small>
            </div>
            <label className="dates-leaderboard-switch">
              <span className="switch">
                <input type="checkbox" checked={draft.global} aria-labelledby={field("global")} onChange={(event) => change({ ...draft, global: event.target.checked })} />
                <span className="switch-track" />
              </span>
              <span>{t(draft.global ? "on" : "off")}</span>
            </label>
          </div>

          {gateBuild !== null && (
            <div className="dates-leaderboard-row dates-plus-lock-row default">
              <div className="dates-leaderboard-name">
                <strong>{t("buildLabel")}</strong>
                <small>{t(gateBuild === 0 ? "buildHintNone" : days ? "buildHint" : "buildHintSwitches")}</small>
              </div>
              <p className="dates-plus-lock-build">{gateBuild === 0 ? t("buildNone") : t("buildValue", { build: gateBuild })}</p>
            </div>
          )}

          <div className="dates-leaderboard-row dates-plus-lock-row default" role="group" aria-labelledby={field("fallback")}>
            <div className="dates-leaderboard-name">
              <strong id={field("fallback")}>{t("fallbackLabel")}</strong>
              <small>{t("fallbackHint")}</small>
            </div>
            <label className="dates-leaderboard-select">
              <span>{t("lockLabel")}</span>
              <select value={draft.fallback ? "needed" : "free"} onChange={(event) => change({ ...draft, fallback: event.target.value === "needed" })}>
                <option value="needed">{t("needed")}</option>
                <option value="free">{t("free")}</option>
              </select>
            </label>
            {days && (
              // A text field on purpose: a number field hands over "" for a text it cannot read, and for a country blank means the default.
              <label className="dates-leaderboard-select">
                <span>{t("daysLabel")}</span>
                <input type="text" inputMode="numeric" autoComplete="off" maxLength={12} required value={draft.days} aria-invalid={defaultDaysBad} aria-describedby={field("days-hint")}
                  onChange={(event) => change({ ...draft, days: event.target.value })} />
              </label>
            )}
            {days && <small id={field("days-hint")} className={defaultDaysBad ? "field-error" : "dates-plus-lock-note"} role={defaultDaysBad ? "alert" : undefined}>
              {t(defaultDaysBad ? "daysInvalid" : "daysHint", { minimum: days.minimum, maximum: days.maximum })}</small>}
            {freeNote(!draft.fallback)}
          </div>

          <div className="dates-leaderboard-heading">
            <div><h3>{t("overridesLabel")}</h3><p>{t(days ? "overridesHintDays" : "overridesHint")}</p></div>
            <button type="button" className="button button-secondary button-small"
              disabled={rowsLocked || draft.rows.some((row) => !row.country) || countries.every((country) => used.has(country.alpha3))}
              onClick={() => change(plusLockWithNewRow(draft))}>
              {t("addCountry")}
            </button>
          </div>
          {draft.rows.length === 0 ? <p className="auth-policy-empty">{t("emptyCountries")}</p> : (
            <div className="dates-leaderboard-rows">
              {draft.rows.map((row) => {
                const isKnown = !row.country || known === null || known.has(row.country);
                const name = countries.find((country) => country.alpha3 === row.country)?.name;
                const label = name ?? (row.country || t("newCountry"));
                const daysBad = days !== null && row.days !== "" && plusLockTypedDays(row.days, days) === null;
                const inherits = row.lock === "default" && (days === null || row.days === "");
                return (
                  <div className="dates-leaderboard-row dates-plus-lock-row" role="group" aria-label={label} key={row.id}>
                    <label className="dates-leaderboard-select country">
                      <span>{t("country")}</span>
                      <select value={row.country} disabled={rowsLocked} aria-invalid={!row.country || !isKnown}
                        aria-describedby={isKnown ? undefined : field(`unknown-${row.id}`)} onChange={(event) => patchRow(row, { country: event.target.value })}>
                        <option value="">{t("selectCountry")}</option>
                        {/* A stored country stays what it is while the list of countries is not here, or does not have it. */}
                        {row.country && name === undefined && <option value={row.country}>{isKnown ? row.country : t("unknownCountry", { code: row.country })}</option>}
                        {countries.map((country) => (
                          <option key={country.alpha3} value={country.alpha3} disabled={country.alpha3 !== row.country && used.has(country.alpha3)}>
                            {country.name} · {country.alpha3}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="dates-leaderboard-select">
                      <span>{t("lockLabel")}</span>
                      <select value={row.lock} disabled={rowsLocked} onChange={(event) => patchRow(row, { lock: event.target.value as PlusLockChoice })}>
                        {PLUS_LOCK_CHOICES.map((choice) => (
                          <option key={choice} value={choice}>{choice === "default" ? t("lockDefault", { value: lockText(draft.fallback) }) : lockText(choice === "needed")}</option>
                        ))}
                      </select>
                    </label>
                    {days && (
                      <label className="dates-leaderboard-select">
                        <span>{t("daysLabel")}</span>
                        <input type="text" inputMode="numeric" autoComplete="off" maxLength={12} value={row.days} disabled={rowsLocked} aria-invalid={daysBad}
                          placeholder={defaultDays === null ? t("daysDefaultUnknown") : t("daysDefault", { days: defaultDays })}
                          aria-describedby={daysBad ? field(`days-${row.id}`) : undefined} onChange={(event) => patchRow(row, { days: event.target.value })} />
                      </label>
                    )}
                    <button type="button" className="button button-ghost button-danger button-small" disabled={rowsLocked}
                      aria-label={row.country ? t("removeCountryNamed", { country: label }) : undefined} onClick={() => change({ ...draft, rows: draft.rows.filter((item) => item !== row) })}>{t("removeCountry")}</button>
                    {!isKnown && <small id={field(`unknown-${row.id}`)} className="field-error" role="alert">{t("unknownCountry", { code: row.country })}</small>}
                    {daysBad && <small id={field(`days-${row.id}`)} className="field-error" role="alert">{t("daysInvalidCountry", { minimum: days.minimum, maximum: days.maximum })}</small>}
                    {inherits && row.country && <small className="dates-plus-lock-note">{t("rowInherits")}</small>}
                    {freeNote(row.lock === "free")}
                  </div>
                );
              })}
            </div>
          )}
        </fieldset>

        {days && (
          <div className="dates-leaderboard-help">
            <strong>{t("daysLabel")}</strong>
            {(["day", "source", "last", "zero", "zone", "history", "change"] as const).map((item) => <p key={item}>{t(`daysHelp.${item}`)}</p>)}
          </div>
        )}

        <div className="dates-event-icon-save">
          <label htmlFor={field("reason")}>
            {outcomes("reason")} <span className="dates-event-required" aria-hidden="true">*</span><span className="sr-only"> ({outcomes("required")})</span>
          </label>
          <input id={field("reason")} value={loaded.reason} maxLength={PLUS_LOCK_REASON_MAX} required aria-required="true" aria-describedby={field("reason-hint")}
            disabled={locked} onChange={(event) => dispatch({ type: "reason", value: event.target.value })} />
          <small id={field("reason-hint")} className="dates-event-icon-hint">{outcomes("reasonHint", { min: PLUS_LOCK_REASON_MIN })}</small>

          {outcome?.kind === "saved" && <p className="alert alert-success" role="status">{t("saved")}</p>}
          {outcome?.kind === "refused" && (
            <p className="alert alert-error" role="alert">
              {outcome.error === "dates-admin-stale-revision" ? t("refusedStale", { setting: settingName(outcome.key) }) : t("refused", { setting: settingName(outcome.key), error: outcome.error })}
              {savedBefore(outcome.saved)}
            </p>
          )}
          {outcome?.kind === "unknown" && <p className="alert alert-error" role="alert">{t("unknown", { setting: settingName(outcome.key) })}{savedBefore(outcome.saved)}</p>}
          {outcome?.kind === "review" && (
            <p className="alert alert-warning" role="alert">
              {t(REVIEW_TEXT[outcome.cause])}
              {outcome.replaced.length > 0 && ` ${t("reviewReplaced", { settings: outcome.replaced.map(settingName).join(", ") })}`}
              {loaded.rebased === "daysGone" && ` ${t("reviewDaysGone")}`}
              {outcome.saved.length > 0 ? savedSoFar(outcome.saved) : outcome.cause === "changed" || outcome.cause === "unread" ? ` ${t("savedNothing")}` : null}
            </p>
          )}
          {/* A save that went on after a repeat and then found nothing it may send: why is said below, what is stored here. */}
          {outcome === null && !loaded.busy && hold && loaded.saved.length > 0 && <p className="alert alert-warning" role="alert">{t("reviewRest")}{savedSoFar(loaded.saved)}</p>}

          {blockText !== null && !loaded.busy && <p id={field("block")} className="dates-event-save-block">{blockText}</p>}
          <div className="dates-event-icon-save-actions">
            {pending && <button type="button" className="button button-secondary" onClick={reload}>{outcomes("reloadFromServer")}</button>}
            <button type="button" className="button button-primary" disabled={loaded.busy || block !== null}
              aria-describedby={blockText !== null && !loaded.busy ? field("block") : undefined} onClick={() => void save()}>
              {loaded.busy ? common("saving") : pending ? outcomes("retry") : common("save")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // This Core serves none of the lock's rows and nothing is being edited: there is no card.
  if (body === null && !served) return null;
  // Only served days are spoken of; a Core without them locks at once, and of a read this console cannot read it says neither.
  const daysStatus = read.status === "ready" ? read.authority.days.status : undefined;
  return (
    <section className="panel dates-section dates-leaderboard" aria-labelledby="dates-plus-lock-title">
      <div className="panel-header">
        <div><h2 id="dates-plus-lock-title">{t("title")}</h2><p>{t(daysStatus === "ready" ? "copyDays" : daysStatus === "absent" ? "copy" : "copyUnreadable")}</p><p>{t("countryHelp")}</p></div>
        <button type="button" className="button button-secondary" disabled={state.busy} onClick={reload}>{common("refresh")}</button>
      </div>
      {read.status === "unreadable" || (body !== null && read.status !== "ready")
        ? <p className="alert alert-error dates-event-icons-notice" role="alert">{t("unreadable")}</p> : null}
      {body}
    </section>
  );
}
