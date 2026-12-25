import test from "node:test";
import strict from "node:assert/strict";
import { readFileSync } from "node:fs";
import React, { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import DatesPlusLockCard from "../components/DatesPlusLockCard.tsx";
import { authPolicyVocabularyResponse } from "../lib/authPolicyConfiguration.ts";
import {
  PLUS_GATES_FROM_BUILD, PLUS_LOCK_EDITABLE_KEYS, PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES,
  plusLockSettings, plusLockSummary, type PlusLockAuthority, type PlusLockRead,
} from "../lib/datesPlusLock.ts";
import {
  PLUS_LOCK_EDITOR_INITIAL, normalizeDatesPlusLockProxyBody, plusLockChangedKeys, plusLockDraft, plusLockDraftIssue, plusLockEditorReducer, plusLockHold, plusLockPlan,
  plusLockReadFirst, plusLockSaveBlock, plusLockSaveOrder, plusLockSaveQueue, plusLockTypedDays, plusLockVerdict,
  type PlusLockCommand, type PlusLockDraft, type PlusLockEditorAction, type PlusLockEditorState, type PlusLockRow,
} from "../lib/datesPlusLockEditor.ts";
import { DEFAULT, EN, RETRY, SAVE, STALE, VALUE_INVALID, copy, fakeCore, hand, inBrowser, receiptOf, say, text, written, type FakeCore, type Rows } from "./support/plusLockCore.mts";
import { buildRow, dayRows, lockRows, readWith, switchRows } from "./support/plusLockRows.mts";

// The card "Live and upcoming events need PLUS" (D-173, T-993; team/handoffs/areyouin-active-days-paywall.md, section 5):
// the editor's rules and the card itself. What the rows of these tests are: tests/support/plusLockRows.mts.
Object.assign(globalThis, { React });
/** For an `ok` that fails without a message Node reads this whole file back to write one, which takes minutes: every `ok` has one. */
const assert = { ...strict, ok: (value: unknown, message = "the condition of this line does not hold") => strict.ok(value, message) } as typeof strict;
const fixture = (path: string) => JSON.parse(readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8"));
const messagesOf = (locale: string) => JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"));
const VOCABULARY = authPolicyVocabularyResponse(fixture("auth_policy_wire/webadmin-vocabulary-clean.json"))!;
const KNOWN = new Set(VOCABULARY.storefronts.map((storefront) => storefront.alpha3));
// GENUINE, Core's corpus: a missing capability.
const VIEWER = fixture("dates_admin_command_wire/admin-configuration-save-viewer-denied.json");

const authorityOf = (values: Rows = {}): PlusLockAuthority => { const read = plusLockSettings(readWith(lockRows(values))); assert.equal(read.status, "ready"); return (read as { authority: PlusLockAuthority }).authority; };
const reduce = (state: PlusLockEditorState, ...actions: PlusLockEditorAction[]) => actions.reduce(plusLockEditorReducer, state);
const opened = (authority: PlusLockAuthority) => reduce(PLUS_LOCK_EDITOR_INITIAL, { type: "authority", authority, force: false });
const edit = (state: PlusLockEditorState, patch: Partial<PlusLockDraft>) => reduce(state, { type: "edited", draft: { ...state.draft!, ...patch } });
const minter = () => { let at = 0; return () => `plus-lock-request-${String(++at).padStart(4, "0")}`; };
const noMint = () => { throw new Error("a retained command keeps its request key"); };
const row = (country: string, lock: PlusLockRow["lock"] = "default", days = "", id = country || "new"): PlusLockRow => ({ id, country, lock, days });
/** Live since D-172: on, locked in three countries on older builds and everywhere from build 252. */
const LIVE: Rows = { global: true, build: 252, revisions: [4, 0, 2, 1, 0, 0] };

test("a discard does not reach a running save: it would go on with whatever is edited afterwards", () => {
  // Reached only when Save and the card's Refresh are both handled before the redraw that disables Refresh (round 4 verification, V1).
  const ready = reduce(edit(opened(authorityOf()), { days: "5" }), { type: "reason", value: "Shorter trial" });
  const queue = plusLockSaveQueue(ready, true, KNOWN, minter());
  assert.equal(queue.length, 1);
  const other = authorityOf({ days: 7, revisions: [3, 3, 3, 3, 3, 3] });
  const discard: PlusLockEditorAction = { type: "authority", authority: other, order: 99, force: true };
  const running = reduce(ready, { type: "saveStarted", queue });
  assert.equal(running.busy, true);
  assert.equal(reduce(running, discard), running, "while a command is out");
  const reading = reduce(ready, { type: "checkStarted" });
  assert.equal(reading.busy, true);
  assert.equal(reduce(reading, discard), reading, "while the save's own read is out");
  // With no save running the discard replaces the editor, as before.
  const dropped = reduce(ready, discard);
  assert.deepEqual([dropped.busy, dropped.reason, dropped.draft!.days, dropped.queue.length], [false, "", "7", 0]);
});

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
  // The last country gone is an empty object, never an empty list: Core refuses a list.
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
  assert.equal(plusLockDraftIssue(draft({ rows: [row("USA")] }), { status: "absent" }, KNOWN), "inherits");
  assert.equal(plusLockDraftIssue(draft({ rows: [row("USA", "default", "3")] }), { status: "absent" }, KNOWN), null, "a number that is no longer served blocks nothing");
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

test("lost response: the command in doubt is re-sent as it is until Core's answer settles it, and what is stored is read before the rest", () => {
  let state = EVERYTHING(opened(authorityOf()));
  const queue = plusLockSaveQueue(state, true, KNOWN, minter());
  state = reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: null });
  assert.deepEqual([state.outcome, state.queue, plusLockHold(state)], [{ kind: "unknown", key: PLUS_LOCK_TRIGGER_DAYS, saved: [] }, [queue[0]], true]);
  // Nothing replaces them but the operator: no edit, no reason, no read nobody asked for.
  assert.equal(reduce(state, { type: "edited", draft: plusLockDraft(state.authority!) }, { type: "reason", value: "x" }, { type: "authority", authority: authorityOf(LIVE), force: false }), state);
  assert.equal(plusLockSaveQueue(state, true, KNOWN, noMint)[0], queue[0], "the very object: the same key and value");
  // A repeat's refusal proves nothing about the first attempt.
  for (const response of [VIEWER, VALUE_INVALID, { success: false, status_code: 504, error: "core-timeout" }]) {
    state = reduce(state, { type: "saveStarted", queue: state.queue }, { type: "commandAnswered", response });
    assert.deepEqual([state.outcome?.kind, state.queue], ["unknown", [queue[0]]]);
  }
  // Core's replay settles it. It says what was stored then: nothing else goes out before the current settings are read.
  const replayed = reduce(state, { type: "saveStarted", queue: state.queue }, { type: "commandAnswered", response: receiptOf(queue[0], true) });
  assert.deepEqual([replayed.busy, replayed.check, replayed.queue, replayed.saved, replayed.outcome], [true, true, [], [PLUS_LOCK_TRIGGER_DAYS], null]);
  assert.deepEqual(plusLockSaveQueue({ ...replayed, busy: false }, true, KNOWN, noMint), []); assert.equal(reduce(replayed, { type: "authority", authority: authorityOf(LIVE), force: false }), replayed);
  // As expected: the rest is planned again, as first attempts under new request keys.
  const same = reduce(replayed, { type: "checked", read: ready({ days: 5, revisions: [0, 0, 0, 0, 1, 0] }) });
  assert.deepEqual([same.busy, same.check, same.outcome, same.saved], [false, false, null, [PLUS_LOCK_TRIGGER_DAYS]]);
  const rest = plusLockSaveQueue(same, true, KNOWN, () => "plus-lock-request-9999");
  assert.deepEqual(rest.map(({ key, value }) => [key, value]), queue.slice(1).map(({ key, value }) => [key, value]));
  const refused = reduce(same, { type: "saveStarted", queue: rest }, { type: "commandAnswered", response: VALUE_INVALID });
  assert.deepEqual([refused.outcome?.kind, refused.outcome?.kind === "refused" && refused.outcome.saved, refused.queue.length], ["refused", [PLUS_LOCK_TRIGGER_DAYS], 0]);
  // Not as expected, also when it is only the build rule: up to the operator.
  const moved = reduce(replayed, { type: "checked", read: ready({ days: 5, build: 252, revisions: [0, 0, 0, 1, 1, 0] }) });
  assert.deepEqual([moved.busy, moved.check, moved.outcome, moved.rebased], [false, false, { kind: "review", cause: "changed", saved: [PLUS_LOCK_TRIGGER_DAYS], replaced: [] }, "kept"]);
  // The repeated command was the last one: the save is complete only when the read says the same.
  const alone = reduce(edit(opened(authorityOf()), { days: "5" }), { type: "reason", value: "Five" }), [only] = plusLockSaveQueue(alone, true, KNOWN, minter());
  const settled = reduce(alone, { type: "saveStarted", queue: [only] }, { type: "commandAnswered", response: null }, { type: "saveStarted", queue: [only] }, { type: "commandAnswered", response: receiptOf(only, true) });
  assert.deepEqual(reduce(settled, { type: "checked", read: ready({ days: 5, revisions: [0, 0, 0, 0, 1, 0] }) }).outcome, { kind: "saved" });
  const overtaken = reduce(settled, { type: "checked", read: ready({ days: 0, revisions: [0, 0, 0, 0, 2, 0] }) });
  assert.deepEqual([overtaken.outcome?.kind, overtaken.draft!.days, plusLockHold(overtaken)], ["review", "0", false]);
  // The other way out: the read the operator asked for drops the command and the edits.
  const doubt = reduce(EVERYTHING(opened(authorityOf())), { type: "saveStarted", queue }, { type: "commandAnswered", response: null });
  assert.equal(doubt.queue.length, 1);
  const forced = reduce(doubt, { type: "authority", authority: authorityOf(LIVE), force: true });
  assert.deepEqual([forced.queue.length, forced.reason, forced.draft], [0, "", plusLockDraft(authorityOf(LIVE))]);
});

