import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React, { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import DatesPlusLockCard from "../components/DatesPlusLockCard.tsx";
import { authPolicyVocabularyResponse } from "../lib/authPolicyConfiguration.ts";
import { projectDatesAdminBody } from "../lib/datesAdminProjection.ts";
import {
  PLUS_GATES_FROM_BUILD, PLUS_LOCK_EDITABLE_KEYS, PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES,
  plusLockSettings, plusLockSummary, type PlusLockAuthority, type PlusLockRead,
} from "../lib/datesPlusLock.ts";
import {
  PLUS_LOCK_EDITOR_INITIAL, normalizeDatesPlusLockProxyBody, plusLockChangedKeys, plusLockDraft, plusLockDraftIssue, plusLockEditorReducer, plusLockHold, plusLockPlan,
  plusLockSaveBlock, plusLockSaveQueue, plusLockTypedDays,
  type PlusLockCommand, type PlusLockDraft, type PlusLockEditorAction, type PlusLockEditorState, type PlusLockRow,
} from "../lib/datesPlusLockEditor.ts";
import { dayRows, lockRows, readWith, switchRows } from "./support/plusLockRows.mts";

// The card "Live and upcoming events need PLUS" (D-173, T-993; team/handoffs/areyouin-active-days-paywall.md, section 5):
// the editor's rules and the card itself. What the rows of these tests are: tests/support/plusLockRows.mts.
Object.assign(globalThis, { React });
const fixture = (path: string) => JSON.parse(readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8"));
const messagesOf = (locale: string) => JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"));
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const VOCABULARY = authPolicyVocabularyResponse(fixture("auth_policy_wire/webadmin-vocabulary-clean.json"))!;
const KNOWN = new Set(VOCABULARY.storefronts.map((storefront) => storefront.alpha3));
// GENUINE, Core's command corpora: a receipt of `dates_configuration_save`, a stale refusal, a missing capability, a refused value.
const RECEIPT = projectDatesAdminBody("dates_configuration_save", fixture("dates_suggestion_leaderboard_member_wire/webadmin-setting-save-scope-overrides.json"));
const VALUE_INVALID = projectDatesAdminBody("dates_configuration_save", fixture("dates_suggestion_leaderboard_member_wire/webadmin-setting-save-scope-overrides-invalid-denied.json"));
const STALE = fixture("dates_admin_command_wire/admin-configuration-save-stale-denied.json");
const VIEWER = fixture("dates_admin_command_wire/admin-configuration-save-viewer-denied.json");
/** DERIVED: Core's genuine receipt with one of the lock's rows in it (its replay flag, for a replay). */
const receiptOf = (command: PlusLockCommand, replayed = false) => ({ ...copy(RECEIPT as Record<string, unknown>), idempotency_replayed: replayed,
  setting: { key: command.key, value: typeof command.value === "string" ? JSON.parse(command.value) : command.value, revision: command.expected_revision + 1 } });

type Rows = Parameters<typeof lockRows>[0];
const authorityOf = (values: Rows = {}): PlusLockAuthority => { const read = plusLockSettings(readWith(lockRows(values))); assert.equal(read.status, "ready"); return (read as { authority: PlusLockAuthority }).authority; };
const reduce = (state: PlusLockEditorState, ...actions: PlusLockEditorAction[]) => actions.reduce(plusLockEditorReducer, state);
const opened = (authority: PlusLockAuthority) => reduce(PLUS_LOCK_EDITOR_INITIAL, { type: "authority", authority, force: false });
const edit = (state: PlusLockEditorState, patch: Partial<PlusLockDraft>) => reduce(state, { type: "edited", draft: { ...state.draft!, ...patch } });
const minter = () => { let at = 0; return () => `plus-lock-request-${String(++at).padStart(4, "0")}`; };
const noMint = () => { throw new Error("a retained command keeps its request key"); };
const row = (country: string, lock: PlusLockRow["lock"] = "default", days = ""): PlusLockRow => ({ country, lock, days });
/** Live since D-172: on, locked in three countries on older builds and everywhere from build 252. */
const LIVE: Rows = { global: true, build: 252, revisions: [4, 0, 2, 1, 0, 0] };

test("a number of days is digits within Core's bounds; nothing else is read as one", () => {
  const bounds = { minimum: 0, maximum: 100 };
  assert.deepEqual(["0", "1", "10", "100"].map((raw) => plusLockTypedDays(raw, bounds)), [0, 1, 10, 100]);
  for (const raw of ["", " ", "1e2", "1.5", "1,5", "+5", "-1", "-0", " 10", "10 ", "010", "00", "101", "1000000000000", "0x10", "ten", "Infinity", "NaN", "١٠", "10\n"])
    assert.equal(plusLockTypedDays(raw, bounds), null, JSON.stringify(raw));
  // The bounds are the served ones, not this console's.
  assert.deepEqual(["0", "1", "30", "31"].map((raw) => plusLockTypedDays(raw, { minimum: 1, maximum: 30 })), [null, 1, 30, null]);
});

test("a country inherits either answer: what it does not have is on the default, and stays out of the stored maps", () => {
  const stored = authorityOf({ ...LIVE, overrides: { HUN: false, USA: true }, countryDays: { DEU: 0, USA: 3 } });
  assert.deepEqual(plusLockDraft(stored), { global: true, fallback: false, days: "10", rows: [row("DEU", "default", "0"), row("HUN", "free"), row("USA", "needed", "3")] });
  assert.deepEqual(plusLockChangedKeys(stored, plusLockDraft(stored)), [], "what was read is nothing to save");
  // A new default number is one row: the countries that never chose one follow it.
  const draft = plusLockDraft(stored);
  assert.deepEqual(plusLockPlan(stored, { ...draft, days: "5" }, "Shorter trial", minter()).map(({ key, value }) => [key, value]), [[PLUS_LOCK_TRIGGER_DAYS, 5]]);
  // Hungary back on the default number and lock is no row at all; the United States keep the lock without a number of their own.
  const plan = plusLockPlan(stored, { ...draft, rows: [draft.rows[0], { ...draft.rows[2], days: "" }] }, "Follow the default", minter());
  assert.deepEqual(plan.map(({ key, value, expected_revision }) => [key, value, expected_revision]),
    [[PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"DEU":0}', 0], [PLUS_LOCK_LIVE_EVENTS_OVERRIDES, '{"USA":true}', 2]]);
  // The same number as the default is still the country's own: 0 and 10 are answers, only blank is the default.
  assert.deepEqual(plusLockPlan(stored, { ...draft, rows: [...draft.rows.slice(0, 1), row("HUN", "free", "10"), draft.rows[2]] }, "Fix Hungary at ten", minter()).map(({ value }) => value),
    ['{"DEU":0,"HUN":10,"USA":3}']);
  // The last country gone is an empty object, not an empty list.
  assert.deepEqual(plusLockPlan(stored, { ...draft, rows: [] }, "No countries", minter()).map(({ value }) => value), ["{}", "{}"]);
});

test("what cannot be saved is named: a number, a country, a row that says nothing", () => {
  const { days } = authorityOf(LIVE);
  const draft = (patch: Partial<PlusLockDraft> = {}): PlusLockDraft => ({ global: true, fallback: false, days: "10", rows: [row("USA", "needed", "3")], ...patch });
  const issue = (patch: Partial<PlusLockDraft>, known: ReadonlySet<string> | null = KNOWN) => plusLockDraftIssue(draft(patch), days, known);
  assert.equal(issue({}), null);
  for (const bad of ["", "1e2", "1.5", "-1", "+1", "101"]) assert.equal(issue({ days: bad }), "days", bad);
  for (const bad of ["1e2", "1.5", "-1", "+1", "101", " "]) assert.equal(issue({ rows: [row("USA", "needed", bad)] }), "countryDays", bad);
  assert.equal(issue({ rows: [row("USA", "needed")] }), null, "blank for a country is the default");
  assert.equal(issue({ rows: [row("USA", "default", "0")] }), null);
  assert.equal(issue({ rows: [row("")] }), "country"); assert.equal(issue({ rows: [row("ALL", "free")] }), "country");
  assert.equal(issue({ rows: [row("USA", "free"), row("USA", "needed")] }), "duplicateCountry");
  assert.equal(issue({ rows: [row("USA")] }), "inherits");
  assert.equal(issue({ rows: [row("QQQ", "needed")] }), "vocabulary"); assert.equal(issue({ rows: [row("QQQ", "needed")] }, null), null, "without the list a stored country is not doubted");
  // Without served days nothing is asked about them, and a country has to have a lock.
  assert.equal(plusLockDraftIssue(draft({ days: "" }), { status: "absent" }, KNOWN), null);
  assert.equal(plusLockDraftIssue(draft({ rows: [row("USA", "default", "3")] }), { status: "absent" }, KNOWN), "inherits");
});

const EVERYTHING = (state: PlusLockEditorState) => reduce(edit(state, { global: true, fallback: true, days: "5", rows: [row("HUN", "free"), row("USA", "needed", "0")] }), { type: "reason", value: "  Trial for the launch  " });

test("one save writes the default days, the countries' days, the countries' locks, the default lock and the global switch last", () => {
  const state = EVERYTHING(opened(authorityOf({ revisions: [1, 2, 3, 9, 4, 5] })));
  assert.equal(plusLockSaveBlock(state, true, KNOWN), null);
  const queue = plusLockSaveQueue(state, true, KNOWN, minter());
  assert.deepEqual(queue.map(({ key, value, expected_revision, reason }) => [key, value, expected_revision, reason]), [
    [PLUS_LOCK_TRIGGER_DAYS, 5, 4, "Trial for the launch"], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":0}', 5, "Trial for the launch"],
    [PLUS_LOCK_LIVE_EVENTS_OVERRIDES, '{"HUN":false,"USA":true}', 3, "Trial for the launch"], [PLUS_LOCK_LIVE_EVENTS, true, 2, "Trial for the launch"], [PLUS_LOCK_GLOBAL, true, 1, "Trial for the launch"],
  ]);
  assert.equal(new Set(queue.map((command) => command.idempotency_key)).size, 5);
  assert.equal(queue.some((command) => (command.key as string) === PLUS_GATES_FROM_BUILD), false, "the gate build is never written");
  let running = reduce(state, { type: "saveStarted", queue });
  assert.deepEqual([running.busy, plusLockSaveQueue(running, true, KNOWN, noMint)], [true, []], "a second click sends nothing");
  for (const [at, command] of queue.entries()) {
    running = reduce(running, { type: "commandAnswered", response: receiptOf(command) });
    assert.equal(running.queue.length, queue.length - at - 1);
    assert.equal(running.authority!.revisions[command.key], command.expected_revision + 1);
  }
  assert.deepEqual([running.busy, running.reason, running.outcome, plusLockHold(running)], [false, "", { kind: "saved" }, false]);
  // The next read of the page brings what was saved; the message stays.
  const after = reduce(running, { type: "authority", force: false, authority: authorityOf({ global: true, fallback: true, days: 5, countryDays: { USA: 0 }, overrides: { HUN: false, USA: true }, revisions: [2, 3, 4, 9, 5, 6] }) });
  assert.equal(after, running, "the receipts had already said it");
});

test("a save that stops at any point leaves a card that shows exactly what is stored, now and after a reload", () => {
  const values: Rows[] = [{}, { days: 5 }, { days: 5, countryDays: { USA: 0 } }, { days: 5, countryDays: { USA: 0 }, overrides: { HUN: false, USA: true } }, { days: 5, countryDays: { USA: 0 }, overrides: { HUN: false, USA: true }, fallback: true }];
  for (let written = 0; written < 5; written++) {
    const state = EVERYTHING(opened(authorityOf({ overrides: { USA: true } })));
    const queue = plusLockSaveQueue(state, true, KNOWN, minter());
    let stopped = reduce(state, { type: "saveStarted", queue });
    for (const command of queue.slice(0, written)) stopped = reduce(stopped, { type: "commandAnswered", response: receiptOf(command) });
    stopped = reduce(stopped, { type: "commandAnswered", response: STALE });
    assert.deepEqual(stopped.outcome, { kind: "refused", error: "dates-admin-stale-revision", key: PLUS_LOCK_EDITABLE_KEYS[written], saved: PLUS_LOCK_EDITABLE_KEYS.slice(0, written) });
    assert.deepEqual([stopped.busy, stopped.queue.length, stopped.reason], [false, 0, "  Trial for the launch  "]);
    assert.deepEqual(plusLockChangedKeys(stopped.authority!, stopped.draft!), PLUS_LOCK_EDITABLE_KEYS.slice(written), "the rest is still an unsaved edit");
    // Reload: the stored rows alone, read afresh, are a card without anything to repair and without anything unsaved.
    const revisions = [0, 0, 0, 0, 0, 0]; for (const key of PLUS_LOCK_EDITABLE_KEYS.slice(0, written)) revisions[[PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, "", PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES].indexOf(key)] = 1;
    const reloaded = authorityOf({ overrides: { USA: true }, ...values[written], revisions });
    assert.deepEqual(stopped.authority, reloaded, "what the card took from the receipts is what a read says");
    const fresh = opened(reloaded);
    assert.equal(plusLockHold(fresh), false); assert.equal(plusLockDraftIssue(fresh.draft!, reloaded.days, KNOWN), null);
    // Until the last command, the global switch, nobody is locked by a half-written save.
    assert.deepEqual(plusLockSummary(reloaded, "en"), [{ message: "summaryOff" }]);
  }
});

test("lost response: the command in doubt and the ones after it are re-sent as they are, until Core's answer settles them", () => {
  let state = EVERYTHING(opened(authorityOf()));
  const queue = plusLockSaveQueue(state, true, KNOWN, minter());
  state = reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: null });
  assert.deepEqual([state.outcome, state.queue, plusLockHold(state)], [{ kind: "unknown", key: PLUS_LOCK_TRIGGER_DAYS, saved: [] }, queue, true]);
  // Nothing replaces them but the operator: no edit, no reason, no read nobody asked for.
  assert.equal(reduce(state, { type: "edited", draft: plusLockDraft(state.authority!) }, { type: "reason", value: "x" }, { type: "authority", authority: authorityOf(LIVE), force: false }), state);
  assert.equal(plusLockSaveQueue(state, true, KNOWN, noMint), queue);
  // A repeat's refusal proves nothing about the first attempt.
  for (const response of [VIEWER, VALUE_INVALID, { success: false, status_code: 504, error: "core-timeout" }]) {
    state = reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response });
    assert.deepEqual([state.outcome?.kind, state.queue], ["unknown", queue]);
  }
  // Core's replay settles it, and the save goes on with the next one, a first attempt that may be refused.
  state = reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: receiptOf(queue[0], true) });
  assert.deepEqual([state.busy, state.attempts, state.queue, state.saved], [true, 1, queue.slice(1), [PLUS_LOCK_TRIGGER_DAYS]]);
  state = reduce(state, { type: "commandAnswered", response: VALUE_INVALID });
  assert.deepEqual([state.outcome?.kind, state.outcome?.kind === "refused" && state.outcome.saved, state.queue.length], ["refused", [PLUS_LOCK_TRIGGER_DAYS], 0]);
  // The other way out: the read the operator asked for drops the command and the edits.
  const doubt = reduce(EVERYTHING(opened(authorityOf())), { type: "saveStarted", queue }, { type: "commandAnswered", response: null });
  const forced = reduce(doubt, { type: "authority", authority: authorityOf(LIVE), force: true });
  assert.deepEqual([forced.queue.length, forced.reason, forced.draft], [0, "", plusLockDraft(authorityOf(LIVE))]);
});

