export const DIDIT_ATTEMPT_ACTION = "didit_attempt_list";
export const DIDIT_STATES = ["needs_decision", "in_progress", "declined", "expired", "start_refused", "verified"] as const;
export const DIDIT_FILTERS = ["all", ...DIDIT_STATES, "didnt_go_through"] as const;
export const DIDIT_STEPS = ["passed", "in_review", "declined", "not_reached"] as const;
export const DIDIT_REASONS = ["document_unreadable", "document_unsupported", "document_not_original", "document_data_mismatch", "selfie_failed", "face_not_matched", "other"] as const;
export type DiditState = typeof DIDIT_STATES[number];
export type DiditFilter = typeof DIDIT_FILTERS[number];
export type DiditStep = typeof DIDIT_STEPS[number] | null;
export type DiditCapability = { contract_version: 1; ready: true; can_read: boolean; can_grant: boolean };
export type DiditRequest = { contract_version: 1; state: DiditFilter; limit: number; cursor: string };
export type DiditAttempt = {
  attempt_id: string; uid: number; display_name: string | null; member_exists: boolean;
  started_at: number; state: DiditState; steps: { document: DiditStep; selfie: DiditStep; face_match: DiditStep };
  reason: typeof DIDIT_REASONS[number] | null; decided_by: "automatic" | "manual" | null;
  summary_observed_at: number | null; declines_this_month: number | null; decline_limit: 3;
  decline_limit_applies: boolean; session_number: number | null; didit_url: string | null;
};
export type DiditList = {
  contract_version: 1; state: DiditFilter; limit: number; evaluated_at: number; can_grant: boolean;
  counts: Record<"all" | DiditState, number>;
  recent_start_refused: { since: number; count: number; latest_at: number | null };
  items: DiditAttempt[]; next_cursor: string | null;
};
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function exact(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function integer(value: unknown, min = 0, max = 2147483647): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
function memberOf<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === "string" && values.includes(value as T);
}
export function diditCapability(value: unknown): DiditCapability | null {
  if (!object(value) || !exact(value, ["contract_version", "ready", "can_read", "can_grant"])
    || value.contract_version !== 1 || value.ready !== true || typeof value.can_read !== "boolean"
    || typeof value.can_grant !== "boolean" || (value.can_grant && !value.can_read)) return null;
  return { contract_version: 1, ready: true, can_read: value.can_read, can_grant: value.can_grant };
}
export function diditProxyAuthorized(action: string, membership: unknown): boolean | undefined {
  if (action !== DIDIT_ATTEMPT_ACTION) return undefined;
  return object(membership) && diditCapability(membership.didit_attempts)?.can_read === true;
}
function cursor(value: unknown): value is string {
  return typeof value === "string" && value.length <= 512 && /^[A-Za-z0-9_-]+$/.test(value);
}
export function normalizeDiditBody(action: string, body: Record<string, unknown>): DiditRequest | null | undefined {
  if (action !== DIDIT_ATTEMPT_ACTION) return undefined;
  if (Object.keys(body).some(key => !["state", "limit", "cursor"].includes(key))) return null;
  const state = body.state ?? "all", limit = body.limit ?? 25, after = body.cursor ?? "";
  if ((Object.hasOwn(body, "state") && body.state === null) || (Object.hasOwn(body, "limit") && body.limit === null)
    || (Object.hasOwn(body, "cursor") && body.cursor === null) || !memberOf(state, DIDIT_FILTERS)
    || !integer(limit, 1, 100) || (after !== "" && !cursor(after))) return null;
  return { contract_version: 1, state, limit, cursor: after as string };
}
function consoleUrl(value: unknown): value is string {
  const id = "[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}";
  return typeof value === "string" && new RegExp(`^https://business\\.didit\\.me/console/${id}/${id}/kyc/verifications/${id}$`).test(value);
}
const ITEM_KEYS = ["attempt_id", "uid", "display_name", "member_exists", "started_at", "state", "steps", "reason", "decided_by",
  "summary_observed_at", "declines_this_month", "decline_limit", "decline_limit_applies", "session_number", "didit_url"] as const;
