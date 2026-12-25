import { forcedStorefrontName, isForcedStorefront } from "@/lib/forcedVerification";

/**
 * "Live and upcoming events need PLUS" (AreYouIn -> Configuration): what Core stores and what is in effect.
 * D-154 / D-154d (T-941, T-947) the switches; D-172 the gate build; D-173 (T-993) the active days
 * (team/handoffs/areyouin-active-days-paywall.md, sections 2 and 4). The editor is lib/datesPlusLockEditor.ts,
 * the card components/DatesPlusLockCard.tsx.
 *
 * Three switch rows:
 * - `dates_plus_lock_global` (`boolean`, default off): off = nobody is locked anywhere, whatever the rows below say.
 * - `dates_plus_lock_live_events` (`boolean`, default off): the value of the countries without their own setting.
 * - `dates_plus_lock_live_events_overrides` (`storefront_overrides`, default `{"CAN":true,"GBR":true,"USA":true}`):
 *   per country, ISO alpha-3 -> on (PLUS needed) / off (free).
 * One row this console only shows: `plus_gates_from_build` (`integer`, default 0 = no build rule). While the global
 * switch is on, a request of that app build or a later one is locked in EVERY country: the two country rows above
 * decide only for older builds.
 * Two rows of the active days, D-173: when a member the switches lock really meets the lock.
 * - `dates_plus_lock_trigger_days` (`integer`): active days before the paywall, 0 = at once.
 * - `dates_plus_lock_trigger_days_overrides` (`storefront_integer_overrides`): the same number per country; it goes by
 *   the member's country on every build, also on the builds that are locked in every country.
 * A member's country is their current location's, else their signup location's, else their App Store country
 * (D-154d); Core resolves it, the console only names it in the help.
 *
 * Core serves the switches and the gate build to the lock console selector `3`, and the days only to a console that
 * also sends the active-days selector (lib/datesAdminContract.ts). So a Core from before the active days, or one
 * rolled back to it, still serves the switches: the card then has no days, and says that the lock closes at once.
 *
 * A read this console cannot vouch for (a switch row missing, a duplicate, another type, a value of the wrong shape)
 * is "unreadable": shown as such, never as off. Days that cannot be read leave the switches readable, but they are not "no
 * active days": until they can be read, or are not served at all, the card saves nothing that could make the lock stricter.
 * The same of a gate build that cannot be read, and that is not "no build rule" (0). Core serves it with the switches, always:
 * a read without its row does not say that there is no rule, only that nobody knows here.
 */

export const PLUS_LOCK_GLOBAL = "dates_plus_lock_global";
export const PLUS_LOCK_LIVE_EVENTS = "dates_plus_lock_live_events";
export const PLUS_LOCK_LIVE_EVENTS_OVERRIDES = "dates_plus_lock_live_events_overrides";
export const PLUS_GATES_FROM_BUILD = "plus_gates_from_build";
export const PLUS_LOCK_TRIGGER_DAYS = "dates_plus_lock_trigger_days";
export const PLUS_LOCK_TRIGGER_DAYS_OVERRIDES = "dates_plus_lock_trigger_days_overrides";
const PLUS_LOCK_SWITCH_KEYS = [PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES] as const;
const PLUS_LOCK_DAYS_KEYS = [PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES] as const;
/** Every row that belongs to the lock card and to no other list of the page. */
export const PLUS_LOCK_SETTING_KEYS = [...PLUS_LOCK_SWITCH_KEYS, PLUS_GATES_FROM_BUILD, ...PLUS_LOCK_DAYS_KEYS] as const;
type PlusLockSettingKey = (typeof PLUS_LOCK_SETTING_KEYS)[number];
export const isPlusLockSettingKey = (key: unknown): key is PlusLockSettingKey =>
  typeof key === "string" && (PLUS_LOCK_SETTING_KEYS as readonly string[]).includes(key);