test("a read never replaces unsaved edits; days that begin to be served under them are taken as stored", () => {
  const edits = edit(opened(authorityOf(LIVE)), { days: "7" });
  const rebased = reduce(edits, { type: "authority", authority: authorityOf({ ...LIVE, days: 20, revisions: [4, 0, 2, 1, 1, 0] }), force: false });
  assert.deepEqual([rebased.rebased, rebased.draft!.days, rebased.authority!.revisions[PLUS_LOCK_TRIGGER_DAYS]], [true, "7", 1]);
  // Without edits the new values are simply shown.
  assert.equal(reduce(opened(authorityOf(LIVE)), { type: "authority", authority: authorityOf({ ...LIVE, days: 20, revisions: [4, 0, 2, 1, 1, 0] }), force: false }).draft!.days, "20");
  // Webadmin was open before Core served the days: the edits have no answer about them, so nothing of them is changed.
  const before = edit(opened(authorityOf({ ...LIVE, days: null, overrides: { USA: true } })), { rows: [row("USA", "free"), row("HUN", "needed")] });
  const arrived = reduce(before, { type: "authority", authority: authorityOf({ ...LIVE, overrides: { USA: true }, days: 10, countryDays: { DEU: 0, USA: 3 } }), force: false });
  assert.deepEqual(arrived.draft, { global: true, fallback: false, days: "10", rows: [row("USA", "free", "3"), row("HUN", "needed"), row("DEU", "default", "0")] });
  assert.deepEqual(plusLockChangedKeys(arrived.authority!, arrived.draft!), [PLUS_LOCK_LIVE_EVENTS_OVERRIDES]);
  // Rolled back under edits: the days are no longer part of the save.
  const gone = reduce(edit(opened(authorityOf(LIVE)), { days: "7", fallback: true }), { type: "authority", authority: authorityOf({ ...LIVE, days: null }), force: false });
  assert.deepEqual(plusLockChangedKeys(gone.authority!, gone.draft!), [PLUS_LOCK_LIVE_EVENTS]);
});