test("a read never replaces what the operator edited, answer by answer; days that begin or cease to be served under the edits", () => {
  const edits = edit(opened(authorityOf(LIVE)), { days: "7" });
  const rebased = reduce(edits, { type: "authority", authority: authorityOf({ ...LIVE, days: 20, revisions: [4, 0, 2, 1, 1, 0] }), force: false });
  assert.deepEqual([rebased.rebased, rebased.draft!.days, rebased.authority!.revisions[PLUS_LOCK_TRIGGER_DAYS]], ["kept", "7", 1]);
  // Without edits the new values are simply shown.
  assert.equal(reduce(opened(authorityOf(LIVE)), { type: "authority", authority: authorityOf({ ...LIVE, days: 20, revisions: [4, 0, 2, 1, 1, 0] }), force: false }).draft!.days, "20");
  // Webadmin was open before Core served the days: the edits have no answer about them, so nothing of them is changed.
  const before = edit(opened(authorityOf({ ...LIVE, days: null, overrides: { USA: true } })), { rows: [row("USA", "free"), row("HUN", "needed")] });
  const arrived = reduce(before, { type: "authority", authority: authorityOf({ ...LIVE, overrides: { USA: true }, days: 10, countryDays: { DEU: 0, USA: 3 } }), force: false });
  assert.deepEqual(copy(arrived.draft), { global: true, fallback: false, days: "10", rows: [row("USA", "free", "3"), row("HUN", "needed"), row("DEU", "default", "0")] });
  assert.deepEqual(plusLockChangedKeys(arrived.authority!, arrived.draft!), [PLUS_LOCK_LIVE_EVENTS_OVERRIDES]);
  // The lock and the number of a country are two answers: each is kept only where the operator gave it.
  const stored = opened(authorityOf({ ...LIVE, overrides: { CAN: true, HUN: false, USA: true }, countryDays: { DEU: 0, USA: 3 } }));
  const mine = edit(stored, { rows: [row("CAN", "needed", "8"), row("DEU", "default", "0"), row("USA", "free", "3"), row("FRA", "needed")] });
  const theirs = reduce(mine, { type: "authority", force: false, authority: authorityOf({ ...LIVE, global: false, overrides: { AUT: true, CAN: false, HUN: true, USA: true }, countryDays: { CAN: 1, HUN: 6, USA: 5 }, revisions: [5, 0, 3, 1, 0, 1] }) });
  assert.deepEqual(copy(theirs.draft), { global: false, fallback: false, days: "10", rows: [
    row("CAN", "free", "8"), // the number is the operator's, the lock is the new one
    row("USA", "free", "5"), // the other way round
    row("FRA", "needed"), // the operator's new country
    row("AUT", "needed"), // a new country of the other operator; Germany, which nobody touched here, is gone with its number
    row("HUN", "default", "6")] }); // removed here: its lock stays removed, the number it got since is not the operator's to drop
  assert.deepEqual(plusLockChangedKeys(theirs.authority!, theirs.draft!), [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, PLUS_LOCK_LIVE_EVENTS_OVERRIDES]);
  // The same edit made by both, or an edit taken back, is no edit any more: the card just shows what is stored.
  for (const days of ["7", "10"]) {
    const met = reduce(edit(opened(authorityOf(LIVE)), { days }), { type: "authority", force: false, authority: authorityOf({ ...LIVE, global: false, days: 7, revisions: [5, 0, 2, 1, 1, 0] }) });
    assert.deepEqual([met.rebased, met.draft, plusLockHold(met)], [null, plusLockDraft(met.authority!), false]);
  }
  // Rolled back under edits: the days are no longer part of the save, and a country that held only a number blocks nothing.
  const holding = opened(authorityOf({ ...LIVE, overrides: { USA: true }, countryDays: { DEU: 0, USA: 3 } }));
  const gone = reduce(edit(holding, { global: false, days: "7" }), { type: "reason", value: "Off" }, { type: "authority", authority: authorityOf({ ...LIVE, overrides: { USA: true }, days: null }), force: false });
  assert.deepEqual([copy(gone.draft), gone.rebased], [{ global: false, fallback: false, days: "", rows: [row("USA", "needed")] }, "daysGone"]);
  assert.equal(plusLockSaveBlock(gone, true, KNOWN), null);
  assert.deepEqual(plusLockSaveQueue(gone, true, KNOWN, minter()).map(({ key, value }) => [key, value]), [[PLUS_LOCK_GLOBAL, false]]);
  // A number typed for a country that has a lock of its own: the row stays, without the number.
  const typed = reduce(edit(holding, { rows: [row("DEU", "default", "4"), row("USA", "free", "8"), row("HUN", "needed", "6")] }), { type: "authority", authority: authorityOf({ ...LIVE, overrides: { USA: true }, days: null }), force: false });
  assert.deepEqual([copy(typed.draft!.rows), typed.rebased], [[row("USA", "free"), row("HUN", "needed")], "daysGone"]);
  // Only numbers were typed: nothing is left to save, and it is said that they are gone.
  const numbers = reduce(edit(holding, { days: "7" }), { type: "authority", authority: authorityOf({ ...LIVE, overrides: { USA: true }, days: null }), force: false });
  assert.deepEqual([numbers.rebased, plusLockHold(numbers)], ["daysGone", false]);
});