/**
 * The rows the card saves, in the order a save prefers (D-173, section 5): the numbers before the switches, the global
 * switch last. Which order a save really takes depends on what it changes: `plusLockSaveOrder`.
 */
export const PLUS_LOCK_EDITABLE_KEYS = [PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, PLUS_LOCK_LIVE_EVENTS_OVERRIDES,
  PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_GLOBAL] as const;
export type PlusLockEditableKey = (typeof PLUS_LOCK_EDITABLE_KEYS)[number];

const MAX_OVERRIDES = 512;
type CountrySwitchKeys = readonly [string, string, string];
export const SUPPORTER_OFFER_SETTING_KEYS = ["plus_supporter_offer_global", "plus_supporter_offer", "plus_supporter_offer_overrides"] as const;
export const isSupporterOfferSettingKey = (key: unknown): boolean =>
  typeof key === "string" && (SUPPORTER_OFFER_SETTING_KEYS as readonly string[]).includes(key);

type CountrySwitchRow = { key: string; type: string; value: unknown; effective_value: unknown; valid: boolean; revision: number };
/** What is in effect: the global switch, the value of the countries without their own setting, and the per-country map. */
export type CountrySwitchValues = { global: boolean; fallback: boolean; overrides: Readonly<Record<string, boolean>> };
export type CountrySwitchRead<Row extends CountrySwitchRow = CountrySwitchRow> =
  /** This Core serves none of the rows (a Core that does not know the console selector, or a request without it). */
  | { status: "absent" }
  /** Something this console cannot read as the stored state. */
  | { status: "unreadable" }
  /** The three rows, as Core sent them (for the editors), and what is in effect. */
  | { status: "ready"; global: Row; fallback: Row; overrides: Row; values: CountrySwitchValues };

/** The active days before the paywall: the number, the countries with their own, and the bounds Core serves. */
export type PlusLockDays =
  /** Core serves neither row: a Core from before the active days, or one rolled back to it. */
  | { status: "absent" }
  /** One of the two only, or a number this console cannot read: the days are not shown, the switches are. */
  | { status: "unreadable" }
  | { status: "ready"; fallback: number; overrides: Readonly<Record<string, number>>; minimum: number; maximum: number };
export type PlusLockAuthority = {
  /** Of a row Core reports as invalid, what is in effect instead of the stored value; the same for the days. */
  switches: CountrySwitchValues;
  days: PlusLockDays;
  /**
   * From this app build on the lock applies in every country; 0: no build rule. `null`: Core did not say (readably), which is
   * no value: it is not equal to anything, nor to the `null` of another read (`sameSettings` in lib/datesPlusLockEditor.ts).
   */
  gateBuild: number | null;
  /** The revision of each row the card can save; the days' only while they are `ready`. */
  revisions: Readonly<Partial<Record<PlusLockEditableKey, number>>>;
  /** The rows whose stored value Core reports as invalid: the next save writes them whatever else changed. */
  invalid: readonly PlusLockEditableKey[];
};
/** `order`: which of the page's reads this is (lib/orderedReads.ts); only the page knows it. */
export type PlusLockRead = ({ status: "absent" } | { status: "unreadable" } | { status: "ready"; authority: PlusLockAuthority }) & { order?: number };

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const storefront = (code: string) => /^[A-Z]{3}$/.test(code) && code !== "ALL";

const switchValue = (value: unknown): value is boolean => typeof value === "boolean";
/** A number of days as JSON carries it. Core's bounds are the editor's to check, on what the operator types. */
export const plusLockDayNumber = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/** A country map, keys sorted. Core's empty PHP map is `[]` on a read; what the browser sends is always an object. */
export function plusLockCountryMap<T>(value: unknown, item: (entry: unknown) => entry is T, fromBrowser: boolean): Record<string, T> | null {
  if (Array.isArray(value)) return !fromBrowser && value.length === 0 ? {} : null;
  if (!record(value) || Object.keys(value).length > MAX_OVERRIDES) return null;
  const map: Record<string, T> = {};
  for (const code of Object.keys(value).sort()) {
    const entry = value[code];
    if (!storefront(code) || !item(entry)) return null;
    map[code] = entry;
  }
  return map;
}
const overridesMap = (value: unknown, fromEditor: boolean) => plusLockCountryMap(value, switchValue, fromEditor);