test("an invalid stored number shows the one in effect and is written again by the next save", () => {
  const [number, countries] = dayRows("ten", { USA: 3 });
  const read = plusLockSettings(readWith([...switchRows({ global: true }), { ...number, valid: false, effective_value: 10, revision: 4 }, countries]));
  assert.ok(read.status === "ready");
  const state = opened(read.authority);
  assert.equal(state.draft!.days, "10");
  assert.deepEqual(plusLockPlan(read.authority, state.draft!, "Repair", minter()).map(({ key, value, expected_revision }) => [key, value, expected_revision]), [[PLUS_LOCK_TRIGGER_DAYS, 10, 4]]);
  // A broken country map: written again as what the card shows, after which the default number holds again.
  const [five, broken] = dayRows(5, "x");
  const damaged = plusLockSettings(readWith([...switchRows({ global: true }), five, { ...broken, valid: false, effective_value: [], revision: 2 }]));
  assert.ok(damaged.status === "ready");
  const held = reduce(opened(damaged.authority), { type: "reason", value: "Repair" }), queue = plusLockSaveQueue(held, true, KNOWN, minter());
  assert.deepEqual(queue.map(({ key, value, expected_revision }) => [key, value, expected_revision]), [[PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, "{}", 2]]);
  assert.deepEqual(plusLockSummary(held.authority!, "en").at(-1), { message: "summaryDays", days: 10, countries: [] });
  const saved = reduce(held, { type: "saveStarted", queue }, { type: "commandAnswered", response: receiptOf(queue[0]) });
  assert.deepEqual([saved.outcome, saved.authority!.invalid.length, plusLockSummary(saved.authority!, "en").at(-1)], [{ kind: "saved" }, 0, { message: "summaryDays", days: 5, countries: [] }]);
  for (const locale of ["en", "hu"]) assert.ok(render(locale, { read: damaged }).has("daysMapInvalid", { days: 10 }));
});

