import { datesSettingSaveReceipt } from "./datesCommandReceipts";
import { datesCommandOutcome, type DatesCommandOutcome } from "./datesExternalAdmin";
import {
  PLUS_LOCK_EDITABLE_KEYS, PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES,
  isPlusLockSettingKey, plusLockCountryMap, plusLockDayNumber, type PlusLockAuthority, type PlusLockDays, type PlusLockEditableKey, type PlusLockRead,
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
 * They are saved through `dates_configuration_save`, one row per command: up to five commands under one reason, stopped
 * at the first one that is not confirmed. Members meet every state in between, and the save may stop at any of them, so
 * the order is planned (`plusLockSaveOrder`). What keeps a partly written save honest:
 * - a command whose outcome is unknown is kept with its request key and is the next thing sent; only its receipt, a
 *   refusal that proves nothing was written, or a read the operator asked for releases it. Until then the card does not
 *   say what is in effect, only what was last confirmed;
 * - the receipt of a repeated command says what Core stored back then, which somebody else may have changed since. So
 *   the current settings are read before anything else is sent (`check`): what is left is planned again only when they
 *   are what this card expects, and is up to the operator otherwise;
 * - a plan holds for the settings it was made on, which are those of one read of the page (`basis`) and what this save has
 *   written since. Core may have changed by the time a command leaves. Hence the rule below;
 * - what a save has already written is taken into the stored values at once, so the rest of the edits stay visible as
 *   what they are: not saved yet. As a country may hold one answer only, every point a save can stop at is a state the
 *   card shows exactly as it is stored;
 * - a configuration read never replaces unsaved edits or a retained command unless the operator asked for that; and the
 *   edits that stay are the operator's own: every answer nobody touched here comes from the new read (`rebasedDraft`), so
 *   that a save cannot put back what somebody else has changed in the meantime.
 *
 * READ BEFORE TIGHTEN (D-173, W10 to W13). One rule for every command, whether it is the first of a save, a later one or
 * the repeat of one in doubt. A command that can make the lock stricter (`canTighten`) leaves the browser only like this:
 * 1. a read of the settings is started for it at that moment; one that started earlier does not count, however late it answers;
 * 2. without an answer, or with switches, day rows or a build rule that cannot be read, nothing is sent;
 * 3. the answer is compared with what the save expects at this point: the settings it was planned on and exactly what it
 *    has had confirmed since. All five rows with their revisions, whether the days are served, and the build rule. What
 *    could not be read is equal to nothing, not even to the same thing unread before (`sameSettings`);
 * 4. only if they are the same the command is sent, at once. Otherwise nothing is: the edits stay, and it takes a new Save.
 * Nor is such a command planned on day rows or a build rule that could not be read (`plusLockSaveBlock`).
 * A command that can only open events is sent without a read, also while Core cannot be read. The card's `save` is the
 * only place a command leaves from; `plusLockReadFirst` says when 1 is due, `checked` is 2 and 3.
 *
 * Two limits of the rule, both accepted (D11), that only Core could close, by a fence over all the rows:
 * - what Core stores can change between the answer of 1 and Core's own write of the command. That is an instant as a rule,
 *   but it lasts as long as the command travels: after a timeout, its first delivery can come late;
 * - what is sent without a read relies on a row having the same value whenever it has the same revision. A Core whose
 *   code is rolled back keeps that; a database restored from a backup, which then counts the same revisions again, does not.
 */

export const PLUS_LOCK_REASON_MIN = 3;
export const PLUS_LOCK_REASON_MAX = 1000;

/** A country's own lock, or `default`: the country has none and follows the row of the countries without one. */
export const PLUS_LOCK_CHOICES = ["default", "needed", "free"] as const;
export type PlusLockChoice = (typeof PLUS_LOCK_CHOICES)[number];
/**
 * One country of the card. `country: ""`: a new row without a country yet. `days`: what is typed; blank = the default
 * number. `id` names the row on the page and stays the same while its country is chosen, so that the focus stays too.
 */
export type PlusLockRow = { id: string; country: string; lock: PlusLockChoice; days: string };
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
    rows: codes.map((code) => ({ id: code, country: code, lock: Object.hasOwn(switches.overrides, code) ? switches.overrides[code] ? "needed" : "free" : "default",
      days: Object.hasOwn(own, code) ? String(own[code]) : "" })) };
}