/** Every row of one key, whatever its shape; what is done with a missing or a second one is the caller's. */
const rowsOf = (settings: unknown[], keys: readonly string[]) => settings.filter((row): row is Record<string, unknown> => record(row) && typeof row.key === "string" && keys.includes(row.key));
const rowBound = (row: Record<string, unknown>, type: string) => row.type === type && plusLockDayNumber(row.revision) && typeof row.valid === "boolean";

/**
 * The lock's rows out of the configuration read's `settings` (the whole list, as Core served it). A row is bound on
 * its key, its type, its revision and the shape of its value. Of a row Core reports as not valid (`valid: false`, the
 * stored value is raw) the card shows `effective_value`, Core's own reading of it (a switch off, no country listed so
 * that every country has the general value, the built-in number of days), which is what members get.
 */
export function plusLockSettings(settings: unknown): PlusLockRead {
  const switches = countrySwitchSettings(settings, PLUS_LOCK_SWITCH_KEYS, false);
  if (switches.status === "unreadable" || !Array.isArray(settings)) return { status: "unreadable" };
  // No Core serves the build or the days without the switches: such a read is not "no lock here".
  if (switches.status === "absent") return { status: rowsOf(settings, PLUS_LOCK_SETTING_KEYS).length === 0 ? "absent" : "unreadable" };
  const { days, rows: dayRows } = activeDays(settings);
  const rows = new Map<string, Pick<CountrySwitchRow, "revision" | "valid">>([[PLUS_LOCK_GLOBAL, switches.global], [PLUS_LOCK_LIVE_EVENTS, switches.fallback],
    [PLUS_LOCK_LIVE_EVENTS_OVERRIDES, switches.overrides], ...dayRows]);
  return { status: "ready", authority: { switches: switches.values, days, gateBuild: gateBuild(settings),
    revisions: Object.fromEntries([...rows].map(([key, row]) => [key, row.revision])),
    invalid: PLUS_LOCK_EDITABLE_KEYS.filter((key) => rows.get(key)?.valid === false) } };
}

type DayRows = Array<[PlusLockEditableKey, Pick<CountrySwitchRow, "revision" | "valid">]>;
function activeDays(settings: unknown[]): { days: PlusLockDays; rows: DayRows } {
  const served = rowsOf(settings, PLUS_LOCK_DAYS_KEYS);
  if (served.length === 0) return { days: { status: "absent" }, rows: [] };
  const row = (key: string, type: string) => served.find((item) => item.key === key && rowBound(item, type));
  const number = row(PLUS_LOCK_TRIGGER_DAYS, "integer"), countries = row(PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, "storefront_integer_overrides");
  if (served.length === 2 && number && countries) {
    const inEffect = (item: Record<string, unknown>) => item.valid ? item.value : item.effective_value;
    const fallback = inEffect(number), overrides = plusLockCountryMap(inEffect(countries), plusLockDayNumber, false), { minimum, maximum } = number;
    if (plusLockDayNumber(fallback) && overrides !== null && plusLockDayNumber(minimum) && plusLockDayNumber(maximum) && minimum <= maximum) {
      const bound = (item: Record<string, unknown>) => ({ revision: item.revision as number, valid: item.valid as boolean });
      return { days: { status: "ready", fallback, overrides, minimum, maximum },
        rows: [[PLUS_LOCK_TRIGGER_DAYS, bound(number)], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, bound(countries)]] };
    }
  }
  return { days: { status: "unreadable" }, rows: [] };
}