test("what blocks a save is named: no permission, nothing changed, a value to correct, no reason", () => {
  const state = opened(authorityOf(LIVE)), changed = edit(state, { days: "0" });
  assert.equal(plusLockSaveBlock(changed, false, KNOWN), "readOnly");
  assert.equal(plusLockSaveBlock(state, true, KNOWN), "clean");
  assert.equal(plusLockSaveBlock(changed, true, KNOWN), "reason");
  assert.equal(plusLockSaveBlock(reduce(changed, { type: "reason", value: " a " }), true, KNOWN), "reason");
  assert.equal(plusLockSaveBlock(edit(state, { days: "1e2" }), true, KNOWN), "days");
  assert.deepEqual(plusLockSaveQueue(reduce(edit(state, { days: "" }), { type: "reason", value: "A reason" }), true, KNOWN, noMint), [], "a blank default is never sent");
});

test("the bridge forwards one of the lock's rows only in its closed value, never the gate build, and leaves other settings alone", () => {
  const command = { key: PLUS_LOCK_TRIGGER_DAYS, value: 5, expected_revision: 0, reason: "Shorter trial", idempotency_key: "plus-lock-request-0001" };
  const run = (patch: Record<string, unknown>) => normalizeDatesPlusLockProxyBody("dates_configuration_save", { ...command, ...patch });
  assert.deepEqual(run({}), command);
  for (const value of ["5", 1.5, -1, null, true, Number.NaN, 1e21, "", [5]]) assert.equal(run({ value }), null, JSON.stringify(value));
  for (const value of ["{}", '{"HUN":0,"USA":100}']) assert.deepEqual(run({ key: PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, value })?.value, value);
  for (const value of ["[]", "null", "x", '{"usa":1}', '{"ALL":1}', '{"USA":"1"}', '{"USA":1.5}', '{"USA":-1}', '{"USA":true}', { USA: 1 }, `{"USA":1}${" ".repeat(16000)}`])
    assert.equal(run({ key: PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, value }), null, JSON.stringify(value).slice(0, 40));
  for (const key of [PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS]) { assert.ok(run({ key, value: true })); for (const value of ["1", 1, "true", null]) assert.equal(run({ key, value }), null, `${key} ${JSON.stringify(value)}`); }
  assert.ok(run({ key: PLUS_LOCK_LIVE_EVENTS_OVERRIDES, value: '{"USA":true}' })); assert.equal(run({ key: PLUS_LOCK_LIVE_EVENTS_OVERRIDES, value: '{"USA":1}' }), null);
  assert.equal(run({ key: PLUS_GATES_FROM_BUILD, value: 260 }), null, "the build is read-only in this console");
  for (const patch of [{ expected_revision: "0" }, { expected_revision: -1 }, { reason: "ab" }, { reason: " padded " }, { reason: "line\nbreak" }, { idempotency_key: "short" }, { extra: 1 }])
    assert.equal(run(patch), null, JSON.stringify(patch));
  assert.equal(run({ key: "dates_enabled" }), undefined);
  assert.equal(normalizeDatesPlusLockProxyBody("dates_configuration", command), undefined);
});

