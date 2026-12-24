import { readFileSync } from "node:fs";
import { projectDatesAdminBody } from "../../lib/datesAdminProjection.ts";
import {
  PLUS_GATES_FROM_BUILD, PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES,
} from "../../lib/datesPlusLock.ts";

/**
 * The rows of the PLUS lock for tests.
 *
 * GENUINE: Core's configuration read with the intake selector (54 rows, the leaderboard's four last), and the lock's six
 * rows of the read with the lock selector 3 and the active-days selector 1 as well (docs/WIRE_CORPUS_PINNING.md,
 * "Active days console corpus"; the bodies themselves are read in tests/datesActiveDaysWire.test.mts).
 * DERIVED: those six rows with the values and revisions a test asks for.
 */
export const CONFIGURATION = JSON.parse(readFileSync(new URL("../fixtures/dates_event_intake_admin_wire/admin-configuration.json", import.meta.url), "utf8"));
const LOCK_ROWS = JSON.parse(readFileSync(new URL("../fixtures/dates_active_days_wire/console-configuration-read.json", import.meta.url), "utf8")).settings as Row[];
/** PLUS needed in Canada, the United Kingdom and the United States while nothing is stored. */
export const CODE_DEFAULT_OVERRIDES = { CAN: true, GBR: true, USA: true };
type Row = Record<string, unknown>;
const row = (key: string, value: unknown, revision: number): Row => ({ ...LOCK_ROWS.find((item) => item.key === key)!, value, effective_value: value, revision });

export const switchRows = ({ global = false, fallback = false, overrides = CODE_DEFAULT_OVERRIDES }: { global?: unknown; fallback?: unknown; overrides?: unknown } = {}, revisions = [0, 0, 0]): Row[] => [
  row(PLUS_LOCK_GLOBAL, global, revisions[0]), row(PLUS_LOCK_LIVE_EVENTS, fallback, revisions[1]), row(PLUS_LOCK_LIVE_EVENTS_OVERRIDES, overrides, revisions[2]),
];
export const buildRow = (value: unknown = 0, revision = 0): Row => row(PLUS_GATES_FROM_BUILD, value, revision);
export const dayRows = (days: unknown = 10, countries: unknown = [], revisions = [0, 0]): Row[] => [
  row(PLUS_LOCK_TRIGGER_DAYS, days, revisions[0]), row(PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, countries, revisions[1]),
];
/** All six, as Core serves them to the lock selector 3 and the active-days selector 1. `days: null`: a Core without the active days. */
export const lockRows = ({ global, fallback, overrides, build = 0, days = 10, countryDays = [], revisions = [0, 0, 0, 0, 0, 0] }:
  { global?: unknown; fallback?: unknown; overrides?: unknown; build?: unknown; days?: unknown; countryDays?: unknown; revisions?: number[] } = {}): Row[] =>
  [...switchRows({ global, fallback, overrides }, revisions), buildRow(build, revisions[3]), ...(days === null ? [] : dayRows(days, countryDays, revisions.slice(4)))];

/** The configuration read as the browser receives it (the bridge's projection), with the given rows after Core's 54. */
export const readWith = (extra: unknown[]) =>
  (projectDatesAdminBody("dates_configuration", { ...CONFIGURATION, settings: [...CONFIGURATION.settings, ...extra] }) as { settings: any[] }).settings;
