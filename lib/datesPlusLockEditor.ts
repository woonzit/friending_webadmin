import { datesSettingSaveReceipt } from "./datesCommandReceipts";
import { datesCommandOutcome, type DatesCommandOutcome } from "./datesExternalAdmin";
import {
  PLUS_LOCK_EDITABLE_KEYS, PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES,
  isPlusLockSettingKey, plusLockCountryMap, plusLockDayNumber, type PlusLockAuthority, type PlusLockDays, type PlusLockEditableKey,
} from "./datesPlusLock";

/**
 * The editor of the PLUS lock card (AreYouIn -> Configuration), without React: D-173 (T-993), modeled on the
 * submission leaderboard's (lib/datesSuggestionLeaderboard.ts). lib/datesPlusLock.ts says what the rows are.
 *
 * The card shows five rows of the Dates configuration as ONE control: the global switch, a default row (PLUS needed /
 * free, and the number of active days) and one row per country. Unlike the leaderboard's, a country row need not carry
 * both answers: each of the two can be left on the default, and is then not stored for the country - so a later change
 * of the default number reaches the countries that never chose one.
 *
 * They are saved through `dates_configuration_save`, one row per command: up to five commands under one reason, sent
 * in the order of PLUS_LOCK_EDITABLE_KEYS and stopped at the first one that is not confirmed. What keeps a partly
 * written save honest:
 * - a command whose outcome is unknown is kept with its request key and is the next thing sent; only its receipt, a
 *   refusal that proves nothing was written, or a read the operator asked for releases it;
 * - what a save has already written is taken into the stored values at once, so the rest of the edits stay visible as
 *   what they are: not saved yet. As a country may hold one answer only, every point a save can stop at is a state the
 *   card shows exactly as it is stored;
 * - a configuration read never replaces unsaved edits or a retained command unless the operator asked for that.
 */

export const PLUS_LOCK_REASON_MIN = 3;
export const PLUS_LOCK_REASON_MAX = 1000;

/** A country's own lock, or `default`: the country has none and follows the row of the countries without one. */
export const PLUS_LOCK_CHOICES = ["default", "needed", "free"] as const;
export type PlusLockChoice = (typeof PLUS_LOCK_CHOICES)[number];
/** One country of the card. `country: ""`: a new row without a country yet. `days`: what is typed; blank = the default number. */
export type PlusLockRow = { country: string; lock: PlusLockChoice; days: string };
/** `days` is what is typed, not a number: a text that is not one must stay visible, never be read as something else. */
export type PlusLockDraft = { global: boolean; fallback: boolean; days: string; rows: PlusLockRow[] };

type Bounds = { minimum: number; maximum: number };
/**
 * The number of days somebody typed: digits only, no sign, space, exponent, fraction or leading zero, within Core's
 * bounds. `null`: not such a number. (`Number.parseInt` would read "1e2" as 1 and lock members after one day.)
 */
export function plusLockTypedDays(raw: string, { minimum, maximum }: Bounds): number | null {
  if (!/^(?:0|[1-9][0-9]{0,8})$/.test(raw)) return null;
  const days = Number(raw);
  return days >= minimum && days <= maximum ? days : null;
}

/** The stored values as the card shows them: a country that is in one of the two maps only has the other answer on the default. */
export function plusLockDraft({ switches, days }: PlusLockAuthority): PlusLockDraft {
  const own: Readonly<Record<string, number>> = days.status === "ready" ? days.overrides : {};
  const codes = [...new Set([...Object.keys(switches.overrides), ...Object.keys(own)])].sort();
  return { global: switches.global, fallback: switches.fallback, days: days.status === "ready" ? String(days.fallback) : "",
    rows: codes.map((code) => ({ country: code, lock: Object.hasOwn(switches.overrides, code) ? switches.overrides[code] ? "needed" : "free" : "default",
      days: Object.hasOwn(own, code) ? String(own[code]) : "" })) };
}