const escaped = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;");
const ready = (values: Rows): PlusLockRead => ({ status: "ready", authority: authorityOf(values) });
function render(locale: string, props: Partial<Parameters<typeof DatesPlusLockCard>[0]> & { read: PlusLockRead }) {
  const errors: string[] = [];
  const html = renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: messagesOf(locale), timeZone: "UTC", onError: (error: unknown) => errors.push(String(error)) },
    createElement(DatesPlusLockCard, { canManage: true, onReload: () => undefined, initialVocabulary: VOCABULARY,
      ...(props.read.status === "ready" ? { initialState: opened(props.read.authority) } : {}), ...props })));
  assert.deepEqual(errors, [], `${locale}: every message exists`);
  const t = createTranslator({ locale, messages: messagesOf(locale), namespace: "datesAdmin.configuration.plusLock" }) as (key: string, values?: Record<string, string | number>) => string;
  return { html, has: (key: string, values?: Record<string, string | number>) => html.includes(escaped(t(key, values))), t };
}

test("the card says what holds from the gate build and what on older builds, and shows the build without a field", () => {
  for (const locale of ["en", "hu"]) {
    const read = ready({ ...LIVE, overrides: { HUN: false, USA: true }, countryDays: { DEU: 0, USA: 3 } });
    const { html, has, t } = render(locale, { read });
    const [us, hu, de] = locale === "hu" ? ["Egyesült Államok", "Magyarország", "Németország"] : ["United States", "Hungary", "Germany"];
    assert.ok(has("title") && has("copyDays") && has("countryHelp"));
    assert.ok(has("summaryGate", { build: 252 }));
    assert.ok(has("summaryNeededIn", { builds: t("buildsBefore", { build: 252 }), countries: us }));
    assert.ok(has("summaryDays", { days: 10 }) && has("summaryDaysCountries", { countries: [[de, 0], [us, 3]].sort(([a], [b]) => String(a).localeCompare(String(b), locale)).map(([country, days]) => t("summaryDaysCountry", { country, days })).join(" · ") }));
    assert.ok(has("buildValue", { build: 252 }) && has("buildHint"));
    assert.equal(/<input[^>]*value="252"/.test(html), false, "no field for the build");
    // "Free" is only true for older builds, in the default row and for Hungary.
    assert.equal(html.split(escaped(t("freeOlderOnly", { build: 252 }))).length - 1, 2);
    // One default number and one per country; blank shows the default it stands for.
    assert.deepEqual([...html.matchAll(/<input type="text"[^>]*inputMode="numeric"[^>]*>/g)].map(([input]) => /value="([^"]*)"/.exec(input)![1]), ["10", "0", "", "3"]);
    assert.equal(html.split(`placeholder="${escaped(t("daysDefault", { days: 10 }))}"`).length - 1, 3);
    assert.equal(/type="number"/.test(html), false);
    assert.ok(html.includes(`<option value="HUN" selected="">${hu} · HUN</option>`) && has("lockDefault", { value: t("free") }));
    assert.ok(has("daysHint", { minimum: 0, maximum: 100 }));
    for (const item of ["day", "last", "zero", "zone", "history", "change"]) assert.ok(has(`daysHelp.${item}`), item);
    assert.ok(has("block.clean"));
  }
});