function freeId(rows: readonly PlusLockRow[], wanted: string): string {
  let id = wanted;
  for (let at = 2; rows.some((row) => row.id === id); at++) id = `${wanted}-${at}`;
  return id;
}
/** The draft with one more row, for a country that is still to be chosen. */
export const plusLockWithNewRow = (draft: PlusLockDraft): PlusLockDraft => ({ ...draft, rows: [...draft.rows, { id: freeId(draft.rows, "new"), country: "", lock: "default", days: "" }] });

/** A row that says nothing: both answers are on the default. */
const silent = (row: Pick<PlusLockRow, "lock" | "days">) => row.lock === "default" && row.days === "";
/** What a draft says, whatever the order and the ids of its rows. */
const meaning = ({ global, fallback, days, rows }: PlusLockDraft) =>
  JSON.stringify([global, fallback, days, rows.map(({ country, lock, days: own }) => [country, lock, own].join(" ")).sort()]);

/**
 * The operator's edits on a newer read. An answer is theirs when it differs from what was stored when they gave it
 * (`stored`): the global switch, the default lock, the default number, and of each country the lock and the number
 * apart. It stays as it was typed, also when somebody else has changed the same answer; every other answer is the new
 * read's (`live`). A country the operator removed has both its answers changed, a country nobody touched comes and goes
 * with the read. Without served days there is nothing to say about them: what was typed for them is not kept, and a row
 * that held only a number goes.
 */
function rebasedDraft(stored: PlusLockDraft, draft: PlusLockDraft, live: PlusLockDraft, daysServed: boolean): PlusLockDraft {
  const own = <T>(was: T, typed: T, now: T): T => typed === was ? now : typed;
  const nothing = { lock: "default" as PlusLockChoice, days: "" };
  const of = ({ rows }: PlusLockDraft, country: string) => rows.find((row) => row.country === country) ?? nothing;
  const answers = (country: string, typed: Pick<PlusLockRow, "lock" | "days">) => {
    const was = of(stored, country), now = of(live, country);
    return { lock: own(was.lock, typed.lock, now.lock), days: daysServed ? own(was.days, typed.days, now.days) : "" };
  };
  const rows = draft.rows.flatMap((row) => {
    const next = row.country === "" ? { ...row, days: daysServed ? row.days : "" } : { ...row, ...answers(row.country, row) };
    return silent(next) && !silent(row) ? [] : [next];
  });
  for (const { country } of live.rows) {
    const next = answers(country, nothing);
    if (!draft.rows.some((row) => row.country === country) && !silent(next)) rows.push({ id: freeId(rows, country), country, ...next });
  }
  return { global: own(stored.global, draft.global, live.global), fallback: own(stored.fallback, draft.fallback, live.fallback),
    days: daysServed ? own(stored.days, draft.days, live.days) : "", rows };
}
/** The operator changed a number of days that is not saved. */
const daysTyped = (stored: PlusLockDraft, draft: PlusLockDraft): boolean => {
  const only = (rows: readonly PlusLockRow[]) => rows.filter((row) => row.days !== "").map((row) => ({ ...row, lock: "default" as const }));
  return meaning({ ...draft, global: false, fallback: false, rows: only(draft.rows) }) !== meaning({ ...stored, global: false, fallback: false, rows: only(stored.rows) });
};

type PlusLockDraftIssue = "country" | "duplicateCountry" | "inherits" | "days" | "countryDays" | "vocabulary";
const countryCode = (code: string) => /^[A-Z]{3}$/.test(code) && code !== "ALL";
/**
 * Why the draft cannot be saved, or `null`. While Core serves no days, the card has no field for them and nothing
 * here is about them: a number that is still in the draft neither blocks the save nor is part of it. `known` is Core's country vocabulary; without it (`null`: it could not be read) a country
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
  if (draft.rows.some(silent)) return "inherits";
  return known !== null && draft.rows.some((row) => !known.has(row.country)) ? "vocabulary" : null;
}

/** The five rows' values, each under its own key: what Core stores and decides by. Without served days the two numbers are 0 and {}: such a Core locks at once. */
type PlusLockPolicy = {
  [PLUS_LOCK_GLOBAL]: boolean;
  [PLUS_LOCK_LIVE_EVENTS]: boolean;
  [PLUS_LOCK_LIVE_EVENTS_OVERRIDES]: Readonly<Record<string, boolean>>;
  [PLUS_LOCK_TRIGGER_DAYS]: number;
  [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]: Readonly<Record<string, number>>;
};
const storedPolicy = ({ switches, days }: Pick<PlusLockAuthority, "switches" | "days">): PlusLockPolicy => ({
  [PLUS_LOCK_GLOBAL]: switches.global, [PLUS_LOCK_LIVE_EVENTS]: switches.fallback, [PLUS_LOCK_LIVE_EVENTS_OVERRIDES]: switches.overrides,
  [PLUS_LOCK_TRIGGER_DAYS]: days.status === "ready" ? days.fallback : 0, [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]: days.status === "ready" ? days.overrides : {},
});
/**
 * What a draft without an issue would store. An answer left on the default is not stored; rows without a country are
 * no part of it. (A text that is no number becomes NaN, which the bridge refuses, never 0.)
 */
