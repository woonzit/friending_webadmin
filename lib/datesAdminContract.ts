/**
 * D-143: the Admin intake contract selector.
 *
 * Core serves the P2 additions on the P1 Dates Admin routes (`ai_assisted` on
 * an external list row, `intake` on an event's detail and on the event of an
 * activity detail, the settings of the intake channels in the configuration
 * read) ONLY to a request that carries this selector. A request without it is
 * answered with bodies byte-identical to the released P1 Admin corpus, so the
 * released console keeps reading them while the two are deployed one after
 * the other.
 *
 * The parameter's name and its value are Core's (announced by the Core lane,
 * `team/chat/20261002T181620Z-opus-core-p2-to-opus-admin-p2-p2b-queue-second-look-mark.md`):
 * `dates_event_intake_admin_contract_version=1`, "exactly 1 is the selector;
 * anything else is without". The console's decoders accept both shapes
 * (every addition is optional with a defined default), so it reads a Core that
 * answers the selector and the live Core that does not know the parameter
 * (Core main reads named parameters only and ignores it).
 *
 * This is the ONE place that names it. `null` would send nothing.
 */
type DatesAdminContractSelector = { readonly parameter: string; readonly value: number | string };
export const DATES_ADMIN_INTAKE_CONTRACT_SELECTOR: DatesAdminContractSelector | null = { parameter: "dates_event_intake_admin_contract_version", value: 1 };

/**
 * What the SERVER adds to a request to Core, by action: the selector on every
 * Dates Admin route (`dates_*`), nothing on any other. It is merged after the
 * browser's body, so the browser can neither set nor remove it. `selector` is
 * the constant above; it is a parameter only so that the rule can be tested
 * before the name is announced.
 */
export function datesAdminContractParams(action: string, selector: DatesAdminContractSelector | null = DATES_ADMIN_INTAKE_CONTRACT_SELECTOR):
  Record<string, number | string> {
  return selector !== null && /^dates_[a-z0-9_]+$/.test(action) ? { [selector.parameter]: selector.value } : {};
}

/**
 * T-891: the command contract selector. With it Core's receipt of a live-trail
 * capture adds `revision` (the case revision after it) and `existing` (the
 * window was already captured: the same snapshot, nothing stored), and the
 * receipt of a host-transfer request adds `activity_revision`. Without it Core
 * answers with the released keys, so the released console keeps reading them.
 * Present and not exactly 1 is refused by Core (`dates-admin-contract-version-
 * invalid`, nothing written). Named by the Core lane opus-core-fix
 * (team/chat/20261002T233953Z-opus-core-fix-to-opus-admin-p2-t891-core-pin.md).
 * Of the commands it goes with these two only; the selector never changes what
 * a command does. The legal hold has no selector: its extension is asked for by
 * the request's own `expected_revision`, which the page sends.
 */
export const DATES_ADMIN_COMMAND_CONTRACT_SELECTOR: DatesAdminContractSelector = { parameter: "dates_admin_command_contract_version", value: 1 };
export const DATES_ADMIN_COMMAND_CONTRACT_ROUTES: readonly string[] = ["dates_moderation_trail_evidence", "dates_activity_host_transfer"];

/**
 * Host moderation v1 (Core docs/EVENT_HOST_MODERATION_V1.md, "Console"): the
 * same selector asks four READS for what an event's host did. With it Core
 * appends
 * - to every membership row of `dates_activity_detail`: `removed_at`,
 *   `removed_by_uid`, `removed_reason`, `removal_note` and `ban`;
 * - to every item of `dates_event_content`: `removed_by` and `host_removed`;
 * - to every case of `dates_moderation_queue` and to the case of
 *   `dates_moderation_detail`: `surface`, `host_visible`, `host_review` and
 *   `host_reviews` (the review of every host who was shown the case).
 * Without it those reads keep their released bodies. The selector changes the
 * shape of an answer only, never what is read or who may read it.
 *
 * A Core that does not know host moderation (main 47702611 and before) reads
 * named parameters only on these four routes and never looks at the selector:
 * it answers exactly as it does without it. So every addition is optional in
 * this console's decoders - absent means "not served", and what would show it
 * is not rendered - and the console reads a Core of either kind.
 */