test("a Core without the active days: the switches only, and not a word about days", () => {
  for (const locale of ["en", "hu"]) {
    const absent = render(locale, { read: ready({ ...LIVE, days: null }) });
    assert.ok(absent.has("daysAbsent") && absent.has("copy") && absent.has("overridesHint") && absent.has("summaryGate", { build: 252 }));
    for (const key of ["copyDays", "daysLabel", "overridesHintDays", "daysHelp.last"]) assert.equal(absent.has(key), false, key);
    assert.equal(/inputMode="numeric"/.test(absent.html), false);
    const broken = plusLockSettings(readWith([...lockRows({ ...LIVE, days: null }), dayRows()[0]]));
    const unreadable = render(locale, { read: broken });
    assert.ok(unreadable.has("daysUnreadable")); assert.equal(unreadable.has("daysLabel"), false);
    assert.equal(/inputMode="numeric"/.test(unreadable.html), false);
    // No gate build in the answer: the summary does not claim to be about every build.
    const rows = lockRows({ ...LIVE, days: null }).filter((item) => item.key !== PLUS_GATES_FROM_BUILD);
    const noBuild = render(locale, { read: plusLockSettings(readWith(rows)) });
    assert.ok(noBuild.has("buildUnknown")); assert.equal(noBuild.has("buildLabel"), false);
  }
});

