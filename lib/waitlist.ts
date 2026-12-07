import { policyExactObject } from "./policyWire";

export const WAITLIST_ACTIONS = [
  "waitlist_areas", "waitlist_area", "waitlist_area_save", "waitlist_setting_save",
  "waitlist_message_preview", "waitlist_message_send", "waitlist_campaigns", "waitlist_open",
  "waitlist_announce_preview", "waitlist_announce", "waitlist_open_preview", "waitlist_command_status", "waitlist_campaign_close",
] as const;
export type WaitlistAction = typeof WAITLIST_ACTIONS[number];
export const waitlistAction = (value: string): value is WaitlistAction => (WAITLIST_ACTIONS as readonly string[]).includes(value);

type Guard<T> = (value: unknown) => value is T;
type Guarded<G> = G extends Guard<infer T> ? T : never;
function shape<S extends Record<string, Guard<unknown>>>(fields: S): Guard<{ [K in keyof S]: Guarded<S[K]> }> {
  return (value): value is { [K in keyof S]: Guarded<S[K]> } => {
    const obj = policyExactObject(value, Object.keys(fields));
    return !!obj && Object.entries(fields).every(([k, check]) => check(obj[k]));
  };
}
function list<T>(check: Guard<T>, max: number): Guard<T[]> {
  return (value): value is T[] => Array.isArray(value) && value.length <= max && value.every(check);
}
function nullable<T>(check: Guard<T>): Guard<T | null> {
  return (value): value is T | null => value === null || check(value);
}
function oneOf<const T extends readonly (string | number)[]>(...values: T): Guard<T[number]> {
  return (v): v is T[number] => values.some(item => item === v);
}
const string = (max: number): Guard<string> => (v): v is string => typeof v === "string" && [...v].length <= max;
const pattern = (re: RegExp): Guard<string> => (v): v is string => typeof v === "string" && re.test(v);
const int = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const positive = (v: unknown): v is number => int(v) && v > 0;
const decimal = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const bool = (v: unknown): v is boolean => typeof v === "boolean";
const areaKey = pattern(/^wla_[a-f0-9]{32}$/);
const uuid = pattern(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
const oid = pattern(/^[a-f0-9]{24}$/);
const audit = pattern(/^aud_[a-f0-9-]+$/);
const reasonCode = pattern(/^[a-z][a-z0-9_-]{1,90}$/);
export const CHANNELS = ["push", "sms", "email"] as const;
export type Channel = typeof CHANNELS[number];
export const STATUSES = ["waiting", "goal_reached", "researching", "announced"] as const;
const channel = oneOf(...CHANNELS);
const availability = oneOf("available", "unavailable", "opted_out", "channel_absent", "banned", "not_migrated");
const reach = { push: int, sms: int, email: int };
const displayName = (v: unknown): v is string => typeof v === "string";
export function waitlistMemberName(name: string, fallback: string): string {
  const clean = name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  return [...clean].slice(0, 100).join("") || fallback;
}
const delivery = shape({ reachable: int, push: int, email: int, none: int, moderated: int, deleted: int, early_notice: int, moved: int, left: int });
export type LaunchDelivery = Guarded<typeof delivery>;
const member = shape({ uid: positive, display_name: displayName, verified: bool, supporter: bool,
  joined_at: int, source: oneOf("card", "early_area"), last_seen: int,
  channels: shape({ push: availability, sms: availability, email: availability }) });
const area = shape({ area_key: areaKey, label: string(160), label_override: nullable(string(160)), country: string(120),
  country_code: nullable(pattern(/^[A-Z]{2}$/)), signups: int, last_7_days: int, first_joined_at: nullable(int),
  goal: int, goal_override: nullable(int), revision: int, reach: shape(reach), status: oneOf(...STATUSES),
  nearest: nullable(shape({ label: string(160), miles: decimal })), covered: bool });
const settings = shape({ enabled: bool, goal_default: int, switch_revision: int, goal_revision: int });
const budget = shape({ month: string(16), cap_micro_usd: int, spent_micro_usd: int, reserved_micro_usd: int,
  research_spent_micro_usd: int, research_stop_at_micro_usd: int, research_paused: bool, remaining_micro_usd: int,
  research_remaining_micro_usd: int });
const events = shape({ live: int, upcoming: int, complete: bool });
const scope = shape({ kind: oneOf("city", "radius"), radius_km: nullable(decimal) });
const campaign = { campaign_id: oid, actor: string(320), channel, reason: string(500), created_at: int,
  status: oneOf("pending", "completed", "abandoned"), audit_id: audit, close_at: nullable(int),
  closure: nullable(shape({ by: string(320), at: int, reason: string(500), audit_id: audit })), resume: nullable(shape({ request_id: uuid, preview_id: uuid })), counts: shape({ sent: int, queued: int, skipped: int, failed: int }),
  results: list(shape({ uid: positive, display_name: displayName, outcome: oneOf("sent", "queued", "skipped", "failed"), reason: nullable(reasonCode) }), 100) };
const version = { contract_version: oneOf(1) };
const receipt = { audit_id: audit, replayed: bool };
const value = (v: unknown): v is boolean | number => bool(v) || int(v);
const override = (v: unknown): v is number | string | null => v === null || int(v) || string(160)(v);
export const ANSWERS = {
  waitlist_areas: shape({ ...version, can_write: bool, settings, totals_scope: oneOf("global", "location"), totals: shape({ areas: int, signups: int, goal_reached: int, ...reach }),
    matching: int, page: positive, page_size: positive, has_more: bool, audit_id: nullable(audit), rows: list(area, 5000) }),
  waitlist_area: shape({ ...version, area, members: list(member, 25), page: positive, page_size: oneOf(25), has_more: bool, events,
    announcement: nullable(shape({ state: oneOf("requested", "running", "done"), requested_at: int, completed_at: nullable(int), events_complete: bool,
      delivery })),
    opening: shape({ revision: int, scope, cadence_hours: positive, budget, refusal: nullable(reasonCode) }) }),
  waitlist_setting_save: shape({ ...version, ...receipt, setting: shape({ key: oneOf("dates_waitlist", "dates_waitlist_goal_default"), value, revision: positive }) }),
  waitlist_area_save: shape({ ...version, ...receipt, area_key: areaKey, field: oneOf("goal_override", "label_override"), value: override, revision: positive }),
  waitlist_message_preview: shape({ ...version, preview_id: uuid, expires_at: int,
    rendered: shape({ subject: string(200), body: string(50000), format: oneOf("plain_text", "sanitized_html") }),
    counts: shape({ available: int, opted_out: int, channel_absent: int, banned: int, not_migrated: int, left_area: int, waiting_for_window: int, no_usable_zone: int }),
    remaining: shape({ overall: int, sms_push: int }) }),
  waitlist_message_send: shape({ ...version, ...campaign, replayed: bool }),
  waitlist_campaigns: shape({ ...version, rows: list(shape(campaign), 20), page: positive, has_more: bool }),
  waitlist_command_status: shape({ ...version, state: oneOf("absent", "pending", "completed", "abandoned"), budget: nullable(budget) }),
  waitlist_campaign_close: shape({ ...version, ...receipt, campaign_id: oid }),
  waitlist_open_preview: shape({ ...version, area_key: areaKey, scope_token: pattern(/^[a-f0-9]{64}$/), revision: int,
    scope, city: string(160), region: string(160), cadence_hours: positive, budget }),
  waitlist_open: shape({ ...version, ...receipt, research_area_id: pattern(/^rar_[a-f0-9-]+$/), budget }),
  waitlist_announce_preview: shape({ ...version, area_key: areaKey, announced: bool, announced_at: nullable(int), events,
    delivery }),
  waitlist_announce: shape({ ...version, ...receipt, area_key: areaKey, announcement_id: pattern(/^wan_[a-f0-9]{32}$/), announced_at: int }),
};
export type Answer<A extends WaitlistAction> = Guarded<typeof ANSWERS[A]>;
export type Area = Guarded<typeof area>;
export type Member = Guarded<typeof member>;
export type Campaign = Answer<"waitlist_campaigns">["rows"][number];
export function waitlistAnnouncementRefusal(announced: boolean, counts: Guarded<typeof events>): string | null {
  if (announced) return "dates-waitlist-already-announced";
  if (counts.live + counts.upcoming > 0) return null;
  return counts.complete ? "dates-waitlist-area-has-no-events" : "dates-waitlist-events-unconfirmed";
}
export function waitlistData<A extends WaitlistAction>(action: A, value: unknown): Answer<A> | null {
  const valid: Guard<Answer<A>> = ANSWERS[action] as Guard<Answer<A>>;
  function legacyName(row: unknown): unknown {
    if (!row || typeof row !== "object" || !("display_name" in row)) return row;
    return { ...row, display_name: typeof row.display_name === "string" ? row.display_name : "" };
  }
  if (value && typeof value === "object") {
    if (action === "waitlist_area" && "members" in value && Array.isArray(value.members)) {
      value = { ...value, members: value.members.map(legacyName) };
    } else if (action === "waitlist_message_send" && "results" in value && Array.isArray(value.results)) {
      value = { ...value, results: value.results.map(legacyName) };
    } else if (action === "waitlist_campaigns" && "rows" in value && Array.isArray(value.rows)) {
      value = { ...value, rows: value.rows.map(row => row && Array.isArray(row.results) ? { ...row, results: row.results.map(legacyName) } : row) };
    }
  }
  return valid(value) ? value : null;
}

const FIELDS: Record<WaitlistAction, readonly string[]> = {
  waitlist_areas: ["q", "country", "status", "sort", "page"], waitlist_area: ["area_key", "page"],
  waitlist_campaigns: ["area_key", "page", "campaign_id"], waitlist_announce_preview: ["area_key"],
  waitlist_area_save: ["area_key", "field", "value", "expected_revision", "request_id", "reason"],
  waitlist_setting_save: ["key", "value", "expected_revision", "request_id", "reason"],
  waitlist_message_preview: ["area_key", "channel", "audience", "uids", "subject", "body"],
  waitlist_message_send: ["area_key", "preview_id", "request_id", "reason"], waitlist_open_preview: ["area_key"],
  waitlist_command_status: ["operation", "request_id"], waitlist_campaign_close: ["area_key", "campaign_id", "request_id", "reason"],
  waitlist_open: ["area_key", "scope_token", "expected_revision", "request_id", "reason"],
  waitlist_announce: ["area_key", "request_id", "reason"],
};
export function waitlistBody(action: WaitlistAction, body: Record<string, unknown>): Record<string, string> | null {
  const result: Record<string, string> = { contract_version: "1" };
  if (!policyExactObject(body, FIELDS[action])) return null;
  for (const [key, val] of Object.entries(body)) {
    if (typeof val !== "string" || val.length > (key === "body" ? 100000 : key === "uids" ? 1200 : 1000)) return null;
    result[key] = val;
  }
  if (("area_key" in body && !areaKey(body.area_key)) || ("request_id" in body && !uuid(body.request_id))
    || ("preview_id" in body && !uuid(body.preview_id)) || ("page" in body && !/^[1-9][0-9]{0,3}$/.test(result.page))) return null;
  return result;
}

export const WAITLIST_REFUSALS = new Set([
  "admin-revoked", "admin-session-invalid", "admin-write-required",
  "budget_paused", "dates-admin-capability-required", "dates-admin-command-in-progress",
  "dates-admin-idempotency-conflict", "dates-admin-idempotency-invalid", "dates-admin-reason-invalid",
  "dates-admin-reason-required", "dates-admin-revision-required", "dates-admin-stale-revision",
  "dates-configuration-key-invalid", "dates-configuration-key-managed-elsewhere", "dates-configuration-value-invalid", "dates-research-place-invalid",
  "dates-research-place-unavailable", "dates-research-values-invalid", "dates-waitlist-already-announced", "dates-waitlist-area-has-no-events",
  "dates-waitlist-area-unknown", "dates-waitlist-events-unconfirmed", "dates-waitlist-goal-invalid",
  "dates-waitlist-label-invalid", "dates-waitlist-request-invalid", "dates-waitlist-unavailable",
  "discovery_bound_exceeded", "outbound-message-audit-reason-invalid", "outbound-message-audit-write-failed",
  "outbound-message-body-invalid", "outbound-message-channel-invalid", "outbound-message-content-source-invalid",
  "outbound-message-contract-version-invalid", "outbound-message-cursor-invalid", "outbound-message-history-read-required",
  "outbound-message-html-invalid", "outbound-message-message-id-invalid", "outbound-message-not-found",
  "outbound-message-parameter-invalid", "outbound-message-partial-invalid", "outbound-message-preview-conflict",
  "outbound-message-preview-expired", "outbound-message-preview-id-invalid", "outbound-message-rate-limited",
  "outbound-message-read-failed", "outbound-message-receipt-write-failed", "outbound-message-recipient-conflict",
  "outbound-message-recipient-limit", "outbound-message-recipient-read-failed", "outbound-message-request-id-conflict",
  "outbound-message-request-id-invalid", "outbound-message-request-in-progress", "outbound-message-revision-invalid",
  "outbound-message-send-required", "outbound-message-stored-invalid", "outbound-message-subject-invalid",
  "outbound-message-template-conflict", "outbound-message-template-id-invalid", "outbound-message-template-not-found",
  "outbound-message-template-revision-invalid", "outbound-message-uids-invalid", "outbound-message-write-failed",
  "research_off", "section_unavailable", "unauthorized",
  "waitlist-area-covered", "waitlist-area-limit", "waitlist-campaign-busy",
  "waitlist-campaign-closed", "waitlist-campaign-lease-active", "waitlist-campaign-unknown",
  "waitlist-empty-audience", "waitlist-input-invalid", "waitlist-open-scope-changed",
  "waitlist-place-unresolved", "waitlist-preview-expired", "waitlist-research-limit",
  "waitlist-selection-changed", "waitlist-signup-limit", "waitlist-unavailable",
]);
export function waitlistReply(action: WaitlistAction, raw: unknown, status: number) {
  const fixed = { message: 200, status: 200, can_send: 0 };
  const success = policyExactObject(raw, ["success", "status_code", "data", ...Object.keys(fixed)]);
  if (success && status === 200 && success.success === true && success.status_code === 200
    && Object.entries(fixed).every(([k,v]) => success[k] === v)) {
    const data = waitlistData(action, success.data);
    return data ? { success: true as const, status_code: 200, data, ...fixed } : null;
  }
  const refused = policyExactObject(raw, ["success", "status_code", "error", ...Object.keys(fixed)]);
  return refused && refused.success === false && refused.status_code === status && status >= 400 && status <= 599
    && Object.entries(fixed).every(([k,v]) => refused[k] === v) && typeof refused.error === "string" && WAITLIST_REFUSALS.has(refused.error)
    ? { success: false as const, status_code: status, error: refused.error, ...fixed } : null;
}

export function normalizeWaitlistProxyBody(action: string, fields: Record<string, unknown>) {
  return waitlistAction(action) ? waitlistBody(action, fields) : undefined;
}

export function normalizeWaitlistResponse(action: string, raw: unknown, status: number, fields: Record<string, string>, viewer: boolean) {
  if (!waitlistAction(action)) return null;
  const reply = waitlistReply(action, raw, status);
  if (!reply?.success) return reply;
  const data = reply.data;
  if ("can_write" in data && viewer && data.can_write) return null;
  if ("area" in data && (data.area.area_key !== fields.area_key || (viewer && data.members.some(member =>
    CHANNELS.some(channel => !["available", "unavailable"].includes(member.channels[channel])))))) return null;
  if ("area_key" in data && data.area_key !== fields.area_key) return null;
  const exposesPrivateReason = (row: Campaign) => row.results.some(result => result.reason !== "unavailable"
    && (result.outcome === "skipped" || availability(result.reason)));
  if ("results" in data && viewer && exposesPrivateReason(data)) return null;
  if ("rows" in data && !("can_write" in data) && data.rows.some(row =>
    (row.resume !== null && (viewer || row.status !== "pending")) || (viewer && exposesPrivateReason(row)))) return null;
  if ("page" in data && data.page !== Number(fields.page || 1)) return null;
  if ("can_write" in data && action === "waitlist_areas" && (data.page_size !== 20 || data.rows.length > 20 || data.audit_id !== null)) return null;
  if ("rows" in data && action === "waitlist_campaigns" && fields.campaign_id
    && (data.rows.length !== 1 || !("campaign_id" in data.rows[0]) || data.rows[0].campaign_id !== fields.campaign_id)) return null;
  if ("setting" in data && data.setting.key !== fields.key) return null;
  if ("field" in data && data.field !== fields.field) return null;
  return reply;
}