/** The gate build in effect. Not served, served twice or not a build number: `null`, and the card says that it does not know. */
function gateBuild(settings: unknown[]): number | null {
  const rows = rowsOf(settings, [PLUS_GATES_FROM_BUILD]);
  if (rows.length !== 1 || !rowBound(rows[0], "integer")) return null;
  const build = rows[0].valid ? rows[0].value : rows[0].effective_value;
  return plusLockDayNumber(build) ? build : null;
}

export function supporterOfferSettings<Row extends CountrySwitchRow = CountrySwitchRow>(settings: unknown): CountrySwitchRead<Row> {
  return countrySwitchSettings<Row>(settings, SUPPORTER_OFFER_SETTING_KEYS, true);
}

function countrySwitchSettings<Row extends CountrySwitchRow>(settings: unknown, keys: CountrySwitchKeys, requireValid: boolean): CountrySwitchRead<Row> {
  if (!Array.isArray(settings)) return { status: "unreadable" };
  const rows = settings.filter((row): row is Record<string, unknown> => record(row) && typeof row.key === "string" && keys.includes(row.key));
  if (rows.length === 0) return { status: "absent" };
  const [globalKey, fallbackKey, overridesKey] = keys;
  const found = new Map<string, Row>();
  const switches = new Map<string, boolean>();
  let overrides: Record<string, boolean> | null = null;
  for (const row of rows) {
    const key = row.key as string;
    if (found.has(key) || row.type !== (key === overridesKey ? "storefront_overrides" : "boolean")
      || !Number.isSafeInteger(row.revision) || (row.revision as number) < 0
      || typeof row.valid !== "boolean" || (requireValid && !row.valid)) return { status: "unreadable" };
    const value = row.valid ? row.value : row.effective_value;
    if (key === overridesKey) {
      overrides = overridesMap(value, false);
      if (overrides === null || (requireValid && (Object.keys(overrides).some((code) => !isForcedStorefront(code))
        || JSON.stringify(overrides) !== JSON.stringify(overridesMap(row.effective_value, false))))) return { status: "unreadable" };
    } else {
      if (typeof value !== "boolean" || (requireValid && row.effective_value !== value)) return { status: "unreadable" };
      switches.set(key, value);
    }
    found.set(key, row as unknown as Row);
  }
  const global = found.get(globalKey), fallback = found.get(fallbackKey), map = found.get(overridesKey);
  const globalOn = switches.get(globalKey), fallbackOn = switches.get(fallbackKey);
  if (!global || !fallback || !map || globalOn === undefined || fallbackOn === undefined || overrides === null) return { status: "unreadable" };
  return { status: "ready", global, fallback, overrides: map, values: { global: globalOn, fallback: fallbackOn, overrides } };
}

/**
 * The `value` of a `dates_configuration_save` of one of the supporter offer's three rows, from the generic editor's
 * input: a switch as a JSON boolean, the per-country map as the JSON text of an alpha-3 -> boolean map (keys sorted),
 * as Core's writer reads it. `null`: not a value of the row (nothing is sent). Core checks again.
 */
export function supporterOfferSaveValue(key: string, raw: string): boolean | string | null {
  const [globalKey, fallbackKey, overridesKey] = SUPPORTER_OFFER_SETTING_KEYS;
  if (key === globalKey || key === fallbackKey) return raw === "true" ? true : raw === "false" ? false : null;
  if (key !== overridesKey || raw.length > 16000) return null;
  const map = editorOverrides(raw);
  return map === null || Object.keys(map).some((code) => !isForcedStorefront(code)) ? null : JSON.stringify(map);
}

function editorOverrides(raw: string): Record<string, boolean> | null {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  return overridesMap(parsed, true);
}