test("the card is not there without the lock's rows, and an unreadable lock is said, never shown as Off", () => {
  assert.equal(render("en", { read: { status: "absent" } }).html, "");
  const { html, has } = render("en", { read: { status: "unreadable" } });
  assert.ok(has("unreadable")); assert.equal(/type="checkbox"/.test(html), false);
});

test("the card names what is wrong, and offers the exits of a save in doubt", () => {
  for (const locale of ["en", "hu"]) {
    const read = ready(LIVE), base = opened(authorityOf(LIVE));
    const bad = render(locale, { read, initialState: edit(base, { days: "1e2", rows: [row("USA", "needed", "101"), row("QQQ", "free"), row("HUN")] }) });
    for (const [key, values] of [["daysInvalid", { minimum: 0, maximum: 100 }], ["daysInvalidCountry", { minimum: 0, maximum: 100 }], ["unknownCountry", { code: "QQQ" }], ["vocabularyWarning", { codes: "QQQ" }], ["rowInherits", {}], ["block.days", {}]] as const)
      assert.ok(bad.has(key, values), key);
    assert.ok(bad.html.includes(`placeholder="${escaped(bad.t("daysDefaultUnknown"))}"`));
    const invalid = plusLockSettings(readWith([...lockRows({ ...LIVE, days: null }), ...dayRows("ten").map((item, at) => at === 0 ? { ...item, valid: false, effective_value: 10 } : item)]));
    const shown = render(locale, { read: invalid });
    assert.ok(shown.has("invalidStored", { settings: shown.t(`settings.${PLUS_LOCK_TRIGGER_DAYS}`) }));
    const state = EVERYTHING(opened(authorityOf())), queue = plusLockSaveQueue(state, true, KNOWN, minter());
    const doubt = reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: receiptOf(queue[0]) }, { type: "commandAnswered", response: null });
    const unknown = render(locale, { read, initialState: doubt });
    assert.ok(unknown.has("unknown", { setting: unknown.t(`settings.${PLUS_LOCK_TRIGGER_DAYS_OVERRIDES}`) }) && unknown.has("savedBefore", { settings: unknown.t(`settings.${PLUS_LOCK_TRIGGER_DAYS}`) }));
    assert.ok(unknown.html.includes('<fieldset class="dates-leaderboard-fields" disabled="">') && unknown.html.includes(escaped(messagesOf(locale).datesAdmin.eventIcons.reloadFromServer)));
    const stale = render(locale, { read, initialState: reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: STALE }) });
    assert.ok(stale.has("refusedStale", { setting: stale.t(`settings.${PLUS_LOCK_TRIGGER_DAYS}`) }));
    assert.ok(render(locale, { read, canManage: false }).has("block.readOnly"));
  }
});