type PlusLockDraftIssue = "country" | "duplicateCountry" | "inherits" | "days" | "countryDays" | "vocabulary";
const countryCode = (code: string) => /^[A-Z]{3}$/.test(code) && code !== "ALL";
/**
 * Why the draft cannot be saved, or `null`. While Core serves no days, the card has no field for them and nothing
 * here is about them. `known` is Core's country vocabulary; without it (`null`: it could not be read) a country
 * cannot be checked - the card then does not let a country row be added or changed.
 */
export function plusLockDraftIssue(draft: PlusLockDraft, days: PlusLockDays, known: ReadonlySet<string> | null): PlusLockDraftIssue | null {
  const seen = new Set<string>();
  for (const row of draft.rows) {
    if (!countryCode(row.country)) return "country";
    if (seen.has(row.country)) return "duplicateCountry";
    seen.add(row.country);
  }
  if (days.status === "ready") {
    if (plusLockTypedDays(draft.days, days) === null) return "days";
    if (draft.rows.some((row) => row.days !== "" && plusLockTypedDays(row.days, days) === null)) return "countryDays";
  }
  if (draft.rows.some((row) => row.lock === "default" && (days.status !== "ready" || row.days === ""))) return "inherits";
  return known !== null && draft.rows.some((row) => !known.has(row.country)) ? "vocabulary" : null;
}

const mapText = (map: Readonly<Record<string, boolean | number>>) => JSON.stringify(Object.fromEntries(Object.keys(map).sort().map((code) => [code, map[code]])));
/**
 * The stored values in the form Core's `dates_configuration_save` reads for each row: a switch as a boolean (the bridge
 * writes "1" / "0"), the number of days as a number (the bridge writes its decimal digits), a map as the JSON text of
 * an object, countries sorted, `{}` when empty. The days only while they are served.
 */
type WireValues = Partial<Record<PlusLockEditableKey, boolean | number | string>>;
function storedValues({ switches, days }: Pick<PlusLockAuthority, "switches" | "days">): WireValues {
  return { [PLUS_LOCK_GLOBAL]: switches.global, [PLUS_LOCK_LIVE_EVENTS]: switches.fallback, [PLUS_LOCK_LIVE_EVENTS_OVERRIDES]: mapText(switches.overrides),
    ...(days.status === "ready" ? { [PLUS_LOCK_TRIGGER_DAYS]: days.fallback, [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]: mapText(days.overrides) } : {}) };
}
/**
 * What a draft without an issue would store. An answer left on the default is not stored; rows without a country are
 * no part of it. (A text that is no number becomes NaN, which the bridge refuses, never 0.)
 */
function draftValues(draft: PlusLockDraft, days: PlusLockDays): WireValues {
  const rows = draft.rows.filter((row) => row.country !== "");
  const switches = { global: draft.global, fallback: draft.fallback,
    overrides: Object.fromEntries(rows.filter((row) => row.lock !== "default").map((row) => [row.country, row.lock === "needed"])) };
  if (days.status !== "ready") return storedValues({ switches, days });
  const typed = (raw: string) => plusLockTypedDays(raw, days) ?? Number.NaN;
  return storedValues({ switches, days: { ...days, fallback: typed(draft.days),
    overrides: Object.fromEntries(rows.filter((row) => row.days !== "").map((row) => [row.country, typed(row.days)])) } });
}

/** The rows a save of this draft (one without an issue) would write, in the order it writes them. */
export function plusLockChangedKeys(authority: PlusLockAuthority, draft: PlusLockDraft): PlusLockEditableKey[] {
  const stored = storedValues(authority), next = draftValues(draft, authority.days);
  return PLUS_LOCK_EDITABLE_KEYS.filter((key) => Object.hasOwn(stored, key) && (authority.invalid.includes(key) || next[key] !== stored[key]));
}

