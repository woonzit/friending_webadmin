/**
 * D-154 (T-941): "Live and upcoming events need PLUS" (AreYouIn -> Configuration).
 *
 * Two rows of the Dates configuration (team/handoffs/areyouin-plus-lock-contract.md,
 * section 8): the default switch (`boolean`, default off) and a map of storefront
 * (ISO alpha-3) overrides (`storefront_overrides`, default `{}`), the same pair as
 * the external-events switch. Core serves them only to a request carrying the intake
 * selector AND the PLUS lock console selector (lib/datesAdminContract.ts), after the
 * leaderboard's four rows. The page shows them as one control of their own, each row
 * with the generic editor and saved with the audited writer like every other row
 * (`dates_configuration_save`: expected revision, reason, idempotency key).
 *
 * A Core from before the lock serves neither row: the control is absent. A read
 * this console cannot vouch for (one row without the other, a duplicate, another
 * type, a value of the wrong shape) is "unreadable": shown as such, never as Off.
 */

export const PLUS_LOCK_LIVE_EVENTS = "dates_plus_lock_live_events";
export const PLUS_LOCK_LIVE_EVENTS_OVERRIDES = "dates_plus_lock_live_events_overrides";
export const PLUS_LOCK_SETTING_KEYS = [PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES] as const;
type PlusLockSettingKey = (typeof PLUS_LOCK_SETTING_KEYS)[number];
export const isPlusLockSettingKey = (key: unknown): key is PlusLockSettingKey =>
  typeof key === "string" && (PLUS_LOCK_SETTING_KEYS as readonly string[]).includes(key);

const MAX_OVERRIDES = 512;
const ROW_TYPES: Record<PlusLockSettingKey, string> = { [PLUS_LOCK_LIVE_EVENTS]: "boolean", [PLUS_LOCK_LIVE_EVENTS_OVERRIDES]: "storefront_overrides" };

type PlusLockRow = { key: string; type: string; value: unknown; effective_value: unknown; valid: boolean; revision: number };
export type PlusLockValues = { enabled: boolean; overrides: Readonly<Record<string, boolean>> };
export type PlusLockRead<Row extends PlusLockRow = PlusLockRow> =
  /** This Core serves neither row (a Core from before the lock, or a request without the selector). */
  | { status: "absent" }
  /** Something this console cannot read as the stored state. */
  | { status: "unreadable" }
  /** Both rows, as Core sent them (for the editors), and what is in effect. */
  | { status: "ready"; enabled: Row; overrides: Row; values: PlusLockValues };

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const storefront = (code: string) => /^[A-Z]{3}$/.test(code) && code !== "ALL";

/** A storefront map of booleans, keys sorted. Core's empty PHP map is `[]` on a read; what the editor sends is always an object. */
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
 * The two rows out of the configuration read's `settings` (the whole list, as
 * Core served it). A row is bound on its key, its type, its revision and the
 * shape of its value. Of a row Core reports as not valid (`valid: false`, the
 * stored value is raw) the control shows `effective_value`, Core's fail-closed
 * reading of it (off / no override), which is what members get.
 */
export function plusLockSettings<Row extends PlusLockRow = PlusLockRow>(settings: unknown): PlusLockRead<Row> {
  if (!Array.isArray(settings)) return { status: "unreadable" };
  const rows = settings.filter((row): row is Record<string, unknown> => record(row) && isPlusLockSettingKey(row.key));
  if (rows.length === 0) return { status: "absent" };
  const found: Partial<Record<PlusLockSettingKey, Row>> = {};
  let enabled: boolean | null = null, overrides: Record<string, boolean> | null = null;
  for (const row of rows) {
    const key = row.key as PlusLockSettingKey;
    if (Object.hasOwn(found, key) || row.type !== ROW_TYPES[key] || !Number.isSafeInteger(row.revision) || (row.revision as number) < 0
      || typeof row.valid !== "boolean") return { status: "unreadable" };
    const value = row.valid ? row.value : row.effective_value;
    if (key === PLUS_LOCK_LIVE_EVENTS) {
      if (typeof value !== "boolean") return { status: "unreadable" };
      enabled = value;
    } else {
      overrides = overridesMap(value, false);
      if (overrides === null) return { status: "unreadable" };
    }
    found[key] = row as unknown as Row;
  }
  if (enabled === null || overrides === null || !found[PLUS_LOCK_LIVE_EVENTS] || !found[PLUS_LOCK_LIVE_EVENTS_OVERRIDES]) return { status: "unreadable" };
  return { status: "ready", enabled: found[PLUS_LOCK_LIVE_EVENTS], overrides: found[PLUS_LOCK_LIVE_EVENTS_OVERRIDES], values: { enabled, overrides } };
}

/**
 * The `value` of a `dates_configuration_save` of one of the two rows, from the
 * generic editor's input: the switch as a JSON boolean, the overrides as the
 * JSON text of an alpha-3 -> boolean map (keys sorted), as Core's writer reads
 * it. `null`: not a value of the row (nothing is sent). Core checks again,
 * including that each code is a storefront it knows.
 */
export function plusLockSaveValue(key: string, raw: string): boolean | string | null {
  if (key === PLUS_LOCK_LIVE_EVENTS) return raw === "true" ? true : raw === "false" ? false : null;
  if (key !== PLUS_LOCK_LIVE_EVENTS_OVERRIDES || raw.length > 16000) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  const map = overridesMap(parsed, true);
  return map === null ? null : JSON.stringify(map);
}