function draftPolicy(draft: PlusLockDraft, days: PlusLockDays): PlusLockPolicy {
  const rows = draft.rows.filter((row) => row.country !== "");
  const switches = { global: draft.global, fallback: draft.fallback,
    overrides: Object.fromEntries(rows.filter((row) => row.lock !== "default").map((row) => [row.country, row.lock === "needed"])) };
  if (days.status !== "ready") return storedPolicy({ switches, days });
  const typed = (raw: string) => plusLockTypedDays(raw, days) ?? Number.NaN;
  return storedPolicy({ switches, days: { ...days, fallback: typed(draft.days),
    overrides: Object.fromEntries(rows.filter((row) => row.days !== "").map((row) => [row.country, typed(row.days)])) } });
}

const mapText = (map: Readonly<Record<string, boolean | number>>) => JSON.stringify(Object.fromEntries(Object.keys(map).sort().map((code) => [code, map[code]])));
/**
 * A row's value in the form Core's `dates_configuration_save` reads: a switch as a boolean (the bridge writes "1" /
 * "0"), the number of days as a number (the bridge writes its decimal digits), a map as the JSON text of an object,
 * countries sorted, `{}` when empty (Core refuses a list, also an empty one).
 */
function wireValue(policy: PlusLockPolicy, key: PlusLockEditableKey): boolean | number | string {
  const value = policy[key];
  return typeof value === "object" ? mapText(value) : value;
}
const servedKeys = ({ days }: PlusLockAuthority): PlusLockEditableKey[] =>
  PLUS_LOCK_EDITABLE_KEYS.filter((key) => days.status === "ready" || (key !== PLUS_LOCK_TRIGGER_DAYS && key !== PLUS_LOCK_TRIGGER_DAYS_OVERRIDES));

/** The rows a save of this draft (one without an issue) would write. */
export function plusLockChangedKeys(authority: PlusLockAuthority, draft: PlusLockDraft): PlusLockEditableKey[] {
  const stored = storedPolicy(authority), next = draftPolicy(draft, authority.days);
  return servedKeys(authority).filter((key) => authority.invalid.includes(key) || wireValue(next, key) !== wireValue(stored, key));
}

/**
 * How many active days a member of `country` ("": one without a value of its own, or not known) has before the lock,
 * `Infinity` where the lock does not apply: the smaller, the stricter. `gated`: on an app build at or above the build rule.
 */
function daysBeforeLock(policy: PlusLockPolicy, country: string, gated: boolean): number {
  const own = <T>(map: Readonly<Record<string, T>>): T | undefined => Object.hasOwn(map, country) ? map[country] : undefined;
  if (!policy[PLUS_LOCK_GLOBAL] || !(gated || (own(policy[PLUS_LOCK_LIVE_EVENTS_OVERRIDES]) ?? policy[PLUS_LOCK_LIVE_EVENTS]))) return Number.POSITIVE_INFINITY;
  return own(policy[PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]) ?? policy[PLUS_LOCK_TRIGGER_DAYS];
}

/**
 * The members that the policies can treat differently: of every country one of them names, and of one without a value of
 * its own, on the app builds under the build rule and on those before it. Without a build rule there are no builds under
 * it; while Core does not say (`null`), there may be.
 */