test("an invalid stored number shows the one in effect and is written again by the next save", () => {
  const [number, countries] = dayRows("ten", { USA: 3 });
  const read = plusLockSettings(readWith([...switchRows({ global: true }), { ...number, valid: false, effective_value: 10, revision: 4 }, countries]));
  assert.ok(read.status === "ready");
  const state = opened(read.authority);
  assert.equal(state.draft!.days, "10");
  assert.deepEqual(plusLockPlan(read.authority, state.draft!, "Repair", minter()).map(({ key, value, expected_revision }) => [key, value, expected_revision]), [[PLUS_LOCK_TRIGGER_DAYS, 10, 4]]);
  // A broken country map: it counts as empty and is written again as what the card shows.
  const [five, broken] = dayRows(5, "x");
  const damaged = plusLockSettings(readWith([...switchRows({ global: true }), five, { ...broken, valid: false, effective_value: [], revision: 2 }]));
  assert.ok(damaged.status === "ready");
  const held = reduce(opened(damaged.authority), { type: "reason", value: "Repair" }), queue = plusLockSaveQueue(held, true, KNOWN, minter());
  assert.deepEqual(queue.map(({ key, value, expected_revision }) => [key, value, expected_revision]), [[PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, "{}", 2]]);
  assert.deepEqual(plusLockSummary(held.authority!, "en").at(-1), { message: "summaryDays", days: 5, countries: [] });
  const saved = reduce(held, { type: "saveStarted", queue }, { type: "commandAnswered", response: receiptOf(queue[0]) });
  assert.deepEqual([saved.outcome, saved.authority!.invalid.length, plusLockSummary(saved.authority!, "en").at(-1)], [{ kind: "saved" }, 0, { message: "summaryDays", days: 5, countries: [] }]);
  for (const locale of ["en", "hu"]) assert.ok(render(locale, { read: damaged }).has("daysMapInvalid"));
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
    createElement(DatesPlusLockCard, { canManage: true, onReload: async () => null, readNow: async () => null, latestRead: () => 0, onWritten: () => undefined, initialVocabulary: VOCABULARY,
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
    for (const item of ["day", "source", "last", "zero", "zone", "history", "change"]) assert.ok(has(`daysHelp.${item}`), item);
    assert.ok(has("block.clean"));
  }
});

test("a Core without the active days, or with rows this console cannot read: the switches only, and what that means for the lock", () => {
  for (const locale of ["en", "hu"]) {
    // A rolled-back Core (dd556095): the switches and the gate build, no day rows.
    const absent = render(locale, { read: ready({ ...LIVE, days: null }) });
    const unreadable = render(locale, { read: plusLockSettings(readWith([...lockRows({ ...LIVE, days: null }), dayRows()[0]])) });
    assert.ok(absent.has("daysAbsent") && absent.has("copy") && absent.has("overridesHint") && absent.has("summaryGate", { build: 252 }));
    // Core may well apply days it named in another shape: neither "can't open them" nor "until they have used their active days".
    assert.ok(unreadable.has("daysUnreadable") && unreadable.has("copyUnreadable") && unreadable.has("overridesHint")); assert.equal(unreadable.has("copy"), false);
    for (const [name, shown] of [["absent", absent], ["unreadable", unreadable]] as const) {
      for (const key of ["copyDays", "daysLabel", "overridesHintDays", "buildHint", "daysHelp.day", "daysHelp.last"]) assert.equal(shown.has(key), false, `${name}: ${key}`);
      assert.ok(shown.has("buildHintSwitches"), name); assert.equal(/inputMode="numeric"/.test(shown.html), false);
      // Whatever is said of days here is said in the one notice, which names the consequence.
      const notice = escaped(shown.t(name === "absent" ? "daysAbsent" : "daysUnreadable"));
      assert.match(notice, name === "absent" ? locale === "en" ? /switching the lock on locks at once\./ : /a zár a bekapcsolásakor azonnal életbe lép\./
        : locale === "en" ? /nothing that could make the lock stricter can be saved/ : /semmi olyan nem menthető, ami szigoríthatja a zárat/);
      assert.doesNotMatch(shown.html.replace(notice, ""), /active.day|aktív nap/i, name);
    }
    // No gate build in the answer: the summary does not claim to be about every build.
    const rows = lockRows({ ...LIVE, days: null }).filter((item) => item.key !== PLUS_GATES_FROM_BUILD);
    const noBuild = render(locale, { read: plusLockSettings(readWith(rows)) });
    assert.ok(noBuild.has("buildUnknown")); assert.equal(noBuild.has("buildLabel"), false);
    // The same with the lock off, and of a row that is there twice: what turns the lock on cannot be saved, and the card says why; what turns it off can.
    for (const global of [true, false]) for (const build of [[], [buildRow(252), buildRow(252)], [buildRow("252")], [buildRow(0)]]) {
      const read = plusLockSettings(readWith([...switchRows({ global: !global }), ...build, ...dayRows()])); assert.ok(read.status === "ready");
      const shown = render(locale, { read, initialState: reduce(edit(opened(read.authority), { global }), { type: "reason", value: "Switch it" }) }), unknown = read.authority.gateBuild === null;
      assert.deepEqual([shown.has("buildUnknown"), shown.has("block.buildUnreadable"), /class="button button-primary" disabled=""/.test(shown.html)], [unknown, unknown && global, unknown && global]);
    }
  }
});

test("the card is not there without the lock's rows, and an unreadable lock is said, never shown as Off", () => {
  assert.equal(render("en", { read: { status: "absent" } }).html, "");
  const { html, has } = render("en", { read: { status: "unreadable" } });
  assert.ok(has("unreadable")); assert.equal(/type="checkbox"/.test(html), false);
});

test("a receipt that names another value than the one that was sent settles nothing", () => {
  const command = (key: PlusLockCommand["key"], value: PlusLockCommand["value"]): PlusLockCommand => ({ key, value, expected_revision: 0, reason: "A reason", idempotency_key: "plus-lock-request-0001" });
  const kind = (sent: PlusLockCommand, value: unknown, retrying = false) => plusLockVerdict({ ...receiptOf(sent), setting: { key: sent.key, value, revision: 1 } }, sent, retrying).kind;
  const ten = command(PLUS_LOCK_TRIGGER_DAYS, 10), zero = command(PLUS_LOCK_TRIGGER_DAYS, 0), on = command(PLUS_LOCK_GLOBAL, true), off = command(PLUS_LOCK_LIVE_EVENTS, false);
  for (const [sent, value] of [[ten, 10], [zero, 0], [on, true], [off, false]] as const) assert.equal(kind(sent, value), "success");
  for (const [sent, value] of [[ten, null], [ten, 0], [ten, "10"], [zero, null], [zero, false], [zero, ""], [on, false], [on, 1], [on, null], [off, null], [off, true], [off, 0]] as const)
    for (const retrying of [false, true]) assert.equal(kind(sent, value, retrying), "uncertain", `${sent.key} ${JSON.stringify(value)}`);
  const days = command(PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"HUN":5,"USA":3}'), locks = command(PLUS_LOCK_LIVE_EVENTS_OVERRIDES, '{"HUN":false}');
  assert.equal(kind(days, { USA: 3, HUN: 5 }), "success"); assert.equal(kind(locks, { HUN: false }), "success");
  for (const value of [null, [], {}, { HUN: 5 }, { HUN: 5, USA: 4 }, { HUN: 5, USA: "3" }, '{"HUN":5,"USA":3}']) assert.equal(kind(days, value), "uncertain", JSON.stringify(value));
  for (const value of [null, {}, { HUN: true }, { HUN: 0 }]) assert.equal(kind(locks, value), "uncertain", JSON.stringify(value));
  // An empty map is `[]` in Core's answer.
  for (const key of [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, PLUS_LOCK_LIVE_EVENTS_OVERRIDES] as const) { for (const value of [[], {}]) assert.equal(kind(command(key, "{}"), value), "success"); for (const value of [null, "", { USA: key === PLUS_LOCK_LIVE_EVENTS_OVERRIDES ? true : 3 }]) assert.equal(kind(command(key, "{}"), value), "uncertain"); }
  // In a save: the switch does not follow a number that Core did not confirm.
  const state = reduce(edit(opened(authorityOf({ days: 0 })), { global: true, days: "10" }), { type: "reason", value: "Launch" }), queue = plusLockSaveQueue(state, true, KNOWN, minter());
  const stopped = reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: { ...receiptOf(queue[0]), setting: { ...receiptOf(queue[0]).setting, value: null } } });
  assert.deepEqual([stopped.busy, stopped.outcome, stopped.queue], [false, { kind: "unknown", key: PLUS_LOCK_TRIGGER_DAYS, saved: [] }, [queue[0]]]);
});