export type PlusLockCommand = { key: PlusLockEditableKey; value: boolean | number | string; expected_revision: number; reason: string; idempotency_key: string };
/** One `dates_configuration_save` command per changed row, each fenced by its own revision and with its own request key. */
export function plusLockPlan(authority: PlusLockAuthority, draft: PlusLockDraft, reason: string, mintKey: () => string): PlusLockCommand[] {
  const next = draftValues(draft, authority.days);
  return plusLockChangedKeys(authority, draft).map((key) => ({ key, value: next[key]!, expected_revision: authority.revisions[key]!, reason, idempotency_key: mintKey() }));
}

/**
 * What Core's answer means for one command. A first attempt is fenced by the row's revision; a repeat keeps its
 * request key, so only a receipt or a refusal Core raises without writing settles it.
 */
export function plusLockVerdict(response: unknown, command: PlusLockCommand, retrying: boolean): DatesCommandOutcome {
  return datesCommandOutcome(response, datesSettingSaveReceipt(response, command), retrying ? "kept" : "fresh");
}

/** The stored values after a command that Core confirmed: its row carries what was sent, one revision on. */
function applied(authority: PlusLockAuthority, { key, value, expected_revision }: PlusLockCommand): PlusLockAuthority {
  const switches = { ...authority.switches };
  let days = authority.days;
  if (key === PLUS_LOCK_GLOBAL) switches.global = value as boolean;
  else if (key === PLUS_LOCK_LIVE_EVENTS) switches.fallback = value as boolean;
  else if (key === PLUS_LOCK_LIVE_EVENTS_OVERRIDES) switches.overrides = JSON.parse(value as string);
  else if (days.status === "ready") days = key === PLUS_LOCK_TRIGGER_DAYS ? { ...days, fallback: value as number } : { ...days, overrides: JSON.parse(value as string), mapInvalid: null };
  return { ...authority, switches, days, revisions: { ...authority.revisions, [key]: expected_revision + 1 }, invalid: authority.invalid.filter((item) => item !== key) };
}

type PlusLockOutcome =
  | { kind: "saved" }
  /** `key` was refused, nothing of it was written; `saved` are the rows this save had already written. */
  | { kind: "refused"; error: string; key: PlusLockEditableKey; saved: readonly PlusLockEditableKey[] }
  | { kind: "unknown"; key: PlusLockEditableKey; saved: readonly PlusLockEditableKey[] };
export type PlusLockEditorState = {
  /** `null`: no configuration with the lock's rows was read yet. */
  authority: PlusLockAuthority | null;
  draft: PlusLockDraft | null;
  reason: string;
  busy: boolean;
  /** The commands of the save that is running or in doubt; the first is the one in flight or in doubt. Re-sent as these very objects. */
  queue: readonly PlusLockCommand[];
  /** How often the first command of `queue` was sent. */
  attempts: number;
  /** The rows the running save has written so far. */
  saved: readonly PlusLockEditableKey[];
  outcome: PlusLockOutcome | null;
  /** The stored values changed under unsaved edits; the edits were kept and are to be reviewed. */
  rebased: boolean;
};
export const PLUS_LOCK_EDITOR_INITIAL: PlusLockEditorState = {
  authority: null, draft: null, reason: "", busy: false, queue: [], attempts: 0, saved: [], outcome: null, rebased: false,
};

export type PlusLockEditorAction =
  /** A configuration read answered with the lock's rows. `force`: the operator asked to replace what is here. */
  | { type: "authority"; authority: PlusLockAuthority; force: boolean }
  | { type: "edited"; draft: PlusLockDraft }
  | { type: "reason"; value: string }
  | { type: "saveStarted"; queue: readonly PlusLockCommand[] }
  | { type: "commandAnswered"; response: unknown };

/** The operator's hand is on the card: it no longer shows what the stored values show. Includes a new row without a country, which is nothing to save. */
export const plusLockEdited = (state: PlusLockEditorState): boolean => state.authority !== null && state.draft !== null
  && JSON.stringify(state.draft) !== JSON.stringify(plusLockDraft(state.authority));