function membersOf(gateBuild: number | null, ...policies: PlusLockPolicy[]): Array<{ country: string; gated: boolean }> {
  const countries = new Set(["", ...policies.flatMap((policy) => [...Object.keys(policy[PLUS_LOCK_LIVE_EVENTS_OVERRIDES]), ...Object.keys(policy[PLUS_LOCK_TRIGGER_DAYS_OVERRIDES])])]);
  return [...countries].flatMap((country) => (gateBuild === 0 ? [false] : [false, true]).map((gated) => ({ country, gated })));
}

/**
 * The order in which a save of this draft (one without an issue) writes its rows, or `null` when there is no safe one.
 * Safe: after none of the rows does any country have a stricter lock than the stricter of its lock before and after the
 * whole save, on the app builds under the build rule and on those before it. So a save that stops half way, or that a
 * request falls into, never locks a member who is open both before and after it (D-173, W01).
 *
 * The global switch goes first when it is turned off and last when it is turned on: nobody is locked while it is off.
 * Otherwise the first safe order is taken, tried in the order of PLUS_LOCK_EDITABLE_KEYS (four rows, so at most 24).
 */
export function plusLockSaveOrder(authority: PlusLockAuthority, draft: PlusLockDraft): PlusLockEditableKey[] | null {
  const from = storedPolicy(authority), to = draftPolicy(draft, authority.days), changed = plusLockChangedKeys(authority, draft);
  if (from[PLUS_LOCK_GLOBAL] !== to[PLUS_LOCK_GLOBAL]) {
    const others = changed.filter((key) => key !== PLUS_LOCK_GLOBAL);
    return to[PLUS_LOCK_GLOBAL] ? [...others, PLUS_LOCK_GLOBAL] : [PLUS_LOCK_GLOBAL, ...others];
  }
  const members = membersOf(authority.gateBuild, from, to).map(({ country, gated }) => ({ country, gated,
    floor: Math.min(daysBeforeLock(from, country, gated), daysBeforeLock(to, country, gated)) }));
  const safe = (policy: PlusLockPolicy) => members.every(({ country, gated, floor }) => daysBeforeLock(policy, country, gated) >= floor);
  const ordered = (policy: PlusLockPolicy, rest: readonly PlusLockEditableKey[]): PlusLockEditableKey[] | null => {
    if (rest.length === 0) return [];
    for (const key of rest) {
      const next = { ...policy, [key]: to[key] };
      const after = safe(next) ? ordered(next, rest.filter((item) => item !== key)) : null;
      if (after !== null) return [key, ...after];
    }
    return null;
  };
  return ordered(from, changed);
}

export type PlusLockCommand = { key: PlusLockEditableKey; value: boolean | number | string; expected_revision: number; reason: string; idempotency_key: string };
/**
 * One `dates_configuration_save` command per changed row, in a safe order, each fenced by its own revision and with its
 * own request key. None when no order is safe: the operator has to split the change (`plusLockSaveBlock`).
 */
export function plusLockPlan(authority: PlusLockAuthority, draft: PlusLockDraft, reason: string, mintKey: () => string): PlusLockCommand[] {
  const next = draftPolicy(draft, authority.days);
  return (plusLockSaveOrder(authority, draft) ?? []).map((key) => ({ key, value: wireValue(next, key), expected_revision: authority.revisions[key]!, reason, idempotency_key: mintKey() }));
}

const flag = (value: unknown): value is boolean => typeof value === "boolean";
/** The receipt of this command that also names the value that was sent (an empty map is `[]` or `{}` in Core's answer). */
function receiptOfValue(response: unknown, command: PlusLockCommand): boolean {
  if (!datesSettingSaveReceipt(response, command)) return false;
  const { value } = (response as { setting: { value: unknown } }).setting;
  if (command.key !== PLUS_LOCK_LIVE_EVENTS_OVERRIDES && command.key !== PLUS_LOCK_TRIGGER_DAYS_OVERRIDES) return value === command.value;
  const map = command.key === PLUS_LOCK_LIVE_EVENTS_OVERRIDES ? plusLockCountryMap(value, flag, false) : plusLockCountryMap(value, plusLockDayNumber, false);
  return map !== null && mapText(map) === command.value;
}
/**
 * What Core's answer means for one command. A first attempt is fenced by the row's revision; a repeat keeps its
 * request key, so only a receipt or a refusal Core raises without writing settles it. A receipt that names another
 * value than the one that was sent does not say what is stored: the outcome is unknown.
 */
