import { forcedStorefrontName, isForcedStorefront } from "@/lib/forcedVerification";

/**
 * D-154 / D-154d (T-941, T-947): "Live and upcoming events need PLUS" (AreYouIn -> Configuration).
 *
 * Three rows of the Dates configuration (team/handoffs/areyouin-plus-lock-countries.md, "Console contract";
 * team/handoffs/areyouin-plus-lock-contract.md, section 8), in the order Core serves them:
 * - `dates_plus_lock_global` (`boolean`, default off): the global switch. Off = nobody is locked anywhere,
 *   whatever the two rows below say.
 * - `dates_plus_lock_live_events` (`boolean`, default off): the value of the countries without their own setting.
 * - `dates_plus_lock_live_events_overrides` (`storefront_overrides`, default `{"CAN":true,"GBR":true,"USA":true}`):
 *   per country, ISO alpha-3 -> On (PLUS needed) / Off (free).
 * A member's country is their current location's, else their signup location's, else their App Store country
 * (D-154d); Core resolves it, the console only names it in the help.
 *
 * Core serves the rows only to a request carrying the intake selector AND the PLUS lock console selector `2`
 * (lib/datesAdminContract.ts), after the leaderboard's four rows. The page shows them as one control of their own,
 * each row with the generic editor and saved with the audited writer like every other row
 * (`dates_configuration_save`: expected revision, reason, idempotency key).
 *
 * A Core that does not know selector 2 serves none of the rows: the control is absent. A read this console cannot
 * vouch for (a row missing, a duplicate, another type, a value of the wrong shape) is "unreadable": shown as such,
 * never as Off.
 */

export const PLUS_LOCK_GLOBAL = "dates_plus_lock_global";
export const PLUS_LOCK_LIVE_EVENTS = "dates_plus_lock_live_events";
export const PLUS_LOCK_LIVE_EVENTS_OVERRIDES = "dates_plus_lock_live_events_overrides";
export const PLUS_LOCK_SETTING_KEYS = [PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES] as const;
type PlusLockSettingKey = (typeof PLUS_LOCK_SETTING_KEYS)[number];
export const isPlusLockSettingKey = (key: unknown): key is PlusLockSettingKey =>
  typeof key === "string" && (PLUS_LOCK_SETTING_KEYS as readonly string[]).includes(key);

const MAX_OVERRIDES = 512;
type CountrySwitchKeys = readonly [string, string, string];
export const SUPPORTER_OFFER_SETTING_KEYS = ["plus_supporter_offer_global", "plus_supporter_offer", "plus_supporter_offer_overrides"] as const;
export const isSupporterOfferSettingKey = (key: unknown): boolean =>
  typeof key === "string" && (SUPPORTER_OFFER_SETTING_KEYS as readonly string[]).includes(key);

type PlusLockRow = { key: string; type: string; value: unknown; effective_value: unknown; valid: boolean; revision: number };
/** What is in effect: the global switch, the value of the countries without their own setting, and the per-country map. */
export type PlusLockValues = { global: boolean; fallback: boolean; overrides: Readonly<Record<string, boolean>> };
export type PlusLockRead<Row extends PlusLockRow = PlusLockRow> =
  /** This Core serves none of the rows (a Core that does not know selector 2, or a request without the selector). */
  | { status: "absent" }
  /** Something this console cannot read as the stored state. */
  | { status: "unreadable" }
  /** The three rows, as Core sent them (for the editors), and what is in effect. */
  | { status: "ready"; global: Row; fallback: Row; overrides: Row; values: PlusLockValues };

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const storefront = (code: string) => /^[A-Z]{3}$/.test(code) && code !== "ALL";

/** A country map of booleans, keys sorted. Core's empty PHP map is `[]` on a read; what the editor sends is always an object. */
function overridesMap(value: unknown, fromEditor: boolean): Record<string, boolean> | null {
  if (Array.isArray(value)) return !fromEditor && value.length === 0 ? {} : null;
  if (!record(value) || Object.keys(value).length > MAX_OVERRIDES) return null;
  const map: Record<string, boolean> = {};
  for (const code of Object.keys(value).sort()) {
    const entry = value[code];
    if (!storefront(code) || typeof entry !== "boolean") return null;
    map[code] = entry;
  }
  return map;
}

