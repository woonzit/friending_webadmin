import { readFileSync } from "node:fs";
import { projectDatesAdminBody } from "../../lib/datesAdminProjection.ts";
import {
  PLUS_GATES_FROM_BUILD, PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES,
} from "../../lib/datesPlusLock.ts";

/**
 * The rows of the PLUS lock for tests.
 *
 * GENUINE: Core's configuration read with the intake selector (54 rows, the leaderboard's four last).
 * DERIVED, until Core's corpus captures them: the lock's six rows, in the row shape of that read (the leaderboard's
 * switch and its overrides) and with the types, defaults and bounds of Core's definitions - the switches and the gate
 * build at Core dd556095 (`DatesPlusLockPolicy`, `PlusGateBuildPolicy`), the active days as
 * team/handoffs/areyouin-active-days-paywall.md, section 4, defines them.
 */
export const CONFIGURATION = JSON.parse(readFileSync(new URL("../fixtures/dates_event_intake_admin_wire/admin-configuration.json", import.meta.url), "utf8"));
const genuine = (key: string) => (CONFIGURATION.settings as Array<Record<string, unknown>>).find((row) => row.key === key)!;
/** PLUS needed in Canada, the United Kingdom and the United States while nothing is stored. */
export const CODE_DEFAULT_OVERRIDES = { CAN: true, GBR: true, USA: true };
type Row = Record<string, unknown>;
const row = (template: string, patch: Row): Row => ({ ...genuine(template), effective_value: patch.value, valid: true, revision: 0, ...patch });

export const switchRows = ({ global = false, fallback = false, overrides = CODE_DEFAULT_OVERRIDES }: { global?: unknown; fallback?: unknown; overrides?: unknown } = {}, revisions = [0, 0, 0]): Row[] => [
  row("dates_suggestion_leaderboard_enabled", { key: PLUS_LOCK_GLOBAL, value: global, revision: revisions[0] }),
  row("dates_suggestion_leaderboard_enabled", { key: PLUS_LOCK_LIVE_EVENTS, value: fallback, revision: revisions[1] }),
  row("dates_suggestion_leaderboard_enabled_overrides", { key: PLUS_LOCK_LIVE_EVENTS_OVERRIDES, value: overrides, default_value: CODE_DEFAULT_OVERRIDES, revision: revisions[2] }),
];
export const buildRow = (value: unknown = 0, revision = 0): Row =>
  row("dates_suggestion_leaderboard_enabled", { key: PLUS_GATES_FROM_BUILD, type: "integer", value, default_value: 0, minimum: 0, maximum: 100000, revision });
export const dayRows = (days: unknown = 10, countries: unknown = [], revisions = [0, 0]): Row[] => [
  row("dates_suggestion_leaderboard_enabled", { key: PLUS_LOCK_TRIGGER_DAYS, type: "integer", value: days, default_value: 10, minimum: 0, maximum: 100, revision: revisions[0] }),
  row("dates_suggestion_leaderboard_enabled_overrides", { key: PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, type: "storefront_integer_overrides", value: countries, default_value: [], minimum: 0, maximum: 100, revision: revisions[1] }),
];
/** All six, as Core serves them to the lock selector 3 and the active-days selector 1. `days: null`: a Core without the active days. */
export const lockRows = ({ global, fallback, overrides, build = 0, days = 10, countryDays = [], revisions = [0, 0, 0, 0, 0, 0] }:
  { global?: unknown; fallback?: unknown; overrides?: unknown; build?: unknown; days?: unknown; countryDays?: unknown; revisions?: number[] } = {}): Row[] =>
  [...switchRows({ global, fallback, overrides }, revisions), buildRow(build, revisions[3]), ...(days === null ? [] : dayRows(days, countryDays, revisions.slice(4)))];

/** The configuration read as the browser receives it (the bridge's projection), with the given rows after Core's 54. */
export const readWith = (extra: unknown[]) =>
  (projectDatesAdminBody("dates_configuration", { ...CONFIGURATION, settings: [...CONFIGURATION.settings, ...extra] }) as { settings: any[] }).settings;