export function plusLockVerdict(response: unknown, command: PlusLockCommand, retrying: boolean): DatesCommandOutcome {
  return datesCommandOutcome(response, receiptOfValue(response, command), retrying ? "kept" : "fresh");
}

/** The stored values after a command that Core confirmed: its row carries what was sent, one revision on. */
function applied(authority: PlusLockAuthority, { key, value, expected_revision }: PlusLockCommand): PlusLockAuthority {
  const switches = { ...authority.switches };
  let days = authority.days;
  if (key === PLUS_LOCK_GLOBAL) switches.global = value as boolean;
  else if (key === PLUS_LOCK_LIVE_EVENTS) switches.fallback = value as boolean;
  else if (key === PLUS_LOCK_LIVE_EVENTS_OVERRIDES) switches.overrides = JSON.parse(value as string);
  else if (days.status === "ready") days = key === PLUS_LOCK_TRIGGER_DAYS ? { ...days, fallback: value as number } : { ...days, overrides: JSON.parse(value as string) };
  return { ...authority, switches, days, revisions: { ...authority.revisions, [key]: expected_revision + 1 }, invalid: authority.invalid.filter((item) => item !== key) };
}

/**
 * This command could make the lock stricter for somebody. It is judged alone, whatever the card last read of the OTHER
 * rows, as they may have changed; its own row is fenced by its revision. A country that gets or loses an answer of its own
 * goes from or to the row of the countries without one, which may hold anything by now: so a country that gives up its 5
 * days counts, also where the general number was 10. What is left can only open events: the global switch turned off, a
 * default switch or a country set to free, a number raised, and a country that gives up the strictest answer there is.
 */
function canTighten(authority: PlusLockAuthority, command: PlusLockCommand): boolean {
  // A number of days beside days that cannot be read, which `storedPolicy` knows as 0: there is nothing to compare it with.
  if (!servedKeys(authority).includes(command.key)) return true;
  const row = (policy: PlusLockPolicy): Readonly<Record<string, boolean | number>> => { const value = policy[command.key]; return typeof value === "object" ? value : { "": value }; };
  const from = row(storedPolicy(authority)), to = row(storedPolicy(applied(authority, command)));
  /** Active days before the lock, as far as this row decides it. */
  const open = (value: boolean | number) => typeof value === "number" ? value : value ? 0 : Number.POSITIVE_INFINITY;
  // "Not at least as open" instead of "less open": a value that is no number is neither, and must count.
  return Object.keys({ ...from, ...to }).some((country) =>
    !((Object.hasOwn(to, country) ? open(to[country]) : 0) >= (Object.hasOwn(from, country) ? open(from[country]) : Number.POSITIVE_INFINITY)));
}

type PlusLockOutcome =
  | { kind: "saved" }
  /** `key` was refused, nothing of it was written; `saved` are the rows this save had already written. */
  | { kind: "refused"; error: string; key: PlusLockEditableKey; saved: readonly PlusLockEditableKey[] }
  | { kind: "unknown"; key: PlusLockEditableKey; saved: readonly PlusLockEditableKey[] }
  /**
   * Nothing more was sent, and the operator has to look first. Before a command of a save: the settings are not the ones it
   * was planned on (`changed`), or they could not be read (`unread`). Before a command in doubt was sent again, for the same
   * two reasons: it was dropped (`retryChanged`), or is still in doubt (`retryUnread`). `replaced`: the rows among
   * `saved` that hold something newer now, which is what the card shows instead of what the operator had entered.
   */
  | { kind: "review"; cause: "changed" | "unread" | "retryChanged" | "retryUnread"; saved: readonly PlusLockEditableKey[]; replaced: readonly PlusLockEditableKey[] };