export const DATES_ADMIN_HOST_MODERATION_READS: readonly string[] = ["dates_activity_detail", "dates_event_content", "dates_moderation_queue", "dates_moderation_detail"];

/** What the SERVER adds for the command contract: the selector on its two commands and on the four host moderation reads, nothing on any other route. */
export function datesAdminCommandContractParams(action: string): Record<string, number | string> {
  return DATES_ADMIN_COMMAND_CONTRACT_ROUTES.includes(action) || DATES_ADMIN_HOST_MODERATION_READS.includes(action)
    ? { [DATES_ADMIN_COMMAND_CONTRACT_SELECTOR.parameter]: DATES_ADMIN_COMMAND_CONTRACT_SELECTOR.value } : {};
}

/** T-896 / D-143: added by the server to research actions and the selected intake queue. */
const DATES_ADMIN_RESEARCH_CONTRACT_SELECTOR: DatesAdminContractSelector = { parameter: "dates_event_research_admin_contract_version", value: 1 };
export function datesAdminResearchContractParams(action: string, params: Record<string, unknown> = {}): Record<string, number | string> {
  const research = /^dates_event_research_[a-z0-9_]+$/.test(action) || action === "dates_event_intake_batch_decide"
    || action === "dates_event_intake_list" && (Object.hasOwn(params, "research_run_id") || params.channel === "ai_research");
  return research ? { [DATES_ADMIN_RESEARCH_CONTRACT_SELECTOR.parameter]: DATES_ADMIN_RESEARCH_CONTRACT_SELECTOR.value } : {};
}

/**
 * D-149 (T-908): the external admin contract selector v2. With it Core adds the review fields to the external event
 * list rows and to the detail (`admin_review`, `possible_duplicate_of`, `open_corrections`, `open_reports`,
 * `last_recheck`, and on the detail the latest re-research jobs and the corrections), accepts the `reviewed` list
 * filter, the `mark_reviewed` / `clear_reviewed` commands and the update's `correction_id`, and serves the three new
 * routes. Without it the released console bodies stay byte-identical (the D-143 rule). Named by the specification
 * (team/handoffs/areyouin-autopublish-research.md, "Admin wire"); Core finalises it in docs/DATES_EXTERNAL_ADMIN_V1.md.
 * Every addition is optional in the decoders, so the console reads a Core of either kind.
 */
const DATES_EXTERNAL_ADMIN_CONTRACT_SELECTOR: DatesAdminContractSelector = { parameter: "dates_external_admin_contract_version", value: 2 };
/**
 * The routes the v2 selector goes with (Core-B c268ae4b, "The review contract selector"): the list, the detail and the
 * command, whose bodies it changes; the update (`correction_id`, where it changes nothing); the three new routes, which
 * refuse a request without it; and the intake list, the intake detail and the research run detail, where it adds
 * `system_closure`. Core-B: sending it on exactly these is sufficient; on any other route it changes nothing.
 */
export const DATES_EXTERNAL_ADMIN_V2_ROUTES: readonly string[] = ["dates_external_event_list", "dates_external_event_detail", "dates_external_event_update",
  "dates_external_event_command", "dates_external_event_recheck", "dates_external_correction_list", "dates_external_correction_decide",
  "dates_event_intake_list", "dates_event_intake_detail", "dates_event_research_run_detail"];
export function datesExternalAdminContractParams(action: string): Record<string, number | string> {
  return DATES_EXTERNAL_ADMIN_V2_ROUTES.includes(action)
    ? { [DATES_EXTERNAL_ADMIN_CONTRACT_SELECTOR.parameter]: DATES_EXTERNAL_ADMIN_CONTRACT_SELECTOR.value } : {};
}