function text(node: ReactTestInstance): string { return node.children.map((child) => typeof child === "string" ? child : text(child)).join(""); }

test("typed, saved, reloaded: the commands leave the browser in order, stop at the refused one, and the edits stay", async () => {
  const sent: Array<Record<string, unknown>> = [];
  let reloads = 0;
  const original = Object.fromEntries(["window", "document", "fetch"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const setGlobal = (key: string, value: unknown) => Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  setGlobal("window", { setTimeout, clearTimeout, confirm: () => true });
  setGlobal("document", { addEventListener() {}, removeEventListener() {} });
  setGlobal("fetch", async (input: string, init: RequestInit) => {
    assert.equal(input, "/api/admin/dates_configuration_save");
    const body = JSON.parse(String(init.body)) as PlusLockCommand; sent.push(body as unknown as Record<string, unknown>);
    assert.deepEqual(normalizeDatesPlusLockProxyBody("dates_configuration_save", copy(body) as unknown as Record<string, unknown>), body, "the bridge takes what the card sends");
    return body.key === PLUS_LOCK_GLOBAL ? Response.json(STALE, { status: 409 }) : Response.json(receiptOf(body));
  });
  let tree: ReactTestRenderer | undefined;
  const card = (read: PlusLockRead) => createElement(NextIntlClientProvider, { locale: "en", messages: messagesOf("en"), timeZone: "UTC" },
    createElement(DatesPlusLockCard, { read, canManage: true, onReload: () => { reloads += 1; }, initialVocabulary: VOCABULARY }));
  try {
    await act(async () => { tree = create(card(ready({ overrides: { USA: true } }))); });
    const root = tree!.root, en = messagesOf("en");
    const button = (label: string) => root.findAllByType("button").find((item) => text(item) === label)!;
    const days = () => root.findAll((item) => item.type === "input" && item.props.inputMode === "numeric");
    const type = (at: number, value: string) => act(async () => { days()[at].props.onChange({ target: { value } }); });
    const reason = () => root.findAll((item) => item.type === "input" && item.props["aria-required"] === "true")[0];
    await act(async () => { reason().props.onChange({ target: { value: "Three free days in the US" } }); });
    await type(0, "1e2");
    assert.equal(button(en.common.save).props.disabled, true); assert.equal(days()[0].props.value, "1e2", "the text stays as it was typed");
    await act(async () => { await button(en.common.save).props.onClick(); });
    assert.equal(sent.length, 0);
    await type(0, "5"); await type(1, "3");
    await act(async () => { root.findAllByProps({ type: "checkbox" })[0].props.onChange({ target: { checked: true } }); });
    await act(async () => { await button(en.common.save).props.onClick(); });
    assert.deepEqual(sent.map(({ key, value, expected_revision }) => [key, value, expected_revision]), [[PLUS_LOCK_TRIGGER_DAYS, 5, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":3}', 0], [PLUS_LOCK_GLOBAL, true, 0]]);
    assert.equal(reloads, 1, "the page reads its configuration again");
    // The read that follows shows the global switch as somebody else left it; the unsaved edit is still there.
    await act(async () => { tree!.update(card(ready({ overrides: { USA: true }, days: 5, countryDays: { USA: 3 }, revisions: [1, 0, 0, 0, 1, 1] }))); });
    assert.equal(root.findAllByProps({ type: "checkbox" })[0].props.checked, true);
    assert.match(text(root), /Not saved: someone else changed the global switch in the meantime/);
    assert.match(text(root), /Your unsaved changes were kept/);
  } finally {
    await act(async () => { tree?.unmount(); });
    for (const [key, descriptor] of Object.entries(original)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete (globalThis as Record<string, unknown>)[key]; }
  }
});