export type PlusLockEditorState = {
  /** `null`: no configuration with the lock's rows was read yet. */
  authority: PlusLockAuthority | null;
  /** The `order` of the read that the stored values here come from; what this card has written since is added to them. */
  basis: number;
  draft: PlusLockDraft | null;
  reason: string;
  busy: boolean;
  /** The commands of the running save, the first one in flight; or the one command in doubt, re-sent as this very object. */
  queue: readonly PlusLockCommand[];
  /** Which attempt of the first command of `queue` is on its way, about to be sent, or in doubt: from the second one on it may be stored already. */
  attempts: number;
  /** The rows the running save has written so far, or the last one, while its rest is an unsaved edit. */
  saved: readonly PlusLockEditableKey[];
  /** The stored values here may be out of date (a repeated command, or a read without an answer): they are read again before anything new is planned. */
  check: boolean;
  outcome: PlusLockOutcome | null;
  /**
   * The stored values changed under unsaved edits, which are to be reviewed: `kept` - they are still here; `daysGone` -
   * the numbers of days among them are not, because the active days can no longer be read here.
   */
  rebased: "kept" | "daysGone" | null;
};
export const PLUS_LOCK_EDITOR_INITIAL: PlusLockEditorState = {
  authority: null, basis: 0, draft: null, reason: "", busy: false, queue: [], attempts: 0, saved: [], check: false, outcome: null, rebased: null,
};

export type PlusLockEditorAction =
  /** A configuration read answered with the lock's rows; `order`: which one. `force`: the operator asked to replace what is here. */
  | { type: "authority"; authority: PlusLockAuthority; order?: number; force: boolean }
  | { type: "edited"; draft: PlusLockDraft }
  | { type: "reason"; value: string }
  | { type: "saveStarted"; queue: readonly PlusLockCommand[] }
  | { type: "commandAnswered"; response: unknown }
  /** Save was pressed while the stored values may be out of date (`check`): a new plan waits for the read. */
  | { type: "checkStarted" }
  /** The answer of the read that `plusLockReadFirst` asked for; `null`: there was none. */
  | { type: "checked"; read: PlusLockRead | null };

/** The operator's hand is on the card: it no longer says what the stored values say. Includes a new row without a country, which is nothing to save. */
export const plusLockEdited = (state: PlusLockEditorState): boolean => state.authority !== null && state.draft !== null
  && meaning(state.draft) !== meaning(plusLockDraft(state.authority));
/** Unsaved edits or a save that is not settled: what a reload must not silently replace. */
export const plusLockHold = (state: PlusLockEditorState): boolean => state.queue.length > 0 || state.check || plusLockEdited(state);
/** A write is on its way or in doubt: the stored values here are the last confirmed ones, not what is in effect. */
export const plusLockUnconfirmed = (state: PlusLockEditorState): boolean => state.busy || state.queue.length > 0 || state.check;
/** What this console could not read of the settings beside the switches, or `null`: nothing that can make the lock stricter is planned or sent then. */
const unreadableOf = ({ days, gateBuild }: PlusLockAuthority): "daysUnreadable" | "buildUnreadable" | null =>
  days.status === "unreadable" ? "daysUnreadable" : gateBuild === null ? "buildUnreadable" : null;
/**
 * What a read says of the settings, as a text. Two reads that could not read the same thing have the same one: the card has
 * nothing new to show then (`met`). Whether the settings are the same ones is up to `sameSettings`.
 */
const identity = (authority: PlusLockAuthority) => JSON.stringify([servedKeys(authority).map((key) => wireValue(storedPolicy(authority), key)), authority.days.status,
  authority.days.status === "ready" ? [authority.days.minimum, authority.days.maximum] : null, authority.gateBuild,
  PLUS_LOCK_EDITABLE_KEYS.map((key) => authority.revisions[key] ?? null), authority.invalid]);
/** Two reads say the same settings. One that could not read all of them does not say what they are: it is equal to none, whatever the other one says. */
const sameSettings = (left: PlusLockAuthority, right: PlusLockAuthority): boolean =>
  unreadableOf(left) === null && unreadableOf(right) === null && identity(left) === identity(right);

/**
 * A running save has to read the settings now, before anything else: its next command can make the lock stricter (the
 * rule at the top), or there is nothing to send before they are known (`check`).
 */
export const plusLockReadFirst = ({ check, authority, queue }: PlusLockEditorState): boolean =>
  check || (authority !== null && queue.length > 0 && canTighten(authority, queue[0]));

/** The state whose stored values come from the read `order`. */
const basedOn = (state: PlusLockEditorState, order = 0): PlusLockEditorState => order === state.basis ? state : { ...state, basis: order };