function parseItem(value: unknown, now: number): DiditAttempt | null {
  if (!object(value) || !exact(value, ITEM_KEYS) || typeof value.attempt_id !== "string" || !/^[a-f0-9]{48}$/.test(value.attempt_id)
    || !integer(value.uid, 1) || typeof value.member_exists !== "boolean" || !integer(value.started_at, 1, now)
    || !memberOf(value.state, DIDIT_STATES) || !object(value.steps) || !exact(value.steps, ["document", "selfie", "face_match"])
    || Object.values(value.steps).some(step => step !== null && !memberOf(step, DIDIT_STEPS))
    || (value.reason !== null && !memberOf(value.reason, DIDIT_REASONS))
    || (value.decided_by !== null && !memberOf(value.decided_by, ["automatic", "manual"]))
    || (value.summary_observed_at !== null && !integer(value.summary_observed_at, value.started_at, now))
    || (value.declines_this_month !== null && !integer(value.declines_this_month)) || value.decline_limit !== 3
    || typeof value.decline_limit_applies !== "boolean" || (value.session_number !== null && !integer(value.session_number, 1))
    || (value.didit_url !== null && !consoleUrl(value.didit_url))
    || (value.display_name !== null && (typeof value.display_name !== "string" || value.display_name.trim() !== value.display_name
      || value.display_name.length === 0 || Array.from(value.display_name).length > 160 || /[\x00-\x1f\x7f]/.test(value.display_name)))) return null;
  if ((!value.member_exists && (value.display_name !== null || value.didit_url !== null || value.declines_this_month !== null || value.decline_limit_applies))
    || (value.member_exists && value.declines_this_month === null)
    || (value.state !== "verified" && value.state !== "declined" && value.decided_by !== null)
    || (value.summary_observed_at === null && (Object.values(value.steps).some(v => v !== null) || value.reason !== null || value.decided_by !== null))
    || (value.state === "verified" && value.reason !== null)) return null;
  // All keys and nested values have been checked; reconstruct to keep the bridge projection closed.
  return Object.fromEntries(ITEM_KEYS.map(key => [key, key === "steps" ? { ...value.steps as DiditAttempt["steps"] } : value[key]])) as DiditAttempt;
}
export function diditFilterStates(state: DiditFilter): readonly DiditState[] {
  return state === "all" ? DIDIT_STATES : state === "didnt_go_through" ? ["declined", "expired", "start_refused"] : [state];
}
export function parseDiditList(value: unknown, request: DiditRequest): DiditList | null {
  if (!object(value) || !exact(value, ["contract_version", "state", "limit", "evaluated_at", "can_grant", "counts", "recent_start_refused", "items", "next_cursor"])
    || value.contract_version !== 1 || value.state !== request.state || value.limit !== request.limit
    || !integer(value.evaluated_at, 172801) || typeof value.can_grant !== "boolean" || !object(value.counts)
    || !exact(value.counts, ["all", ...DIDIT_STATES]) || Object.values(value.counts).some(v => !integer(v))
    || !object(value.recent_start_refused) || !exact(value.recent_start_refused, ["since", "count", "latest_at"])
    || value.recent_start_refused.since !== value.evaluated_at - 172800 || !integer(value.recent_start_refused.count)
    || !Array.isArray(value.items) || value.items.length > request.limit
    || (value.next_cursor !== null && (!cursor(value.next_cursor) || value.next_cursor === request.cursor || value.items.length !== request.limit))) return null;
  const counts = value.counts as DiditList["counts"], recent = value.recent_start_refused as DiditList["recent_start_refused"];
  if (counts.all !== DIDIT_STATES.reduce((sum, state) => sum + counts[state], 0) || recent.count > counts.start_refused
    || (recent.count === 0 ? recent.latest_at !== null : !integer(recent.latest_at, recent.since as number, value.evaluated_at))) return null;
  const items: DiditAttempt[] = [];
  const seen = new Set<string>();
  for (const raw of value.items) {
    const item = parseItem(raw, value.evaluated_at);
    const last = items.at(-1);
    if (!item || seen.has(item.attempt_id) || !diditFilterStates(request.state).includes(item.state)
      || (last && (item.started_at > last.started_at || (item.started_at === last.started_at && item.attempt_id >= last.attempt_id)))) return null;
    seen.add(item.attempt_id); items.push(item);
  }
  const selectedCount = diditFilterStates(request.state).reduce((sum, state) => sum + counts[state], 0);
  if (items.length > selectedCount || (request.cursor === "" && (value.next_cursor === null ? items.length !== selectedCount : items.length >= selectedCount))) return null;
  return { contract_version: 1, state: request.state, limit: request.limit, evaluated_at: value.evaluated_at,
    can_grant: value.can_grant, counts: { ...counts }, recent_start_refused: { since: recent.since as number, count: recent.count, latest_at: recent.latest_at as number | null },
    items, next_cursor: value.next_cursor as string | null };
}
const ERRORS: Record<string, number> = {
  "didit-attempt-request-invalid": 400, "admin-session-invalid": 401, "admin-revoked": 403,
  "verification-capability-required": 403, "verification-read-failed": 503, "didit-attempt-read-failed": 503,
};
export function normalizeDiditResponse(value: unknown, httpStatus: number, request: DiditRequest, capability: DiditCapability | null): Record<string, unknown> | null {
  if (!object(value)) return null;
  if (value.success === false && exact(value, ["success", "status_code", "error"]) && typeof value.error === "string"
    && Object.hasOwn(ERRORS, value.error) && value.status_code === ERRORS[value.error]
    && (httpStatus === 200 || httpStatus === value.status_code)) {
    return { success: false, status_code: value.status_code, error: value.error };
  }
  if (httpStatus !== 200 || !exact(value, ["success", "status_code", "data"]) || value.success !== true || value.status_code !== 200 || !capability?.can_read) return null;
  const data = parseDiditList(value.data, request);
  return data && (!data.can_grant || capability.can_grant) ? { success: true, status_code: 200, data } : null;
}