/** Unsaved edits or a command in doubt: what a reload must not silently replace. */
export const plusLockHold = (state: PlusLockEditorState): boolean => state.queue.length > 0 || plusLockEdited(state);
const identity = ({ switches, days, gateBuild, revisions, invalid }: PlusLockAuthority) => JSON.stringify([storedValues({ switches, days }), days.status,
  days.status === "ready" ? [days.minimum, days.maximum] : null, gateBuild, PLUS_LOCK_EDITABLE_KEYS.map((key) => revisions[key] ?? null), invalid]);

/**
 * Unsaved edits that began while Core served no days, now that it does: the edits have no answer about the days, and a
 * blank one would read as "remove this country's number". So the days are taken as they are stored.
 */
function adoptDays(draft: PlusLockDraft, authority: PlusLockAuthority): PlusLockDraft {
  const stored = plusLockDraft(authority);
  const rows = draft.rows.map((row) => ({ ...row, days: stored.rows.find((item) => item.country === row.country)?.days ?? "" }));
  return { ...draft, days: stored.days, rows: [...rows, ...stored.rows.filter((item) => item.days !== "" && !rows.some((row) => row.country === item.country))
    .map((item) => ({ ...item, lock: "default" as const }))] };
}

export function plusLockEditorReducer(state: PlusLockEditorState, action: PlusLockEditorAction): PlusLockEditorState {
  switch (action.type) {
    case "authority": {
      const stored = { authority: action.authority, draft: plusLockDraft(action.authority), rebased: false };
      // The operator asked for what is stored: the edits, the reason and a command in doubt are dropped.
      if (action.force || state.authority === null || state.draft === null) return { ...PLUS_LOCK_EDITOR_INITIAL, ...stored };
      // A command in doubt carries its own revision: nothing moves until it is settled.
      if (state.queue.length > 0) return state;
      if (identity(state.authority) === identity(action.authority)) return state;
      // Unsaved edits stay; they now stand against the newer stored values.
      if (plusLockHold(state)) {
        const daysArrived = state.authority.days.status !== "ready" && action.authority.days.status === "ready";
        return { ...state, authority: action.authority, draft: daysArrived ? adoptDays(state.draft, action.authority) : state.draft, rebased: true };
      }
      // Nothing was being edited: what is stored replaces what was shown. A refusal that was shown is over.
      return { ...state, ...stored, outcome: state.outcome?.kind === "saved" ? state.outcome : null };
    }
    case "edited":
      if (state.busy || state.queue.length > 0 || state.authority === null) return state;
      return { ...state, draft: action.draft, outcome: state.outcome?.kind === "saved" ? null : state.outcome };
    case "reason": return state.busy || state.queue.length > 0 ? state : { ...state, reason: action.value };
    case "saveStarted": {
      if (state.busy || action.queue.length === 0) return state;
      const retained = state.queue.length > 0 && state.queue[0] === action.queue[0];
      return { ...state, busy: true, outcome: null, rebased: false, queue: action.queue, attempts: retained ? state.attempts + 1 : 1, saved: retained ? state.saved : [] };
    }
    case "commandAnswered": {
      const [command, ...rest] = state.queue;
      if (command === undefined || state.authority === null) return { ...state, busy: false };
      const verdict = plusLockVerdict(action.response, command, state.attempts > 1);
      if (verdict.kind === "success") {
        const authority = applied(state.authority, command), saved = [...state.saved, command.key];
        // The next command goes out at once, for the first time.
        if (rest.length > 0) return { ...state, authority, saved, queue: rest, attempts: 1 };
        return { ...state, authority, draft: plusLockDraft(authority), saved: [], queue: [], attempts: 0, busy: false, reason: "", outcome: { kind: "saved" } };
      }
      if (verdict.kind === "refused") {
        // Nothing of this command and nothing after it was written; what went before it stays written.
        return { ...state, busy: false, queue: [], attempts: 0, saved: [], outcome: { kind: "refused", error: verdict.error, key: command.key, saved: state.saved } };
      }
      return { ...state, busy: false, outcome: { kind: "unknown", key: command.key, saved: state.saved } };
    }
  }
}