/**
 * The three rows out of the configuration read's `settings` (the whole list, as Core served it). A row is bound on
 * its key, its type, its revision and the shape of its value. Of a row Core reports as not valid (`valid: false`, the
 * stored value is raw) the control shows `effective_value`, Core's fail-closed reading of it (off / no override),
 * which is what members get.
 */
export function plusLockSettings<Row extends PlusLockRow = PlusLockRow>(settings: unknown): PlusLockRead<Row> {
  return countrySwitchSettings<Row>(settings, PLUS_LOCK_SETTING_KEYS, false);
}

export function supporterOfferSettings<Row extends PlusLockRow = PlusLockRow>(settings: unknown): PlusLockRead<Row> {
  return countrySwitchSettings<Row>(settings, SUPPORTER_OFFER_SETTING_KEYS, true);
}

function countrySwitchSettings<Row extends PlusLockRow>(settings: unknown, keys: CountrySwitchKeys, requireValid: boolean): PlusLockRead<Row> {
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
 * The `value` of a `dates_configuration_save` of one of the three rows, from the generic editor's input: a switch as
 * a JSON boolean, the per-country map as the JSON text of an alpha-3 -> boolean map (keys sorted), as Core's writer
 * reads it. `null`: not a value of the row (nothing is sent). Core checks again, including that each code is a
 * country it knows.
 */
export function plusLockSaveValue(key: string, raw: string): boolean | string | null {
  return countrySwitchSaveValue(key, raw, PLUS_LOCK_SETTING_KEYS);
}

export function supporterOfferSaveValue(key: string, raw: string): boolean | string | null {
  return countrySwitchSaveValue(key, raw, SUPPORTER_OFFER_SETTING_KEYS, true);
}

function countrySwitchSaveValue(key: string, raw: string, [globalKey, fallbackKey, overridesKey]: CountrySwitchKeys, knownCountries = false): boolean | string | null {
  if (key === globalKey || key === fallbackKey) return raw === "true" ? true : raw === "false" ? false : null;
  if (key !== overridesKey || raw.length > 16000) return null;
  const map = editorOverrides(raw);
  return map === null || (knownCountries && Object.keys(map).some((code) => !isForcedStorefront(code))) ? null : JSON.stringify(map);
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

/** The message of the card's one-line summary ("Now: ...") under `datesAdmin.configuration.plusLock`, and its countries. */
export type PlusLockSummary = {
  message: "summaryOff" | "summaryEverywhere" | "summaryNowhere" | "summaryNeededIn" | "summaryFreeIn";
  /** The countries the message names, localized and comma-separated ("" for the messages without countries). */
  countries: string;
};

/**
 * What is in effect, in one line: off everywhere (global switch Off); otherwise the countries whose own setting
 * differs from the value of the countries without one, and that value for everywhere else. An override equal to that
 * value changes nothing for anyone, so it is not named.
 */
export function plusLockSummary(values: PlusLockValues, locale: string): PlusLockSummary {
  if (!values.global) return { message: "summaryOff", countries: "" };
  const exceptions = Object.keys(values.overrides).filter((code) => values.overrides[code] !== values.fallback);
  if (exceptions.length === 0) return { message: values.fallback ? "summaryEverywhere" : "summaryNowhere", countries: "" };
  return { message: values.fallback ? "summaryFreeIn" : "summaryNeededIn", countries: countryNames(exceptions, locale).join(", ") };
}

/**
 * The countries the per-country editor's text lists, each with its name beside its code, in the order of the codes;
 * `null` while the text is not a map this console would send (the save says why). `known: false` marks a code the
 * ISO table does not know (Core refuses it).
 */
export function plusLockOverridesListed(raw: string, locale: string): Array<{ code: string; name: string; known: boolean; on: boolean }> | null {
  if (raw.length > 16000) return null;
  const map = editorOverrides(raw);
  if (map === null) return null;
  return Object.entries(map).map(([code, on]) => {
    const known = isForcedStorefront(code);
    return { code, name: known ? forcedStorefrontName(code, locale) : code, known, on };
  });
}

/** Count only countries where the effective invitation differs from the country default. */
export function supporterOfferSummary(values: PlusLockValues): { message: "everywhere" | "nowhere" | "offIn" | "onIn"; count: number } {
  const count = values.global ? Object.values(values.overrides).filter((value) => value !== values.fallback).length : 0;
  if (count === 0) return { message: values.global && values.fallback ? "everywhere" : "nowhere", count };
  return { message: values.fallback ? "offIn" : "onIn", count };
}