/**
 * D-154 / D-154d / D-172 (T-941, T-947): the PLUS lock console selector. With value 3 Core
 * serves the three switch rows of the "Live and upcoming events need PLUS" card
 * (`dates_plus_lock_global`, `dates_plus_lock_live_events` and its per-country map) and the
 * gate build (`plus_gates_from_build`) in the configuration read, and lets them be saved, ONLY for a
 * request that carries BOTH the intake selector above and this one. Values 1 and 2 are
 * released consoles' rows (without the global switch, without the gate build); any other value, or none,
 * serves none of them, and the read is byte-identical to the intake console's. It is sent on the
 * configuration read and save only, and only beside the intake selector, without
 * which it asks for nothing.
 *
 * D-173 (T-993, team/handoffs/areyouin-active-days-paywall.md, section 4): the active days before the
 * paywall have a selector of their own, exactly 1, sent beside the lock's. With both Core also serves
 * `dates_plus_lock_trigger_days` and `dates_plus_lock_trigger_days_overrides`. It is separate so that a Core
 * from before the active days, or one rolled back to it, which reads named parameters only and ignores it, still
 * serves the switches: the operator keeps control of a live paywall, only the days are missing.
 */
const DATES_ADMIN_PLUS_LOCK_CONTRACT_SELECTOR: DatesAdminContractSelector = { parameter: "dates_plus_lock_admin_contract_version", value: 3 };
const DATES_ADMIN_FREE_DAYS_CONTRACT_SELECTOR: DatesAdminContractSelector = { parameter: "dates_plus_free_days_admin_contract_version", value: 1 };
export const DATES_ADMIN_PLUS_LOCK_ROUTES: readonly string[] = ["dates_configuration", "dates_configuration_save"];
export function datesAdminPlusLockContractParams(action: string, selector: DatesAdminContractSelector | null = DATES_ADMIN_INTAKE_CONTRACT_SELECTOR):
  Record<string, number | string> {
  return selector !== null && DATES_ADMIN_PLUS_LOCK_ROUTES.includes(action)
    ? { [DATES_ADMIN_PLUS_LOCK_CONTRACT_SELECTOR.parameter]: DATES_ADMIN_PLUS_LOCK_CONTRACT_SELECTOR.value,
      [DATES_ADMIN_FREE_DAYS_CONTRACT_SELECTOR.parameter]: DATES_ADMIN_FREE_DAYS_CONTRACT_SELECTOR.value } : {};
}

/**
 * The parameters the generic bridge hands to Core, with the selectors written
 * LAST into the same object: whatever the browser's body carried under those
 * names is overwritten, and the object keeps the null prototype
 * `mergeCoreParams` gave it.
 */
export function withDatesAdminContract(action: string, params: Record<string, unknown>,
  selector: DatesAdminContractSelector | null = DATES_ADMIN_INTAKE_CONTRACT_SELECTOR): Record<string, unknown> {
  for (const [key, value] of Object.entries({ ...datesAdminContractParams(action, selector), ...datesAdminCommandContractParams(action), ...datesAdminResearchContractParams(action, params),
    ...datesExternalAdminContractParams(action), ...datesAdminPlusLockContractParams(action, selector) })) params[key] = value;
  if (selector !== null && DATES_ADMIN_PLUS_LOCK_ROUTES.includes(action)) {
    params.plus_supporter_offer_admin_contract_version = 1;
    params.travel_plus_gate_admin_contract_version = 1;
  }
  if (action === "dates_event_icons" || action === "dates_event_icons_save") params.dates_event_icon_contract_version = 2;
  if (["dates_activity_detail", "dates_moderation_evidence", "dates_moderation_resolve"].includes(action)) params.dates_event_media_contract_version = 1;
  return params;
}