/** The state after a read (`authority`); `before` and `draft` are the stored values and the edits the card had, `cause` what to call it if they have changed. */
function met(state: PlusLockEditorState, before: PlusLockAuthority, draft: PlusLockDraft, authority: PlusLockAuthority, cause: "changed" | "retryChanged" = "changed"): PlusLockEditorState {
  const changed = identity(before) !== identity(authority);
  if (!changed && !state.check) return state;
  const stored = plusLockDraft(before), live = plusLockDraft(authority), daysServed = authority.days.status === "ready";
  const next = { ...state, authority, check: false, draft: changed ? rebasedDraft(stored, draft, live, daysServed) : draft };
  const daysGone = before.days.status === "ready" && !daysServed && daysTyped(stored, draft);
  const edited = plusLockEdited(next);
  // Nothing of the operator's is left: what is stored replaces what was shown, and what was said of the last save is over.
  const kept = { ...next, draft: edited ? next.draft : live, rebased: !changed ? state.rebased : daysGone ? "daysGone" as const : edited ? "kept" as const : null };
  if (!state.check) return { ...kept, saved: edited ? state.saved : [], outcome: edited ? state.outcome : null };
  // In the middle of a save: go on only from what the card expects.
  const replaced = state.saved.filter((key) => servedKeys(authority).includes(key) && wireValue(storedPolicy(authority), key) !== wireValue(storedPolicy(before), key));
  return { ...kept, reason: edited ? state.reason : "", saved: edited && !changed ? state.saved : [],
    outcome: changed ? { kind: "review", cause, saved: state.saved, replaced } : edited ? null : { kind: "saved" } };
}

export function plusLockEditorReducer(state: PlusLockEditorState, action: PlusLockEditorAction): PlusLockEditorState {
  switch (action.type) {
    case "authority": {
      // Nothing replaces the editor under a running save, also not the operator's own "discard": the save would go on with
      // whatever is edited afterwards, unchecked. The button is disabled while a save runs; this holds before that redraw too.
      if (state.busy) return state;
      // The operator asked for what is stored: the edits, the reason and a command in doubt are dropped.
      if (action.force || state.authority === null || state.draft === null) return { ...PLUS_LOCK_EDITOR_INITIAL, authority: action.authority, basis: action.order ?? 0, draft: plusLockDraft(action.authority) };
      // The read a save has gone on from is no news after it, but older than its writes.
      if (action.order !== undefined && action.order <= state.basis) return state;
      // A command in doubt carries its own revision: nothing moves until it is settled. That a read failed is over, though.
      if (state.queue.length > 0) return state.outcome?.kind === "review" ? { ...state, outcome: { kind: "unknown", key: state.queue[0].key, saved: state.saved } } : state;
      return met(basedOn(state, action.order), state.authority, state.draft, action.authority);
    }
    case "edited": {
      if (state.busy || state.queue.length > 0 || state.authority === null) return state;
      const next = { ...state, draft: action.draft, outcome: state.outcome?.kind === "saved" ? null : state.outcome };
      // Everything taken back: there is no rest of an earlier save any more.
      return plusLockEdited(next) ? next : { ...next, saved: [] };
    }
    case "reason": return state.busy || state.queue.length > 0 ? state : { ...state, reason: action.value };
    case "saveStarted": {
      if (state.busy || state.check || action.queue.length === 0) return state;
      const retained = state.queue.length > 0 && state.queue[0] === action.queue[0];
      return { ...state, busy: true, outcome: null, rebased: null, queue: action.queue, attempts: retained ? state.attempts + 1 : 1 };
    }
    case "commandAnswered": {
      const [command, ...rest] = state.queue;
      if (command === undefined || state.authority === null) return { ...state, busy: false };
      const verdict = plusLockVerdict(action.response, command, state.attempts > 1);
      if (verdict.kind === "success") {
        const authority = applied(state.authority, command), saved = [...state.saved, command.key];
        // A repeat's receipt: what is stored now has to be read before the save goes on, or is said to be complete.
        if (state.attempts > 1) return { ...state, authority, saved, queue: [], attempts: 0, check: true };
        // The next command is due, for the first time.
        if (rest.length > 0) return { ...state, authority, saved, queue: rest, attempts: 1 };
        return { ...state, authority, draft: plusLockDraft(authority), saved: [], queue: [], attempts: 0, busy: false, reason: "", outcome: { kind: "saved" } };
      }
      if (verdict.kind === "refused") {
        // Nothing of this command and nothing after it was written; what went before it stays written.
        return { ...state, busy: false, queue: [], attempts: 0, saved: [], outcome: { kind: "refused", error: verdict.error, key: command.key, saved: state.saved } };
      }
      return { ...state, busy: false, queue: [command], outcome: { kind: "unknown", key: command.key, saved: state.saved } };
    }
    case "checkStarted": return state.authority !== null && !state.busy && state.queue.length === 0 ? { ...state, check: true, busy: true, outcome: null } : state;
    case "checked": {
      if (!state.busy || state.authority === null || state.draft === null) return state;
      const [command] = state.queue, repeat = state.attempts > 1, { read } = action;
      if (read?.status !== "ready") {
        // A command in doubt stays that, to be repeated later. Any other was never sent: it is an unsaved edit again.
        const kept = repeat ? { queue: state.queue, attempts: state.attempts - 1, check: false } : { queue: [], attempts: 0, check: true };
        return { ...state, ...kept, busy: false, outcome: { kind: "review", cause: repeat ? "retryUnread" : "unread", saved: state.saved, replaced: [] } };
      }
      const { authority } = read, here = { ...basedOn(state, read.order), busy: false, check: true };
      if (command === undefined) return met(here, state.authority, state.draft, authority);
      // A command in doubt may be stored already, and nothing else changed: then its repeat writes nothing and brings the receipt.
      const expected = repeat ? [state.authority, applied(state.authority, command)] : [state.authority];
      if (expected.some((item) => sameSettings(item, authority))) return { ...here, busy: true, check: false };
      return met({ ...here, queue: [], attempts: 0 }, state.authority, state.draft, authority, repeat ? "retryChanged" : "changed");
    }
  }
}

