import { datesSettingSaveReceipt } from "./datesCommandReceipts";

export const TRAVEL_GATE_KEY = "travel_plus_gate_global";
export const TRAVEL_GATE_METRICS = ["plus_members", "free_with_trip", "free_hometown_change_left"] as const;
type Counts = Record<(typeof TRAVEL_GATE_METRICS)[number], number>;
type Fields = Record<string, unknown>;
export type TravelGateCommand = { key: typeof TRAVEL_GATE_KEY; value: boolean; expected_revision: number; reason: string; idempotency_key: string };
const object = (value: unknown): value is Fields => value !== null && typeof value === "object" && !Array.isArray(value);
const natural = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const switchRow = (enabled: boolean, revision: number, updated_at: number | null) => ({
  key: TRAVEL_GATE_KEY, type: "boolean", value: enabled, effective_value: enabled, effective_scope: "global", effective_by_storefront: null,
  default_value: false, minimum: null, maximum: null, allowed_values: null, system_owned: true, deletable: false as const,
  valid: true, revision, updated_at,
});
export type TravelGateRead = { status: "absent" } | { status: "unreadable" } | {
  status: "ready"; row: ReturnType<typeof switchRow>;
  block: { schema_version: 1; enabled: boolean; revision: number; can_write: boolean; counts: Counts };
};

export function readTravelGate(configuration: unknown): TravelGateRead {
  if (!object(configuration) || !Array.isArray(configuration.settings)) return { status: "unreadable" };
  const rows = configuration.settings.filter((item): item is Fields => object(item) && item.key === TRAVEL_GATE_KEY);
  if (!rows.length && !Object.hasOwn(configuration, "travel_plus_gate")) return { status: "absent" };
  const block = configuration.travel_plus_gate, row = rows[0];
  if (rows.length !== 1 || !object(block) || block.schema_version !== 1 || typeof block.enabled !== "boolean"
    || !natural(block.revision) || typeof block.can_write !== "boolean" || !object(block.counts)
    || row.type !== "boolean" || row.valid !== true || row.revision !== block.revision
    || row.value !== block.enabled || row.effective_value !== block.enabled || row.default_value !== false
    || row.effective_scope !== "global" || row.system_owned !== true || row.deletable !== false
    || (row.updated_at !== null && !natural(row.updated_at))) return { status: "unreadable" };
  const { plus_members, free_with_trip, free_hometown_change_left } = block.counts;
  if (!natural(plus_members) || !natural(free_with_trip) || !natural(free_hometown_change_left)) return { status: "unreadable" };
  return { status: "ready", row: switchRow(block.enabled, block.revision, row.updated_at),
    block: { schema_version: 1, revision: block.revision, enabled: block.enabled, can_write: block.can_write,
      counts: { plus_members, free_with_trip, free_hometown_change_left } } };
}

export function travelGateCommand(body: unknown): TravelGateCommand | null {
  const fields = ["key", "value", "expected_revision", "reason", "idempotency_key"];
  if (!object(body) || Object.keys(body).some(key => !fields.includes(key)) || body.key !== TRAVEL_GATE_KEY || typeof body.value !== "boolean"
    || !natural(body.expected_revision) || typeof body.reason !== "string" || body.reason.trim().length < 3 || body.reason.trim().length > 1000
    || typeof body.idempotency_key !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/.test(body.idempotency_key)) return null;
  return { key: TRAVEL_GATE_KEY, value: body.value, expected_revision: body.expected_revision, reason: body.reason.trim(), idempotency_key: body.idempotency_key };
}

export function normalizeDatesTravelGateProxyBody(action: string, body: Fields): Fields | null | undefined {
  if (action === "dates_configuration") return {};
  if (action === "dates_configuration_save" && body.key === TRAVEL_GATE_KEY) return travelGateCommand(body);
  return undefined;
}

export function travelGateReceipt(response: unknown, command: TravelGateCommand): boolean {
  return datesSettingSaveReceipt(response, command) && object(response) && object(response.setting) && response.setting.value === command.value;
}

/** Replace the generic opaque setting value with the parsed boolean before sending the configuration to the browser. */
export function projectTravelGate(action: string, projected: unknown, sent: Fields): unknown {
  if (!object(projected) || projected.success !== true) return projected;
  if (action === "dates_configuration_save" && sent.key === TRAVEL_GATE_KEY) {
    const command = travelGateCommand(sent);
    return command && travelGateReceipt(projected, command) ? projected : undefined;
  }
  if (action !== "dates_configuration" || !Array.isArray(projected.settings)) return projected;
  const travel = readTravelGate(projected);
  if (travel.status === "absent") return projected;
  const settings = projected.settings.flatMap(row => !object(row) || row.key !== TRAVEL_GATE_KEY ? [row] : travel.status === "ready" ? [travel.row] : []);
  return { ...projected, settings, travel_plus_gate: travel.status === "ready" ? travel.block : null };
}