test("while a write is in doubt nothing is said to be in effect now: the values are labeled as the last confirmed ones", () => {
  for (const locale of ["en", "hu"]) {
    const [number, broken] = dayRows(10, "x");
    const damaged = plusLockSettings(readWith([...switchRows({ global: false }), buildRow(), { ...number, valid: false, value: null }, { ...broken, valid: false, effective_value: [] }]));
    for (const read of [ready({ overrides: { USA: true } }), damaged, ready({ global: true, fallback: true, overrides: [] })]) {
      assert.ok(read.status === "ready");
      const off = !read.authority.switches.global, state = reduce(edit(opened(read.authority), { global: off }), { type: "reason", value: "Switch it" }), queue = plusLockSaveQueue(state, true, KNOWN, minter());
      const sending = reduce(state, { type: "saveStarted", queue }), doubt = reduce(sending, { type: "commandAnswered", response: null });
      const unread = reduce(doubt, { type: "saveStarted", queue: doubt.queue }, { type: "commandAnswered", response: receiptOf(queue[0], true) }, { type: "checked", read: null });
      const before = render(locale, { read });
      assert.equal(before.has("lastConfirmed"), false); assert.ok(before.has("summaryOff") === off && (off || before.html.includes(escaped(`${before.t("buildsAll")}:`))));
      for (const [name, initialState] of [["on its way", sending], ["in doubt", doubt], ["settled, not read again", unread]] as const) {
        const shown = render(locale, { read, initialState });
        assert.ok(shown.has("lastConfirmed"), name);
        // Neither "Now: ..." nor what the damaged rows mean for members right now.
        for (const key of ["summaryOff", "buildsAll", "daysMapInvalid"]) assert.equal(shown.html.includes(escaped(key === "buildsAll" ? `${shown.t(key)}:` : shown.t(key))), false, `${name}: ${key}`);
        assert.equal(shown.html.includes(escaped(shown.t("invalidStored", { settings: "" }).split(":")[0])), false, name);
      }
    }
  }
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


/**
 * The card on a page that reads its configuration from `core`, as the configuration page does (tests/datesConfigurationReads.test.mts
 * mounts that page itself), and the operator's hand on it. A read without an answer leaves the last rows and takes the operator's rights.
 */
async function mounted(core: FakeCore, run: (card: Mounted) => Promise<void>, reads: { answer: () => PlusLockRead | null } = { answer: core.read }) {
  const holds: boolean[] = [], asked: string[] = [], page = { reads: 0, reload: async (): Promise<PlusLockRead | null> => null };
  // A request that is not a save, or that the bridge would not take, is refused and named at the end: a throw here would only be a lost answer.
  const unexpected: string[] = [];
  const answer = async (path: string, body: Record<string, unknown>) => {
    if (path === "/api/admin/dates_configuration_save" && JSON.stringify(normalizeDatesPlusLockProxyBody("dates_configuration_save", copy(body))) === JSON.stringify(body)) return core.command(body as unknown as PlusLockCommand);
    unexpected.push(`${path} ${JSON.stringify(body)}`);
    return Response.json({ success: false, status_code: 400, error: "invalid-input" }, { status: 400 });
  };
  function Page() {
    const [read, setRead] = React.useState(core.read), [failed, setFailed] = React.useState(false);
    page.reload = async () => { page.reads += 1; const next = reads.answer(); setFailed(next === null); if (next !== null) setRead(next); return next; };
    return createElement(DatesPlusLockCard, { read, canManage: failed ? null : true, onReload: () => page.reload(), readNow: () => page.reload(), latestRead: () => 0, onWritten: () => undefined, onHoldChange: (hold: boolean) => holds.push(hold), initialVocabulary: VOCABULARY });
  }
  await inBrowser(answer, asked, async () => {
    let tree: ReactTestRenderer | undefined;
    try {
      await act(async () => { tree = create(createElement(NextIntlClientProvider, { locale: "en", messages: EN, timeZone: "UTC" }, createElement(Page))); });
      await run({ ...hand(tree!.root), page, holds, asked, /** The page's own Refresh. */ refresh: () => act(async () => { await page.reload(); }) });
    } finally {
      await act(async () => { tree?.unmount(); });
      if (unexpected.length > 0) console.error(`Not a request the bridge takes: ${unexpected.join("; ")}`);
    }
  });
  assert.deepEqual(unexpected, [], "the bridge takes everything the card sends");
}
type Mounted = ReturnType<typeof hand> & { page: { reads: number }; holds: boolean[]; asked: string[]; refresh: () => Promise<void> };

const authorityIn = (core: FakeCore): PlusLockAuthority => { const read = core.read(); assert.ok(read.status === "ready"); return read.authority; };
/** What a member meets, written apart from the planner: active days before the lock, Infinity without a lock. "": a country without its own value. */
function openFor({ switches, days }: PlusLockAuthority, country: string, gated: boolean): number {
  if (!switches.global) return Infinity;
  const needed = gated ? true : country in switches.overrides ? switches.overrides[country] : switches.fallback;
  if (!needed) return Infinity;
  assert.ok(days.status === "ready");
  return country in days.overrides ? days.overrides[country] : days.fallback;
}
const MEMBERS = ["", "CAN", "DEU", "GBR", "HUN", "USA"].flatMap((country) => [false, true].map((gated) => [country, gated] as const));
/**
 * The plan for `patch` on a page that shows `values`, stopped after every number of commands: nobody ever has a stricter
 * lock than the stricter of theirs before and after, and what is left is planned from there and leads to the same state.
 */
function walk(values: Rows, patch: Partial<PlusLockDraft>): string[] {
  const start = opened(authorityOf(values)), wanted = { ...start.draft!, ...patch }, members = MEMBERS.filter(([, gated]) => !gated || values.build !== 0);
  const plan = plusLockPlan(start.authority!, wanted, "A reason", minter());
  assert.notEqual(plan.length, 0);
  const parsed = (command: PlusLockCommand) => typeof command.value === "string" ? JSON.parse(command.value) : command.value;
  const all = fakeCore(values); for (const command of plan) all.write(command.key, parsed(command));
  const end = authorityIn(all);
  for (let stop = 1; stop <= plan.length; stop++) {
    const core = fakeCore(values); for (const command of plan.slice(0, stop)) core.write(command.key, parsed(command));
    for (const [country, gated] of members)
      assert.ok(openFor(authorityIn(core), country, gated) >= Math.min(openFor(start.authority!, country, gated), openFor(end, country, gated)), `${plan.slice(0, stop).map((command) => command.key)}: ${country || "no country"}${gated ? ", gate build" : ""}`);
    // The next command failed: the card reads what is stored and plans the rest anew.
    const failed = reduce(edit(start, patch), { type: "reason", value: "A reason" }, { type: "saveStarted", queue: plan }, ...plan.slice(0, stop).map((command): PlusLockEditorAction => ({ type: "commandAnswered", response: receiptOf(command) })),
      ...(stop < plan.length ? [{ type: "commandAnswered", response: STALE } as const] : []), { type: "authority", authority: authorityIn(core), force: false });
    const rest = plusLockSaveQueue(failed, true, KNOWN, minter());
    assert.deepEqual(rest.map((command) => command.key).sort(), plan.slice(stop).map((command) => command.key).sort());
    for (const command of rest) { core.write(command.key, parsed(command)); for (const [country, gated] of members) assert.ok(openFor(authorityIn(core), country, gated) >= Math.min(openFor(start.authority!, country, gated), openFor(end, country, gated)), `the rest: ${country}`); }
    assert.deepEqual([authorityIn(core).switches, authorityIn(core).days], [end.switches, end.days]);
  }
  return plan.map((command) => command.key);
}

test("a save is planned: whatever command it stops at, no country has a stricter lock than before or after it", () => {
  // Off goes first, also when the same save sets the number to 0; On goes last.
  assert.deepEqual(walk({ ...LIVE }, { global: false, days: "0" }), [PLUS_LOCK_GLOBAL, PLUS_LOCK_TRIGGER_DAYS]);
  assert.deepEqual(walk({ build: 252 }, { global: true, days: "0", rows: [row("HUN", "default", "20")] }), [PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_GLOBAL]);
  // The general number goes down, and one country is to keep its ten days: its number first, although it is Free on older builds.
  assert.deepEqual(walk({ ...LIVE, overrides: { HUN: false } }, { days: "0", rows: [row("HUN", "free", "10")] }), [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, PLUS_LOCK_TRIGGER_DAYS]);
  // The general number goes up and the country gives its own up: the general number first.
  assert.deepEqual(walk({ ...LIVE, days: 0, countryDays: { HUN: 10 }, overrides: [] }, { days: "10", rows: [] }), [PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]);
  // The same of the switches: toward locking the free country first, toward opening the default first.
  assert.deepEqual(walk({ global: true, build: 0, overrides: [] }, { fallback: true, rows: [row("HUN", "free")] }), [PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_LIVE_EVENTS]);
  assert.deepEqual(walk({ global: true, build: 0, fallback: true, overrides: { HUN: false } }, { fallback: false, rows: [] }), [PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES]);
  // The same change on a Core that has no build rule, and on one that does not say: without a rule nobody is locked, so any order
  // will do; without an answer there may be builds that are locked in every country, and Hungary's number has to go first.
  for (const [gateBuild, order] of [[0, [PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]], [null, [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, PLUS_LOCK_TRIGGER_DAYS]]] as const) {
    const authority = { ...authorityOf({ global: true, build: 0, overrides: { HUN: false } }), gateBuild };
    assert.deepEqual(plusLockSaveOrder(authority, { ...plusLockDraft(authority), days: "0", rows: [row("HUN", "free", "10")] }), order, `build rule ${gateBuild}`);
  }
  // Both at once: Hungary becomes locked with days of its own, the United States free.
  assert.deepEqual(walk({ ...LIVE, days: 0, overrides: { HUN: false, USA: true } }, { rows: [row("HUN", "needed", "10"), row("USA", "free")] }), [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, PLUS_LOCK_LIVE_EVENTS_OVERRIDES]);
});

test("a change without a safe order is refused before anything is sent, and goes through in two steps", async () => {
  // PLUS and the days of two countries swapped: whichever map goes first, one of them is locked at once in between.
  const values: Rows = { global: true, build: 260, overrides: { HUN: false, USA: true }, countryDays: { HUN: 0, USA: 10 } };
  const swapped = [row("HUN", "needed", "10"), row("USA", "free", "0")];
  for (const build of [0, 252, 260]) {
    const state = reduce(edit(opened(authorityOf({ ...values, build })), { rows: swapped }), { type: "reason", value: "Swap" });
    assert.equal(plusLockSaveOrder(state.authority!, state.draft!), null);
    assert.equal(plusLockSaveBlock(state, true, KNOWN), "split"); assert.deepEqual(plusLockSaveQueue(state, true, KNOWN, noMint), []);
  }
  // With the global switch Off nobody is locked in between.
  assert.deepEqual(walk({ ...values, global: false }, { rows: swapped }), [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, PLUS_LOCK_LIVE_EVENTS_OVERRIDES]);
  const core = fakeCore(values);
  await mounted(core, async (card) => {
    await card.setLock("Hungary", "needed"); await card.setDays("Hungary", "10"); await card.setLock("United States", "free"); await card.setDays("United States", "0"); await card.reason("Swap");
    card.shows("block.split"); assert.equal(card.button(SAVE).props.disabled, true);
    await card.press(SAVE);
    assert.equal(core.sent.length, 0);
    // What opens first: the United States free, ten days for Hungary; then the rest.
    await card.setLock("Hungary", "free"); await card.setDays("United States", "10"); await card.press(SAVE);
    await card.setLock("Hungary", "needed"); await card.setDays("United States", "0"); await card.reason("Swap, second step"); await card.press(SAVE);
    assert.deepEqual(written(core.sent), [[PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"HUN":10,"USA":10}', 0], [PLUS_LOCK_LIVE_EVENTS_OVERRIDES, '{"HUN":false,"USA":false}', 0],
      [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"HUN":10,"USA":0}', 1], [PLUS_LOCK_LIVE_EVENTS_OVERRIDES, '{"HUN":true,"USA":false}', 1]]);
    card.shows("saved");
  });
});

test("the planner against every order: a plan it finds is safe, and where it finds none there is none", () => {
  // mulberry32: the same 2000 pairs of policies on every run.
  let seed = 20261224;
  const random = (below: number) => { seed = (seed + 0x6d2b79f5) | 0; let bits = Math.imul(seed ^ (seed >>> 15), 1 | seed); bits = (bits + Math.imul(bits ^ (bits >>> 7), 61 | bits)) ^ bits; return ((bits ^ (bits >>> 14)) >>> 0) % below; };
  const policy = () => ({ fallback: random(2) === 1, days: [0, 3, 10, 10][random(4)],
    overrides: Object.fromEntries(["HUN", "USA"].filter(() => random(9) > 0).map((code) => [code, random(2) === 1])), countryDays: Object.fromEntries(["HUN", "USA"].filter(() => random(9) > 0).map((code) => [code, [0, 3, 10, 10][random(4)]])) });
  const orders = <T,>(items: readonly T[]): T[][] => items.length === 0 ? [[]] : items.flatMap((item, at) => orders([...items.slice(0, at), ...items.slice(at + 1)]).map((rest) => [item, ...rest]));
  const found = { safe: 0, none: 0 };
  for (let round = 0; round < 2000; round++) {
    const build = [0, 252][random(2)], from = policy(), to = policy();
    const start = authorityOf({ global: true, build, ...from }), end = authorityOf({ global: true, build, ...to }), changed = plusLockChangedKeys(start, plusLockDraft(end));
    const part = { [PLUS_LOCK_TRIGGER_DAYS]: "days", [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]: "countryDays", [PLUS_LOCK_LIVE_EVENTS_OVERRIDES]: "overrides", [PLUS_LOCK_LIVE_EVENTS]: "fallback", [PLUS_LOCK_GLOBAL]: "global" } as const;
    const isSafe = (order: readonly string[]) => order.every((_, at) => {
      const values: Record<string, unknown> = { global: true, build, ...from }; for (const key of order.slice(0, at + 1)) values[part[key as keyof typeof part]] = (to as Record<string, unknown>)[part[key as keyof typeof part]];
      const between = authorityOf(values);
      return MEMBERS.every(([country, gated]) => (gated && build === 0) || openFor(between, country, gated) >= Math.min(openFor(start, country, gated), openFor(end, country, gated)));
    });
    const order = plusLockSaveOrder(start, plusLockDraft(end));
    if (order === null) { found.none++; assert.equal(orders(changed).some(isSafe), false, JSON.stringify({ build, from, to })); }
    else { found.safe++; assert.deepEqual([...order].sort(), [...changed].sort()); assert.ok(isSafe(order), JSON.stringify({ build, from, to, order })); }
  }
  assert.ok(found.safe > 1000 && found.none > 25, JSON.stringify(found));
});

test("typed, saved, reloaded: the commands leave the browser in order, stop at the refused one, and the edits stay", async () => {
  // Somebody else turns the global switch on and off again while the command for it is on its way (D11): only that row has moved on.
  const core: FakeCore = fakeCore({ overrides: { USA: true } }, ({ key }) => { if (key === PLUS_LOCK_GLOBAL) for (const value of [true, false]) core.write(key, value); return "answered"; });
  await mounted(core, async (card) => {
    await card.reason("Three free days in the US");
    await card.setDays(DEFAULT, "1e2");
    assert.equal(card.button(SAVE).props.disabled, true); assert.equal(card.days(DEFAULT).props.value, "1e2", "the text stays as it was typed");
    await card.press(SAVE);
    assert.equal(core.sent.length, 0);
    await card.setDays(DEFAULT, "5"); await card.setDays("United States", "3");
    await card.setGlobal(true);
    await card.press(SAVE);
    assert.deepEqual(written(core.sent), [[PLUS_LOCK_TRIGGER_DAYS, 5, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":3}', 0], [PLUS_LOCK_GLOBAL, true, 0]]);
    assert.equal(card.page.reads, 4, "before each of the three commands, and after the refusal");
    // The read that follows shows the global switch as somebody else left it; the unsaved edit is still there.
    assert.equal(card.global().props.checked, true);
    assert.match(card.text(), /Not saved: someone else changed the global switch in the meantime/);
    assert.match(card.text(), /Your unsaved changes were kept/);
  });
});

test("the first of several commands is refused, or its answer is lost: nothing follows it, and a retry carries the same request key", async () => {
  for (const fate of ["refused", "lost"] as const) {
    const core = fakeCore({ overrides: { USA: true } }, (_, at) => at === 0 ? fate : "answered");
    await mounted(core, async (card) => {
      await card.setDays(DEFAULT, "5"); await card.setDays("United States", "3"); await card.setGlobal(true); await card.reason("Three rows");
      await card.press(SAVE);
      assert.deepEqual(written(core.sent), [[PLUS_LOCK_TRIGGER_DAYS, 5, 0]], `${fate}: exactly one command left the browser`);
      assert.equal(core.rows.find((item) => item.key === PLUS_LOCK_GLOBAL)!.value, false);
      if (fate === "refused") {
        // Nothing of it was written: the page is read again, the edits stay, and Save starts a new save.
        assert.equal(card.page.reads, 2); card.shows("refused", { setting: say(`settings.${PLUS_LOCK_TRIGGER_DAYS}`), error: "dates-configuration-value-invalid" });
        await card.press(SAVE);
        assert.notEqual(core.sent[1].idempotency_key, core.sent[0].idempotency_key);
      } else {
        assert.equal(card.page.reads, 1, "an outcome in doubt is settled by its own command, not by a read after it");
        card.shows("unknown", { setting: say(`settings.${PLUS_LOCK_TRIGGER_DAYS}`) }); card.shows("lastConfirmed");
        await card.press(RETRY);
        assert.deepEqual(core.sent[1], core.sent[0], "the same request, the same key");
      }
      // Either way the rest follows, each row written once.
      assert.deepEqual(written(core.sent.slice(1)), [[PLUS_LOCK_TRIGGER_DAYS, 5, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":3}', 0], [PLUS_LOCK_GLOBAL, true, 0]]);
      assert.deepEqual(core.rows.map((item) => item.revision), [1, 0, 0, 0, 1, 1]);
      card.shows("saved"); card.hides("lastConfirmed");
      // A read before each command and one at the end; the one after the repeated command is also the next command's.
      assert.equal(card.page.reads, fate === "refused" ? 2 + 3 + 1 : 1 + 1 + 2 + 1);
    });
  }
});

test("a repeated command is answered from the past: the current settings are read, and nothing more is sent when they have changed", async () => {
  // Off with 0 days. A saves 10 days and On; the answer to the first is lost, and B sets the number back to 0.
  const core = fakeCore({ build: 252, days: 0 }, (_, at) => at === 0 ? "lost" : "answered");
  await mounted(core, async (card) => {
    await card.setDays(DEFAULT, "10"); await card.setGlobal(true); await card.reason("Ten days, then on");
    await card.press(SAVE);
    core.write(PLUS_LOCK_TRIGGER_DAYS, 0);
    await card.refresh();
    assert.equal(card.days(DEFAULT).props.value, "10", "a read does not touch a command in doubt");
    await card.press(RETRY);
    assert.deepEqual(core.sent.map((command) => command.key), [PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS], "the switch is not sent on the assumption of ten days");
    assert.deepEqual(core.rows.map((item) => [item.value, item.revision]).filter((_, at) => at === 0 || at === 4), [[false, 0], [0, 2]]);
    // B's number is what the card shows, and turning the lock on is still an unsaved edit to be decided anew.
    assert.deepEqual([card.days(DEFAULT).props.value, card.global().props.checked], ["0", true]);
    card.shows("reviewChanged"); card.shows("savedSoFar", { settings: say(`settings.${PLUS_LOCK_TRIGGER_DAYS}`) });
    // His ten is gone: that is said, and not that his changes were kept (a quick Save would lock at once).
    card.shows("reviewReplaced", { settings: say(`settings.${PLUS_LOCK_TRIGGER_DAYS}`) }); card.hides("rebased");
    card.shows("summaryOff"); // just read: this is in effect now
    await card.setDays(DEFAULT, "10"); await card.press(SAVE);
    assert.deepEqual(written(core.sent.slice(2)), [[PLUS_LOCK_TRIGGER_DAYS, 10, 2], [PLUS_LOCK_GLOBAL, true, 0]]);
  });
});

test("the current settings cannot be read after a repeated command: nothing is sent before the page has been read again", async () => {
  const days = say(`settings.${PLUS_LOCK_TRIGGER_DAYS}`);
  const core = fakeCore({ days: 0 }, (_, at) => at === 0 ? "lost" : "answered"), reads: { answer: () => PlusLockRead | null } = { answer: () => null };
  await mounted(core, async (card) => {
    await card.setDays(DEFAULT, "10"); await card.setGlobal(true); await card.reason("Ten days, then on");
    await card.press(SAVE); await card.press(RETRY);
    assert.deepEqual([core.sent.length, card.page.reads, card.holds.at(-1)], [2, 1, true]);
    // The page's read failed: what the operator may do is not known, which is not the same as not being allowed to.
    card.shows("reviewUnread"); card.shows("savedSoFar", { settings: days }); card.shows("lastConfirmed"); card.shows("block.unread"); card.hides("block.readOnly");
    assert.equal(card.button(SAVE).props.disabled, true);
    await card.press(SAVE);
    // Neither is an answer without readable switches one to write on.
    reads.answer = () => ({ status: "unreadable" });
    await card.refresh();
    card.shows("block.unreadable"); card.shows("reviewUnread"); assert.equal(card.button(SAVE).props.disabled, true);
    await card.press(SAVE);
    assert.deepEqual([core.sent.length, card.page.reads], [2, 2]);
    reads.answer = core.read;
    await card.refresh();
    card.hides("lastConfirmed"); card.hides("reviewUnread"); // any later read of the page settles it
    card.shows("reviewRest"); card.shows("savedSoFar", { settings: days });
    await card.press(SAVE);
    assert.deepEqual(written(core.sent.slice(2)), [[PLUS_LOCK_GLOBAL, true, 0]]);
    card.shows("saved"); card.hides("reviewRest");
  }, reads);
  // B has changed the number since: the read that settles it says so.
  const other = fakeCore({ days: 0 }, (_, at) => at === 0 ? "lost" : "answered"), late: typeof reads = { answer: () => null };
  await mounted(other, async (card) => {
    await card.setDays(DEFAULT, "10"); await card.setGlobal(true); await card.reason("Ten days, then on");
    await card.press(SAVE); await card.press(RETRY);
    other.write(PLUS_LOCK_TRIGGER_DAYS, 0); late.answer = other.read;
    await card.refresh();
    assert.equal(other.sent.length, 2); card.shows("reviewChanged"); card.shows("reviewReplaced", { settings: days }); card.hides("rebased");
    assert.deepEqual([card.days(DEFAULT).props.value, card.global().props.checked], ["0", true]);
  }, late);
});

test("a review says itself what became of the edits: never that they were kept, in both languages", () => {
  const number = `settings.${PLUS_LOCK_TRIGGER_DAYS}`;
  /** Ten days and On, the first answer lost; the repeat settled it, or is about to be sent, and `read` is what is stored now. */
  const after = (read: PlusLockRead | null) => {
    const state = reduce(edit(opened(authorityOf({ days: 0 })), { global: true, days: "10", rows: [row("USA", "needed", "4")] }), { type: "reason", value: "Launch" }), queue = plusLockSaveQueue(state, true, KNOWN, minter());
    assert.equal(queue[0].key, PLUS_LOCK_TRIGGER_DAYS);
    return reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: null }, { type: "saveStarted", queue: [queue[0]] }, { type: "commandAnswered", response: receiptOf(queue[0], true) }, { type: "checked", read });
  };
  const beforeRepeat = (read: PlusLockRead | null) => {
    const state = reduce(edit(opened(authorityOf()), { global: true, rows: [row("CAN", "needed"), row("GBR", "needed"), row("USA", "needed")] }), { type: "reason", value: "Launch" }), queue = plusLockSaveQueue(state, true, KNOWN, minter());
    return reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: null }, { type: "saveStarted", queue: [queue[0]] }, { type: "checked", read });
  };
  for (const locale of ["en", "hu"]) {
    const show = (state: PlusLockEditorState) => render(locale, { read: { status: "ready", authority: state.authority! }, initialState: state });
    // The number is no longer the one this save stored; the switch and the country's number are still unsaved edits.
    const replaced = show(after(ready({ days: 0, revisions: [0, 0, 0, 0, 2, 0] })));
    assert.ok(replaced.has("reviewChanged") && replaced.has("reviewReplaced", { settings: replaced.t(number) }) && replaced.has("savedSoFar", { settings: replaced.t(number) }));
    // Only the build rule moved: nothing the operator entered was replaced, and nothing says so.
    const saysReplaced = (shown: ReturnType<typeof render>) => shown.html.includes(escaped(shown.t("reviewReplaced", { settings: "" }).slice(0, 30)));
    const rule = show(after(ready({ days: 10, build: 252, revisions: [0, 0, 0, 1, 1, 0] })));
    assert.ok(rule.has("reviewChanged")); assert.deepEqual([saysReplaced(replaced), saysReplaced(rule)], [true, false]);
    // The active days are gone, and with them the number typed for the United States: no newer value took its place.
    const gone = show(after(ready({ days: null })));
    assert.ok(gone.has("reviewChanged") && gone.has("reviewDaysGone") && gone.has("daysAbsent")); assert.equal(saysReplaced(gone), false);
    const dropped = show(beforeRepeat(ready({ days: null })));
    assert.ok(dropped.has("reviewRetryChanged") && dropped.has("daysAbsent")); assert.equal(dropped.has("unknown", { setting: dropped.t(`settings.${PLUS_LOCK_GLOBAL}`) }), false);
    for (const [name, shown] of [["replaced", replaced], ["rule", rule], ["gone", gone], ["dropped", dropped]] as const) {
      assert.equal(shown.has("rebased") || shown.has("rebasedDaysGone"), false, name);
      assert.doesNotMatch(shown.html, /changes were kept|megmaradt/i, name);
    }
    // No answer: the page has to be read again, before the rest of a save and before the repeat; not a word about permission.
    for (const [state, key] of [[after(null), "reviewUnread"], [beforeRepeat(null), "reviewRetryUnread"]] as const) {
      const unread = render(locale, { read: { status: "ready", authority: state.authority! }, initialState: state, canManage: null });
      assert.ok(unread.has(key) && unread.has("block.unread") && unread.has("lastConfirmed"), key); assert.equal(unread.has("block.readOnly"), false);
      assert.match(unread.html, /<button type="button" class="button button-primary" disabled=""/);
      assert.match(unread.t(key), locale === "en" ? /Reload .*top of the page: nothing/ : /Töltsd újra .*az oldal tetején: addig sem/);
    }
    // Without a save: the edits that lost their numbers, whether Core has stopped serving them or sends something unreadable.
    const edits = edit(opened(authorityOf(LIVE)), { global: false, days: "7" });
    for (const rows of [lockRows({ ...LIVE, days: null }), [...lockRows({ ...LIVE, days: null }), dayRows()[0]]]) {
      const read = plusLockSettings(readWith(rows)); assert.ok(read.status === "ready");
      const shown = render(locale, { read, initialState: reduce(edits, { type: "authority", authority: read.authority, force: false }) });
      assert.ok(shown.has("rebasedDaysGone")); assert.doesNotMatch(shown.t("rebasedDaysGone"), /Core/);
    }
  }
});

test("the rest of a save has no safe order after a retry: what is stored already is said beside the reason", async () => {
  // Ten days instead of none in general, and PLUS and the own number moved from one country to the other.
  const core = fakeCore({ global: true, build: 252, days: 0, overrides: { HUN: true }, countryDays: { USA: 3 } }, (_, at) => at === 0 ? "lost" : "answered");
  await mounted(core, async (card) => {
    await card.setDays(DEFAULT, "10"); await card.setLock("Hungary", "default"); await card.setDays("Hungary", "3"); await card.setLock("United States", "needed"); await card.setDays("United States", "");
    await card.reason("Hungary instead of the United States");
    assert.equal(card.button(SAVE).props.disabled, false, "as a whole there is an order");
    await card.press(SAVE); await card.press(RETRY);
    assert.deepEqual(written(core.sent), [[PLUS_LOCK_TRIGGER_DAYS, 10, 0], [PLUS_LOCK_TRIGGER_DAYS, 10, 0]]);
    card.shows("block.split"); card.shows("reviewRest"); card.shows("savedSoFar", { settings: say(`settings.${PLUS_LOCK_TRIGGER_DAYS}`) });
    // Until there is no rest any more.
    await card.setLock("Hungary", "needed"); await card.setDays("Hungary", ""); await card.setLock("United States", "default"); await card.setDays("United States", "3");
    card.shows("block.clean"); card.hides("reviewRest");
    await card.setDays(DEFAULT, "12"); card.hides("reviewRest"); // a change of its own, not the rest of that save
  });
});

/** Whether the only command of this change waits for a read of its own; the same for its first sending and for its repeat. `blocked`: there is none while the build rule cannot be read. */
function waits(values: Rows, patch: Partial<PlusLockDraft>, gateBuild = authorityOf(values).gateBuild): boolean | "blocked" {
  const state = reduce(edit(opened({ ...authorityOf(values), gateBuild }), patch), { type: "reason", value: "A reason" }), queue = plusLockSaveQueue(state, true, KNOWN, minter());
  if (plusLockSaveBlock(state, true, KNOWN) === "buildUnreadable") { assert.deepEqual([queue, gateBuild], [[], null]); return "blocked"; }
  assert.equal(queue.length, 1);
  const sending = reduce(state, { type: "saveStarted", queue }), repeating = reduce(sending, { type: "commandAnswered", response: null }, { type: "saveStarted", queue });
  assert.deepEqual([plusLockReadFirst(state), sending.busy, repeating.busy, repeating.attempts], [false, true, true, 2]);
  assert.equal(plusLockReadFirst(sending), plusLockReadFirst(repeating));
  return plusLockReadFirst(sending);
}

test("which command can make the lock stricter is judged by the command alone, whatever the card last read of the other rows", () => {
  // With the lock on, and with it off, where none of this is stricter for anybody: it may be on by now.
  for (const global of [true, false]) for (const gateBuild of [0, 252, null]) {
    const waiting = gateBuild === null ? "blocked" : true;
    const values: Rows = { global, overrides: { HUN: false, USA: true }, countryDays: { DEU: 0, USA: 5 } }, base = plusLockDraft(authorityOf(values)).rows;
    const change = (country: string, patch: Partial<PlusLockRow>) => ({ rows: base.map((item) => item.country === country ? { ...item, ...patch } : item) });
    for (const [name, patch, stricter] of [
      [global ? "Off" : "On", { global: !global }, !global], ["PLUS needed by default", { fallback: true }, true], ["fewer days", { days: "9" }, true], ["more days", { days: "11" }, false],
      ["a free country is locked", change("HUN", { lock: "needed" }), true], ["a country without a number gets one", change("HUN", { days: "30" }), true], ["a locked country is free", change("USA", { lock: "free" }), false],
      ["fewer days for a country", change("USA", { days: "4" }), true], ["more days for a country", change("USA", { days: "6" }), false],
      // The default may be anything by now, although its 10 days were more than the country's 5: only what was the strictest answer already cannot become stricter with it.
      ["a country's own number goes", change("USA", { days: "" }), true], ["a locked country follows the default", change("USA", { lock: "default" }), false],
      ["a new free country", { rows: [...base, row("CAN", "free")] }, false], ["a new locked country", { rows: [...base, row("CAN", "needed")] }, true], ["a country without a day goes", { rows: base.filter((item) => item.country !== "DEU") }, false],
    ] as Array<[string, Partial<PlusLockDraft>, boolean]>) assert.equal(waits(values, patch, gateBuild), stricter && waiting, `${name}, ${global ? "on" : "off"}, build rule ${gateBuild}`);
    assert.equal(waits({ ...values, countryDays: [] }, { rows: base.filter((item) => item.country === "USA").map((item) => ({ ...item, days: "" })) }, gateBuild), waiting, "a free country follows the default");
    assert.equal(waits({ ...values, fallback: true }, { fallback: false }, gateBuild), false, "free by default");
  }
});

test("the judgment against its definition: true exactly where some state of the other rows makes the command stricter for somebody", () => {
  type Policy = { global: boolean; fallback: boolean; lock: boolean | undefined; days: number; own: number | undefined };
  // One country beside the countries without an answer of their own. The general number can always be higher than a country's own.
  const all = { global: [false, true], fallback: [false, true], lock: [undefined, false, true], days: [0, 5, 10, 99], own: [undefined, 0, 5, 10, 99] }, WIDER = { ...all, days: [...all.days, 100] };
  const base = authorityOf({ build: 252 }), days = base.days as Extract<PlusLockAuthority["days"], { status: "ready" }>;
  const authority = ({ global, fallback, lock, days: general, own }: Policy): PlusLockAuthority => ({ ...base, switches: { global, fallback, overrides: lock === undefined ? {} : { HUN: lock } }, days: { ...days, fallback: general, overrides: own === undefined ? {} : { HUN: own } } });
  const others = (key: keyof Policy, values: typeof all) => (Object.keys(values) as Array<keyof Policy>).filter((name) => name !== key)
    .reduce<Array<Partial<Policy>>>((states, name) => states.flatMap((state) => (values[name] as unknown[]).map((value) => ({ ...state, [name]: value }))), [{}]);
  const stricter = (from: PlusLockAuthority, to: PlusLockAuthority) => ["", "HUN"].some((country) => [false, true].some((gated) => openFor(to, country, gated) < openFor(from, country, gated)));
  const judged = { true: 0, false: 0 };
  for (const key of Object.keys(all) as Array<keyof Policy>) for (const from of all[key]) for (const to of all[key]) {
    if (from === to) continue;
    const can = others(key, WIDER).some((state) => stricter(authority({ ...state, [key]: from } as Policy), authority({ ...state, [key]: to } as Policy)));
    for (const state of others(key, all)) {
      const start = opened(authority({ ...state, [key]: from } as Policy)), queue = plusLockPlan(start.authority!, plusLockDraft(authority({ ...state, [key]: to } as Policy)), "A reason", minter());
      assert.equal(queue.length, 1); assert.equal(plusLockReadFirst(reduce(start, { type: "saveStarted", queue })), can, JSON.stringify({ key, from, to, state }));
    }
    judged[`${can}`]++;
  }
  assert.ok(judged.true > 10 && judged.false > 10, JSON.stringify(judged));
});

test("what could not be read is equal to nothing: neither of two such reads is the expected one, and a value that is no number is not an opening one", () => {
  // The plans of this test go past `plusLockSaveBlock`, which makes none of them: the comparison before the command holds on its own.
  const base = authorityOf({ build: 252 }), running = (authority: PlusLockAuthority, command: Partial<PlusLockCommand> = {}) => {
    const start = opened(authority), queue = plusLockPlan(authority, { ...start.draft!, global: true }, "A reason", minter()).map((item) => ({ ...item, ...command }));
    assert.equal(queue.length, 1); return reduce(start, { type: "saveStarted", queue });
  };
  const goesOn = (left: PlusLockAuthority, right: PlusLockAuthority) => { const next = reduce(running(left), { type: "checked", read: { status: "ready", authority: copy(right) } }); assert.equal(next.queue.length, next.busy ? 1 : 0); return next.busy; };
  const { [PLUS_LOCK_TRIGGER_DAYS]: _, [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]: __, ...switches } = base.revisions;
  const unknown = { ...base, gateBuild: null }, unreadable: PlusLockAuthority = { ...base, days: { status: "unreadable" }, revisions: switches }, absent: PlusLockAuthority = { ...unreadable, days: { status: "absent" } }, none = { ...base, gateBuild: 0 };
  for (const [name, settings, same] of [["a rule", base, true], ["no rule", none, true], ["no days", absent, true], ["the rule is not known", unknown, false], ["the days cannot be read", unreadable, false], ["neither", { ...unreadable, gateBuild: null }, false]] as const)
    assert.equal(goesOn(settings, settings), same, name);
  for (const [left, right] of [[base, unknown], [none, unknown], [none, base], [base, unreadable], [absent, unreadable]]) assert.deepEqual([goesOn(left, right), goesOn(right, left)], [false, false]);
  // A command is judged by the value it replaces. Without one that can be read, or without a number of its own, it waits for the read.
  const more = { key: PLUS_LOCK_TRIGGER_DAYS, value: 50 } as const;
  assert.deepEqual([[base, more], [unreadable, more], [absent, more], [base, { ...more, value: Number.NaN }]].map(([authority, command]) => plusLockReadFirst(running(authority as PlusLockAuthority, command as Partial<PlusLockCommand>))), [false, true, true, true]);
});

test("a command in doubt is not delivered blind: the lock is not turned on where the settings are no longer what it was planned on", async () => {
  const global = (core: FakeCore) => { const { value, revision } = core.rows.find((item) => item.key === PLUS_LOCK_GLOBAL)!; return [value, revision]; };
  // One operator. Off with ten days; On never arrives, and Core is rolled back to a version that locks at once.
  const core = fakeCore({ build: 252 }, (_, at) => at === 0 ? "dropped" : "answered");
  await mounted(core, async (card) => {
    await card.setGlobal(true); await card.reason("On, after ten days"); await card.press(SAVE);
    card.shows("unknown", { setting: say(`settings.${PLUS_LOCK_GLOBAL}`) });
    core.rollBack();
    await card.refresh();
    assert.equal(card.days(DEFAULT).props.value, "10", "a page read does not touch a command in doubt");
    await card.press(RETRY);
    assert.deepEqual([core.sent.length, card.page.reads, global(core)], [1, 3, [false, 0]], "the switches were read, and nothing was sent");
    card.shows("reviewRetryChanged"); card.shows("daysAbsent"); card.shows("summaryOff"); card.hides("rebased"); card.hides("unknown", { setting: say(`settings.${PLUS_LOCK_GLOBAL}`) });
    // The change is still there to be decided, and only an explicit Save sends it: a new request.
    assert.deepEqual([card.global().props.checked, card.days(DEFAULT), card.button(SAVE).props.disabled], [true, undefined, false]);
    await card.press(SAVE);
    assert.deepEqual([written(core.sent.slice(1)), core.sent[1].idempotency_key === core.sent[0].idempotency_key], [[[PLUS_LOCK_GLOBAL, true, 0]], false]);
  });
  // Another operator set the number to 0 in the meantime: the same.
  const lowered = fakeCore({ build: 252 }, (_, at) => at === 0 ? "dropped" : "answered");
  await mounted(lowered, async (card) => {
    await card.setGlobal(true); await card.reason("On, after ten days"); await card.press(SAVE);
    lowered.write(PLUS_LOCK_TRIGGER_DAYS, 0);
    await card.press(RETRY);
    assert.deepEqual([lowered.sent.length, global(lowered), card.days(DEFAULT).props.value], [1, [false, 0], "0"]); card.shows("reviewRetryChanged");
  });
  // Nothing has changed, or only by this very command: read first, then the same request under the same key.
  for (const fate of ["dropped", "lost"] as const) {
    const readsAtSend: number[] = [];
    let page: Mounted["page"] | null = null;
    const same = fakeCore({ build: 252 }, (_, at) => { readsAtSend.push(page!.reads); return at === 0 ? fate : "answered"; });
    await mounted(same, async (card) => {
      page = card.page;
      await card.setGlobal(true); await card.reason("On, after ten days"); await card.press(SAVE); await card.press(RETRY);
      assert.equal(same.sent.length, 2, fate); assert.deepEqual(same.sent[1], same.sent[0], "the same request, the same key");
      assert.deepEqual([readsAtSend, card.page.reads, global(same)], [[1, 2], 3, [true, 1]], "read before each sending, and after the repeat"); card.shows("saved");
    });
  }
  // Nothing can be read: nothing is sent, the command stays in doubt, and the next good read makes the retry possible again.
  const blind = fakeCore({ build: 252 }, (_, at) => at === 0 ? "dropped" : "answered"), reads: { answer: () => PlusLockRead | null } = { answer: () => blind.read() };
  await mounted(blind, async (card) => {
    await card.setGlobal(true); await card.reason("On, after ten days"); await card.press(SAVE); reads.answer = () => null; await card.press(RETRY);
    card.shows("reviewRetryUnread"); card.shows("block.unread"); card.hides("block.readOnly"); assert.equal(card.button(RETRY).props.disabled, true);
    reads.answer = () => ({ status: "unreadable" });
    await card.refresh(); await card.press(RETRY);
    card.shows("block.unreadable"); assert.deepEqual([blind.sent.length, card.page.reads, card.global().props.checked], [1, 3, true]);
    reads.answer = blind.read;
    await card.refresh();
    card.shows("unknown", { setting: say(`settings.${PLUS_LOCK_GLOBAL}`) }); card.hides("reviewRetryUnread");
    await card.press(RETRY);
    assert.deepEqual(blind.sent[1], blind.sent[0]); assert.deepEqual(global(blind), [true, 1]); card.shows("saved");
  }, reads);
  // What can only open events goes again at once.
  const opening = fakeCore({ ...LIVE }, (_, at) => at === 0 ? "dropped" : "answered"), unread: typeof reads = { answer: opening.read };
  await mounted(opening, async (card) => {
    await card.setGlobal(false); await card.reason("Off"); await card.press(SAVE);
    unread.answer = () => { assert.equal(opening.sent.length, 2, "sent before anything was read"); return opening.read(); };
    await card.press(RETRY);
    assert.deepEqual([opening.sent[1], global(opening), card.page.reads], [opening.sent[0], [false, 5], 1]); card.shows("saved");
  }, unread);
});

test("the switches come back unreadable under a draft: the draft stays, the values are the last confirmed ones, and nothing is written", async () => {
  const unreadable: PlusLockRead = { status: "unreadable" };
  const disabled = (html: string) => /<button type="button" class="button button-primary" disabled=""/.test(html);
  for (const locale of ["en", "hu"]) {
    for (const values of [{ build: 252 }, LIVE, { global: true, fallback: true, overrides: [] }] as Rows[]) {
      const base = opened(authorityOf(values)), state = reduce(edit(base, { global: !base.draft!.global }), { type: "reason", value: "Switch it" });
      const readable = render(locale, { read: ready(values), initialState: state });
      assert.equal(disabled(readable.html) || readable.has("lastConfirmed"), false, "with a readable set the same draft can be saved");
      const shown = render(locale, { read: unreadable, initialState: state });
      assert.ok(shown.has("unreadable") && shown.has("lastConfirmed") && shown.has("block.unreadable")); assert.equal(disabled(shown.html), true);
      assert.equal(shown.has("summaryOff") || shown.html.includes(escaped(`${shown.t("buildsAll")}:`)) || shown.has("copyDays"), false, "nothing is said to be in effect now");
      assert.equal(/<input type="checkbox"[^>]*checked=""/.test(shown.html), state.draft!.global); assert.ok(shown.html.includes('value="Switch it"'), "the draft is still there");
      // The same of a command in doubt.
      const queue = plusLockSaveQueue(state, true, KNOWN, minter()), doubt = reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: null });
      assert.equal(disabled(render(locale, { read: ready(values), initialState: doubt }).html), false); assert.equal(disabled(render(locale, { read: unreadable, initialState: doubt }).html), true);
    }
    // Only the day rows are missing: the switches can still be saved. Only one of the two, or one that cannot be read: what turns the
    // lock on cannot, and the card says so beside the button; what turns it off can.
    const [number, countries] = dayRows();
    for (const [rows, broken] of [[[], false], [[number], true], [[countries], true], [[number, { ...countries, type: "text" }], true]] as const) for (const global of [true, false]) {
      const read = plusLockSettings(readWith([...lockRows({ global: !global, days: null }), ...rows])); assert.ok(read.status === "ready");
      const shown = render(locale, { read, initialState: reduce(edit(opened(read.authority), { global }), { type: "reason", value: "Switch it" }) });
      assert.deepEqual([disabled(shown.html), shown.has("block.daysUnreadable"), shown.has("daysUnreadable")], [broken && global, broken && global, broken]);
      assert.equal(shown.has("lastConfirmed") || shown.has("unreadable"), false);
    }
  }
  // On the page: no save, until a readable set is back.
  const core = fakeCore({ build: 252 }), reads: { answer: () => PlusLockRead | null } = { answer: () => unreadable };
  await mounted(core, async (card) => {
    await card.setGlobal(true); await card.reason("Switch it"); assert.equal(card.button(SAVE).props.disabled, false); await card.refresh();
    assert.equal(card.button(SAVE).props.disabled, true); await card.press(SAVE);
    assert.deepEqual([core.sent.length, card.global().props.checked], [0, true]);
    reads.answer = core.read; await card.refresh(); card.hides("lastConfirmed"); await card.press(SAVE);
    assert.deepEqual(written(core.sent), [[PLUS_LOCK_GLOBAL, true, 0]]); card.shows("saved");
  }, reads);
  // Between two commands of a save: the one that is on its way is answered, the next one does not leave.
  let release = () => {};
  const running = fakeCore({ build: 252 }, async (_, at) => { if (at === 0) await new Promise<void>((resolve) => { release = resolve; }); return "answered"; }), during: typeof reads = { answer: () => running.read() };
  await mounted(running, async (card) => {
    await card.setDays(DEFAULT, "5"); await card.setGlobal(true); await card.reason("Five days, then on"); await card.press(SAVE);
    during.answer = () => unreadable; await card.refresh();
    await act(async () => { release(); });
    assert.deepEqual(written(running.sent), [[PLUS_LOCK_TRIGGER_DAYS, 5, 0]]);
    card.shows("reviewUnread"); card.shows("savedSoFar", { settings: say(`settings.${PLUS_LOCK_TRIGGER_DAYS}`) }); assert.equal(card.global().props.checked, true);
    during.answer = running.read; await card.refresh(); await card.press(SAVE);
    assert.deepEqual(written(running.sent.slice(1)), [[PLUS_LOCK_GLOBAL, true, 0]]); card.shows("saved");
  }, during);
});

test("a read under unsaved edits: what nobody touched here comes from the read, so a save sends the operator's own change only", async () => {
  const core = fakeCore({ ...LIVE, overrides: { HUN: true, USA: true }, countryDays: { USA: 3 } });
  await mounted(core, async (card) => {
    await card.setDays(DEFAULT, "7"); await card.reason("A week");
    // Another operator switches the lock off, frees the other countries and Hungary, gives the USA 4 and Germany 2.
    core.write(PLUS_LOCK_GLOBAL, false); core.write(PLUS_LOCK_LIVE_EVENTS, true);
    core.write(PLUS_LOCK_LIVE_EVENTS_OVERRIDES, { HUN: false, USA: true }); core.write(PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, { DEU: 2, USA: 4 });
    await card.refresh();
    assert.deepEqual([card.global().props.checked, card.lock(DEFAULT).props.value, card.lock("Hungary").props.value, card.days("United States").props.value, card.days("Germany").props.value, card.days(DEFAULT).props.value],
      [false, "needed", "free", "4", "2", "7"]);
    card.shows("rebased");
    await card.press(SAVE);
    assert.deepEqual(written(core.sent), [[PLUS_LOCK_TRIGGER_DAYS, 7, 0]], "only the days are sent");
    assert.equal(core.rows.find((item) => item.key === PLUS_LOCK_GLOBAL)!.value, false, "the lock stays off");
  });
});

test("Refresh asks before it drops edits, replaces them with what is stored, and the page is told when there is something to hold", async () => {
  const core = fakeCore(LIVE);
  await mounted(core, async (card) => {
    assert.deepEqual(card.holds, [false]);
    await card.setDays(DEFAULT, "7");
    assert.deepEqual(card.holds, [false, true], "unsaved edits: the page must not unmount the card");
    core.write(PLUS_LOCK_TRIGGER_DAYS, 20);
    await card.press(EN.common.refresh);
    assert.deepEqual(card.asked, [say("discard")]);
    assert.deepEqual([card.days(DEFAULT).props.value, card.page.reads, card.holds.at(-1)], ["20", 1, false]);
    card.hides("rebased");
  });
});

test("the last country's row removed: an empty object leaves the browser for each map, never a list", async () => {
  const core = fakeCore({ ...LIVE, overrides: { USA: true }, countryDays: { USA: 3 } });
  await mounted(core, async (card) => {
    await act(async () => { card.group("United States").findAllByType("button")[0].props.onClick(); });
    await card.reason("Every country follows the default"); await card.press(SAVE);
    assert.deepEqual(written(core.sent).sort(), [[PLUS_LOCK_LIVE_EVENTS_OVERRIDES, "{}", 2], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, "{}", 0]]);
    card.shows("saved"); assert.equal(card.group("United States"), undefined);
  });
});

test("a country row is a group with the country's name, and stays the same row while its country is chosen", async () => {
  await mounted(fakeCore({ ...LIVE, overrides: { USA: true } }), async (card) => {
    await card.press(say("addCountry"));
    const fresh = card.group(say("newCountry")), select = fresh.findAllByType("select")[0];
    assert.equal(fresh.findAllByType("button")[0].props["aria-label"], undefined, "a row without a country is just removed");
    await card.setCountry(say("newCountry"), "HUN");
    // The same element, so the browser keeps the focus in it (arrow keys on a closed select go on choosing).
    assert.equal(card.group("Hungary"), fresh); assert.equal(card.group("Hungary").findAllByType("select")[0], select);
    assert.equal(fresh.findAllByType("button")[0].props["aria-label"], say("removeCountryNamed", { country: "Hungary" }));
    await card.press(say("addCountry")); await card.setCountry(say("newCountry"), "DEU");
    // An error belongs to its own field, by id.
    await card.setDays("Germany", "1e2");
    const { "aria-invalid": invalid, "aria-describedby": described } = card.days("Germany").props;
    assert.equal(invalid, true); assert.equal(text(card.root.findAll((item) => item.type === "small" && item.props.id === described)[0]), say("daysInvalidCountry", { minimum: 0, maximum: 100 }));
    assert.deepEqual([card.days("Hungary").props["aria-invalid"], card.days("Hungary").props["aria-describedby"]], [false, undefined]);
    await card.setDays(DEFAULT, "");
    const general = card.days(DEFAULT).props;
    assert.equal(general["aria-invalid"], true); assert.equal(text(card.root.findAll((item) => item.type === "small" && item.props.id === general["aria-describedby"])[0]), say("daysInvalid", { minimum: 0, maximum: 100 }));
    await act(async () => { card.group("Germany").findAllByType("button")[0].props.onClick(); });
    assert.equal(card.group("Germany"), undefined); assert.notEqual(card.group("Hungary"), undefined); assert.notEqual(card.group("United States"), undefined);
  });
});