/**
 * Why no save and no repeat may start from this page now, whatever is edited or in doubt, or `null`. `unread`: the page's last
 * read failed (`canManage` is `null`: what this operator may do is not known either). `unreadable`: it had no readable
 * switches. Edits stay; the next good read lifts it.
 */
export const plusLockReadBlock = (canManage: boolean | null, read: PlusLockRead): "unread" | "unreadable" | null =>
  canManage === null ? "unread" : read.status !== "ready" ? "unreadable" : null;

/**
 * `split`: in every order the rows would for a moment lock somebody more strictly than before and after the save.
 * `daysUnreadable`, `buildUnreadable`: one of the rows could make the lock stricter, while nobody can say after how many days
 * it would close, or on which app builds it closes in every country.
 */
type PlusLockSaveBlock = "readOnly" | "clean" | "split" | NonNullable<ReturnType<typeof unreadableOf>> | "reason" | PlusLockDraftIssue;
/** Why nothing can be saved now, or `null`. */
export function plusLockSaveBlock(state: PlusLockEditorState, canManage: boolean, known: ReadonlySet<string> | null): PlusLockSaveBlock | null {
  if (!canManage) return "readOnly";
  // The retained command is re-sent exactly as it was; nothing on the page can block or change it.
  if (state.queue.length > 0) return null;
  if (state.authority === null || state.draft === null) return "clean";
  const issue = plusLockDraftIssue(state.draft, state.authority.days, known);
  if (issue !== null) return issue;
  if (plusLockChangedKeys(state.authority, state.draft).length === 0) return "clean";
  if (plusLockSaveOrder(state.authority, state.draft) === null) return "split";
  const { authority } = state, unreadable = unreadableOf(authority);
  if (unreadable !== null && plusLockPlan(authority, state.draft, "", () => "").some((command) => canTighten(authority, command))) return unreadable;
  return state.reason.trim().length < PLUS_LOCK_REASON_MIN ? "reason" : null;
}

/**
 * The commands to send now: the retained one while an outcome is in doubt (the same object, so the same request key and
 * value), a new plan otherwise. Empty: nothing may be sent, also not before the current settings were read (`check`).
 */
export function plusLockSaveQueue(state: PlusLockEditorState, canManage: boolean, known: ReadonlySet<string> | null, mintKey: () => string): readonly PlusLockCommand[] {
  if (state.busy || state.check || state.authority === null || state.draft === null || plusLockSaveBlock(state, canManage, known) !== null) return [];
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
  return (body.key === PLUS_LOCK_TRIGGER_DAYS_OVERRIDES ? plusLockCountryMap(map, plusLockDayNumber, true) : plusLockCountryMap(map, flag, true)) === null ? null : body;
}