/** The countries' names, in the operator's language, alphabetical in it. A code the ISO table does not know stays a code. */
function countryNames(codes: readonly string[], locale: string): string[] {
  const collator = new Intl.Collator(locale === "hu" ? "hu" : "en", { sensitivity: "base" });
  return codes.map((code) => forcedStorefrontName(code, locale)).sort((left, right) => collator.compare(left, right));
}

/** One line of the card's summary: a message under `datesAdmin.configuration.plusLock` and what it names. */
export type PlusLockSummaryLine =
  | { message: "summaryOff" }
  | { message: "summaryGate"; build: number }
  /** `builds`: the app builds the line is about - all of them, those before the gate build, or (`null`) Core did not say. */
  | { message: "summaryEverywhere" | "summaryNowhere" | "summaryNeededIn" | "summaryFreeIn"; builds: "all" | { before: number } | null;
    /** The countries the message names, localized and comma-separated ("" for the messages without countries). */
    countries: string }
  | { message: "summaryDays"; days: number; countries: Array<{ name: string; days: number }> };

/**
 * What is stored and in effect, in up to three lines.
 * - The global switch off: off everywhere, and nothing else matters.
 * - The gate build and later: every country, also one that is set to free. No line without a build rule.
 * - The builds before it (every build without a rule): the countries whose own setting differs from the value of the
 *   countries without one, and that value for everywhere else. An override equal to that value changes nothing for
 *   anyone, so it is not named.
 * - The active days, which go by the member's country on every build: the number, and the countries where it differs.
 *   Only when Core serves them, and only where somebody can meet the lock.
 */
export function plusLockSummary({ switches, days, gateBuild: build }: Pick<PlusLockAuthority, "switches" | "days" | "gateBuild">, locale: string): PlusLockSummaryLine[] {
  if (!switches.global) return [{ message: "summaryOff" }];
  const lines: PlusLockSummaryLine[] = build ? [{ message: "summaryGate", build }] : [];
  const exceptions = Object.keys(switches.overrides).filter((code) => switches.overrides[code] !== switches.fallback);
  const message = exceptions.length === 0 ? switches.fallback ? "summaryEverywhere" : "summaryNowhere" : switches.fallback ? "summaryFreeIn" : "summaryNeededIn";
  lines.push({ message, builds: build === null ? null : build === 0 ? "all" : { before: build }, countries: countryNames(exceptions, locale).join(", ") });
  if (days.status !== "ready" || (build === 0 && message === "summaryNowhere")) return lines;
  const collator = new Intl.Collator(locale === "hu" ? "hu" : "en", { sensitivity: "base" });
  lines.push({ message: "summaryDays", days: days.fallback, countries: Object.entries(days.overrides).filter(([, own]) => own !== days.fallback)
    .map(([code, own]) => ({ name: forcedStorefrontName(code, locale), days: own })).sort((left, right) => collator.compare(left.name, right.name)) });
  return lines;
}

/**
 * The countries the supporter offer's per-country text lists, each with its name beside its code, in the order of the codes;
 * `null` while the text is not a map this console would send (the save says why). `known: false` marks a code the
 * ISO table does not know (Core refuses it).
 */
export function supporterOfferListed(raw: string, locale: string): Array<{ code: string; name: string; known: boolean; on: boolean }> | null {
  if (raw.length > 16000) return null;
  const map = editorOverrides(raw);
  if (map === null) return null;
  return Object.entries(map).map(([code, on]) => {
    const known = isForcedStorefront(code);
    return { code, name: known ? forcedStorefrontName(code, locale) : code, known, on };
  });
}

/** Count only countries where the effective invitation differs from the country default. */
export function supporterOfferSummary(values: CountrySwitchValues): { message: "everywhere" | "nowhere" | "offIn" | "onIn"; count: number } {
  const count = values.global ? Object.values(values.overrides).filter((value) => value !== values.fallback).length : 0;
  if (count === 0) return { message: values.global && values.fallback ? "everywhere" : "nowhere", count };
  return { message: values.fallback ? "offIn" : "onIn", count };
}