type PlusLockSaveBlock = "readOnly" | "clean" | "reason" | PlusLockDraftIssue;
/** Why nothing can be saved now, or `null`. */
export function plusLockSaveBlock(state: PlusLockEditorState, canManage: boolean, known: ReadonlySet<string> | null): PlusLockSaveBlock | null {
  if (!canManage) return "readOnly";
  // The retained commands are re-sent exactly as they were; nothing on the page can block or change them.
  if (state.queue.length > 0) return null;
  if (state.authority === null || state.draft === null) return "clean";
  const issue = plusLockDraftIssue(state.draft, state.authority.days, known);
  if (issue !== null) return issue;
  if (plusLockChangedKeys(state.authority, state.draft).length === 0) return "clean";
  return state.reason.trim().length < PLUS_LOCK_REASON_MIN ? "reason" : null;
}

/**
 * The commands the Save button sends: the retained ones while an outcome is in doubt (the same objects, so the same
 * request keys and values), a new plan otherwise. Empty: nothing may be sent.
 */
export function plusLockSaveQueue(state: PlusLockEditorState, canManage: boolean, known: ReadonlySet<string> | null, mintKey: () => string): readonly PlusLockCommand[] {
  if (state.busy || state.authority === null || state.draft === null || plusLockSaveBlock(state, canManage, known) !== null) return [];
  return state.queue.length > 0 ? state.queue : plusLockPlan(state.authority, state.draft, state.reason.trim(), mintKey);
}

const COMMAND_KEYS = ["key", "value", "expected_revision", "reason", "idempotency_key"];
/**
 * The bridge's closed shape for a `dates_configuration_save` of one of the lock's rows; Core still owns authorization,
 * the revision, the audit, the bounds and the country vocabulary. `null`: refused here, nothing is forwarded - that
 * includes the gate build, which this console only shows. `undefined`: another setting or another route - not this
 * function's.
 */
export function normalizeDatesPlusLockProxyBody(action: string, body: Record<string, unknown>): Record<string, unknown> | null | undefined {
  if (action !== "dates_configuration_save" || !isPlusLockSettingKey(body.key)) return undefined;
  if (!COMMAND_KEYS.every((key) => Object.hasOwn(body, key)) || !Object.keys(body).every((key) => COMMAND_KEYS.includes(key)) || !plusLockDayNumber(body.expected_revision)
    || typeof body.reason !== "string" || body.reason.trim() !== body.reason
    || body.reason.length < PLUS_LOCK_REASON_MIN || body.reason.length > PLUS_LOCK_REASON_MAX || /[\x00-\x1f\x7f]/.test(body.reason)
    || typeof body.idempotency_key !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/.test(body.idempotency_key)) return null;
  if (body.key === PLUS_LOCK_GLOBAL || body.key === PLUS_LOCK_LIVE_EVENTS) return typeof body.value === "boolean" ? body : null;
  if (body.key === PLUS_LOCK_TRIGGER_DAYS) return plusLockDayNumber(body.value) ? body : null;
  if ((body.key !== PLUS_LOCK_LIVE_EVENTS_OVERRIDES && body.key !== PLUS_LOCK_TRIGGER_DAYS_OVERRIDES) || typeof body.value !== "string" || body.value.length > 16000) return null;
  let map: unknown;
  try { map = JSON.parse(body.value); } catch { return null; }
  const flag = (value: unknown): value is boolean => typeof value === "boolean";
  return (body.key === PLUS_LOCK_TRIGGER_DAYS_OVERRIDES ? plusLockCountryMap(map, plusLockDayNumber, true) : plusLockCountryMap(map, flag, true)) === null ? null : body;
}
