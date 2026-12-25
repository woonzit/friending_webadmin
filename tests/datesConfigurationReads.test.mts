import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React, { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { NextIntlClientProvider } from "next-intl";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import DatesConfigurationPage from "../app/(dashboard)/dates/configuration/page.tsx";
import DatesPlusLockCard from "../components/DatesPlusLockCard.tsx";
import { projectDatesAdminBody } from "../lib/datesAdminProjection.ts";
import { PLUS_GATES_FROM_BUILD, PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES } from "../lib/datesPlusLock.ts";
import { createOrderedReads } from "../lib/orderedReads.ts";
import type { PlusLockCommand } from "../lib/datesPlusLockEditor.ts";
import { DEFAULT, EN, RETRY, SAVE, copy, fakeCore, hand, inBrowser, say, text, written, type FakeCore } from "./support/plusLockCore.mts";
import { CONFIGURATION } from "./support/plusLockRows.mts";

// D-173, W08 and W10 to W13: the reads of AreYouIn -> Configuration overlap each other and its saves, and a command that can make the
// PLUS lock stricter waits for a read of its own ("read before tighten", lib/datesPlusLockEditor.ts). Here the real page is mounted, on
// a Core whose answers can be held back one by one.
Object.assign(globalThis, { React, IS_REACT_ACT_ENVIRONMENT: true });
const fixture = (path: string) => JSON.parse(readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8"));
// GENUINE bodies; the principal is DERIVED (an administrator of the consoles with the one capability the card asks for).
const REASONS = fixture("dates_external_admin_wire/admin-reason-list-external.json"), VOCABULARY = fixture("auth_policy_wire/webadmin-vocabulary-clean.json");
const OPERATOR = "operator@example.com";
const ME = { success: true, status_code: 200, message: 200, status: 200, can_send: 0, email: OPERATOR, role: "admin",
  dates: { email: OPERATOR, role: "administrator", rank: 40, linked_uid: null, sensitive_location: false, break_glass: false, capabilities: ["dates_configuration_manage"] } };

const settled = () => new Promise((resolve) => setImmediate(resolve));

test("ordered reads: an overtaken read is not shown, and its caller gets the newest answer", async () => {
  const shown: string[] = [], numbers: number[] = [];
  /** A read whose answer is given by hand. */
  const held = () => { let answer = (_: string) => {}; const asked: number[] = []; const ask = () => { asked.push(1); return new Promise<(order: number) => string>((resolve) => { answer = (value) => resolve((order) => { shown.push(value); numbers.push(order); return value; }); }); }; return { ask, asked, answer: (value: string) => answer(value) }; };
  // The later one answers first.
  let reads = createOrderedReads<string>(), first = held(), second = held();
  let one = reads.read(first.ask), two = reads.read(second.ask);
  assert.equal(reads.latest(), 2, "as soon as it is asked for");
  second.answer("newer"); await two; first.answer("older");
  assert.deepEqual([await one, await two, shown], ["newer", "newer", ["newer"]]);
  // In the order they were asked, both are shown: the first is no more out of date than the page without it.
  shown.length = 0; reads = createOrderedReads(); first = held(); second = held();
  one = reads.read(first.ask); two = reads.read(second.ask);
  first.answer("a"); second.answer("b");
  assert.deepEqual([await one, await two, shown], ["a", "b", ["a", "b"]]);
  // A save after both, and no read after it yet: what they bring is not shown, and Core is asked once more, for both.
  shown.length = 0; reads = createOrderedReads(); first = held(); second = held();
  one = reads.read(first.ask); two = reads.read(second.ask); reads.written();
  first.answer("before the save"); await settled(); second.answer("before the save, too"); await settled();
  assert.deepEqual([shown, first.asked.length, second.asked.length], [[], 2, 1]);
  first.answer("after the save");
  assert.deepEqual([await one, await two, shown], ["after the save", "after the save", ["after the save"]]);
  assert.deepEqual([numbers.at(-1), reads.latest()], [3, 3], "a question that is asked once more is a read of its own");
  // A save that was read after: the older read joins that one.
  shown.length = 0; reads = createOrderedReads(); first = held(); second = held();
  one = reads.read(first.ask); reads.written(); two = reads.read(second.ask);
  first.answer("before the save"); await settled(); assert.deepEqual([shown, first.asked.length], [[], 1]);
  second.answer("after the save"); assert.deepEqual([await one, shown], ["after the save", ["after the save"]]);
});

/** As the browser draws the console: what one moment brings is drawn at once and after it, not at every change of the state. */
const CONCURRENT = { unstable_isConcurrent: true } as Parameters<typeof create>[1];
type Row = Record<string, any>;
type Held = { path: string; release: () => Promise<void>; /** The same within an `act` of the test's own. */ hand: () => void };
/**
 * The page of `core`. Every answer to a path in `holding` is taken when it is asked for, and handed over on `release`;
 * `control.late`: this read of the settings is answered by Core itself only then. `served`: what each read was told, by its number.
 */
async function onPage(core: FakeCore, run: (page: Awaited<ReturnType<typeof eyes>>) => Promise<void>) {
  const asked: string[] = [], holding = new Set<string>(), held: Held[] = [], requests: Array<{ path: string; body: Record<string, unknown> }> = [], served = new Map<number, Row[] | null>(), control = { failing: false, late: () => false };
  const answer = async (url: string, body: Record<string, unknown>): Promise<Response> => {
    const path = url.replace("/api/admin/", "");
    requests.push({ path, body: copy(body) });
    const number = requests.filter((request) => request.path === "dates_configuration").length, late = path === "dates_configuration" && control.late();
    const release = async () => { if (holding.has(path)) await new Promise<void>((resolve) => held.push({ path, hand: resolve, release: () => act(async () => { resolve(); }) })); };
    if (late) await release();
    const told = core.told(); if (path === "dates_configuration") served.set(number, control.failing ? null : copy(told));
    const response = path === "dates_configuration" ? control.failing ? Response.json({ success: false, status_code: 500, error: "core-unavailable" }, { status: 500 })
        : Response.json(projectDatesAdminBody("dates_configuration", { ...CONFIGURATION, settings: [...CONFIGURATION.settings, ...told] }))
      : path === "dates_reason_list" ? Response.json({ ...REASONS, reasons: body.scope === "all" || body.scope === "activity" ? REASONS.reasons : [] })
      : path === "admin_me" ? Response.json(ME) : path === "get_settings" ? Response.json(VOCABULARY)
      : path === "dates_configuration_save" ? await core.command(body as unknown as PlusLockCommand)
      : Response.json({ success: false, status_code: 404, error: "not-found" }, { status: 404 });
    if (!late) await release();
    return response;
  };
  await inBrowser(answer, asked, async () => {
    let tree: ReactTestRenderer | undefined;
    try {
      await act(async () => { tree = create(createElement(PathnameContext.Provider, { value: "/dates/configuration" },
        createElement(NextIntlClientProvider, { locale: "en", messages: EN, timeZone: "UTC" }, createElement(DatesConfigurationPage))), CONCURRENT); });
      await run(await eyes(tree!.root, { holding, held, requests, served, control }));
    } finally { await act(async () => { tree?.unmount(); }); }
  });
}
async function eyes(root: ReactTestInstance, on: { holding: Set<string>; held: Held[]; requests: Array<{ path: string; body: Record<string, unknown> }>; served: Map<number, Row[] | null>; control: { failing: boolean; late: () => boolean } }) {
  const press = (label: string) => act(async () => { root.findAllByType("button").find((item) => text(item) === label)!.props.onClick(); });
  const copyOf = EN.datesAdmin.configuration;
  return { ...on, root, text: () => text(root),
    /** The lock card, as it is on the page now. */
    card: () => hand(root.findAll((item) => item.type === "section" && item.props["aria-labelledby"] === "dates-plus-lock-title")[0]),
    refresh: () => press(EN.common.refresh), retry: () => press(EN.common.retry), failed: () => text(root).includes(copyOf.loadError),
    reads: () => on.requests.filter(({ path }) => path === "dates_configuration").length,
    /** What the runtime help says of the global switch: its value in effect. */
    async help(): Promise<string> {
      await press(copyOf.runtimeHelp.button);
      const row = root.findAll((item) => item.type === "article" && item.findAllByType("code").some((code) => text(code) === PLUS_LOCK_GLOBAL))[0], value = text(row.findAllByType("dd")[0]);
      await act(async () => { root.findAllByProps({ "aria-label": EN.common.close })[0].props.onClick(); });
      return value;
    },
    setScope: (value: string) => act(async () => { root.findAll((item) => item.type === "select" && item.props.value === "all")[0].props.onChange({ target: { value } }); }) };
}
const sayLock = say;
const [ON, OFF] = [EN.common.enabled, EN.common.disabled] as [string, string];

test("a refresh that began before a save and ends after it does not bring the old settings back, on the card or in the help", async () => {
  // The refresh ends after the read that follows the save, or between the two.
  for (const last of ["the refresh", "the read after the save"] as const) {
    const core = fakeCore({ build: 252 });
    await onPage(core, async (page) => {
      assert.deepEqual([page.card().global().props.checked, await page.help(), page.reads()], [false, OFF, 1]);
      page.holding.add("admin_me"); await page.refresh();
      assert.equal(page.held.length, 1);
      if (last === "the refresh") page.holding.clear();
      await page.card().setGlobal(true); await page.card().reason("Launch"); await page.card().press(SAVE);
      page.card().shows("saved");
      // The refresh has read Off at revision 0, from before the save, and so has the read that the command itself waited for.
      if (last === "the read after the save") {
        assert.equal(page.held.length, 3);
        for (const early of [0, 1]) {
          await page.held[early].release();
          assert.equal(page.card().global().props.checked, true); page.card().shows("saved"); page.card().hides("summaryOff");
        }
        await page.held[2].release();
      } else await page.held[0].release();
      assert.deepEqual([page.card().global().props.checked, await page.help(), page.reads(), page.failed()], [true, ON, 4, false], last);
      page.card().shows("saved"); page.card().shows("summaryGate", { build: 252 }); page.card().hides("summaryOff");
      assert.deepEqual([core.rows[0].value, core.rows[0].revision], [true, 1]);

      // A read that began later is shown whatever it says: another operator turns the switch off again ...
      page.holding.clear(); core.write(PLUS_LOCK_GLOBAL, false); await page.refresh();
      assert.deepEqual([page.card().global().props.checked, await page.help(), core.rows[0].revision], [false, OFF, 2]);
      page.card().shows("summaryOff"); page.card().hides("saved");
      // ... or the database is put back to where it was: an older revision, in a later read.
      Object.assign(core.rows[0], { value: true, effective_value: true, revision: 0 }); await page.refresh();
      assert.deepEqual([page.card().global().props.checked, await page.help()], [true, ON]);
    });
  }
});

test("a read that began before a save does not count as the one that is asked for after a repeated command", async () => {
  // Off with no days. Ten days, then On: the first answer is lost, the repeat settles it, and the read after it fails.
  const core = fakeCore({ build: 252, days: 0 }, (_, at) => at === 0 ? "lost" : "answered");
  await onPage(core, async (page) => {
    page.holding.add("admin_me"); await page.refresh(); page.holding.clear();
    await page.card().setDays(DEFAULT, "10"); await page.card().setGlobal(true); await page.card().reason("Ten days, then on"); await page.card().press(SAVE);
    page.control.failing = true; await page.card().press(RETRY);
    assert.deepEqual([core.sent.length, page.failed()], [2, true]);
    page.card().shows("reviewUnread"); page.card().shows("block.unread"); page.card().hides("block.readOnly");
    // Now the refresh from before all this ends, with no days: it is not what is stored now.
    await page.held[0].release();
    page.card().shows("reviewUnread"); page.card().hides("reviewChanged");
    assert.deepEqual([page.card().days(DEFAULT).props.value, page.card().button(SAVE).props.disabled, core.sent.length], ["10", true, 2]);
    page.control.failing = false; await page.retry();
    page.card().hides("reviewUnread"); page.card().shows("savedSoFar", { settings: say(`settings.${PLUS_LOCK_TRIGGER_DAYS}`) });
    await page.card().press(SAVE);
    assert.deepEqual(written(core.sent.slice(2)), [[PLUS_LOCK_GLOBAL, true, 0]]); page.card().shows("saved"); assert.equal(await page.help(), ON);
  });
  // The read of the check itself is overtaken by a save elsewhere on the page and by its read: the check gets that one's answer.
  const other = fakeCore({ build: 252, days: 0 }, (_, at) => at === 0 ? "lost" : "answered");
  await onPage(other, async (page) => {
    await page.card().setDays(DEFAULT, "10"); await page.card().setGlobal(true); await page.card().reason("Ten days, then on"); await page.card().press(SAVE);
    page.holding.add("dates_configuration"); await page.card().press(RETRY);
    assert.deepEqual([other.sent.length, page.held.length], [2, 1], "waiting for the check");
    // Somebody sets the number back while the check is on its way; a Refresh that began after that sees it.
    page.holding.clear(); other.write(PLUS_LOCK_TRIGGER_DAYS, 0); await page.refresh();
    await page.held[0].release();
    assert.equal(other.sent.length, 2, "the switch does not follow a number that is no longer stored");
    page.card().shows("reviewChanged"); assert.deepEqual([page.card().days(DEFAULT).props.value, page.card().global().props.checked], ["0", true]);
  });
});

test("a read that a save made out of date is asked again, for the reasons that are selected then", async () => {
  const core = fakeCore({ global: true, build: 252 }, () => "lost");
  await onPage(core, async (page) => {
    page.holding.add("dates_reason_list"); await page.setScope("message"); page.holding.clear();
    // The save ends in doubt, so no read of its own follows it; and what turns the lock off does not wait for one.
    await page.card().setGlobal(false); await page.card().reason("Off");
    page.holding.add("dates_configuration_save"); await page.card().press(SAVE); page.holding.clear();
    const [scoped, save] = page.held;
    await save.release(); await scoped.release();
    assert.deepEqual(page.requests.filter(({ path }) => path === "dates_reason_list").map(({ body }) => body.scope), ["all", "message", "message"]);
    assert.deepEqual([page.failed(), page.card().global().props.checked, await page.help()], [false, false, OFF]);
  });
});

/** One operator: the lock is Off without active days; ten days, then On, in one save. Its first answer is on its way. */
async function tenDaysThenOn(page: Awaited<ReturnType<typeof eyes>>) {
  await page.card().setDays(DEFAULT, "10"); await page.card().setGlobal(true); await page.card().reason("Ten days, then on");
  page.holding.add("dates_configuration_save"); await page.card().press(SAVE); page.holding.clear();
  assert.equal(page.held.length, 1, "the first command is on its way");
}
const stored = (core: FakeCore, key: string) => { const row = core.rows.find((item) => item.key === key); return row && [row.value, row.revision]; };
const TEN_DAYS = say(`settings.${PLUS_LOCK_TRIGGER_DAYS}`);

test("a running save does not turn the lock on after the page has read that the settings it was planned on are gone", async () => {
  // Core is rolled back while the answer to the first command is on its way: a Core without active days locks at once.
  // The page's own read of that is there before the answer, or with it and not drawn yet, or still waiting for its other half.
  for (const read of ["before the answer", "with the answer", "not complete yet"] as const) {
    const core = fakeCore({ build: 252, days: 0 });
    await onPage(core, async (page) => {
      await tenDaysThenOn(page);
      assert.deepEqual(stored(core, PLUS_LOCK_TRIGGER_DAYS), [10, 1]);
      core.rollBack();
      if (read !== "before the answer") page.holding.add("admin_me");
      await page.refresh(); page.holding.clear();
      assert.equal(page.failed(), false);
      if (read === "with the answer") await act(async () => { page.held[1].hand(); page.held[0].hand(); });
      else await page.held[0].release();
      assert.deepEqual([written(core.sent), stored(core, PLUS_LOCK_GLOBAL)], [[[PLUS_LOCK_TRIGGER_DAYS, 10, 0]], [false, 0]], `${read}: exactly one request left the browser`);
      // The draft stays, what is stored is said, and it is up to the operator.
      page.card().shows("reviewChanged"); page.card().shows("savedSoFar", { settings: TEN_DAYS }); page.card().shows("daysAbsent"); page.card().shows("summaryOff"); page.card().hides("rebased"); page.card().hides("saved");
      assert.deepEqual([page.card().global().props.checked, page.card().days(DEFAULT), page.card().button(SAVE).props.disabled], [true, undefined, false]);
      if (read === "not complete yet") await page.held[1].release();
      page.card().shows("reviewChanged"); assert.equal(core.sent.length, 1);
      // Only an explicit Save turns the lock on now.
      await page.card().press(SAVE);
      assert.deepEqual(written(core.sent.slice(1)), [[PLUS_LOCK_GLOBAL, true, 0]]); page.card().shows("saved");
    });
  }
  // The page could not read at all: nothing more is sent either. If it can read again by the time of the answer, it is the command's
  // own read that decides: On follows the ten days it was planned on, and stays away from a Core that has none.
  for (const later of ["fails still", "reads the same", "reads the rollback"] as const) {
    const core = fakeCore({ build: 252, days: 0 });
    await onPage(core, async (page) => {
      await tenDaysThenOn(page);
      page.control.failing = true; await page.refresh(); page.control.failing = later === "fails still"; if (later === "reads the rollback") core.rollBack();
      assert.equal(page.failed(), true); await page.held[0].release();
      assert.deepEqual([page.failed(), core.sent.length, stored(core, PLUS_LOCK_GLOBAL), page.card().global().props.checked], later === "fails still" ? [true, 1, [false, 0], true] : later === "reads the same" ? [false, 2, [true, 1], true] : [false, 1, [false, 0], true], later);
      if (later === "reads the same") return page.card().shows("saved");
      page.card().shows(later === "fails still" ? "reviewUnread" : "reviewChanged"); page.card().shows("savedSoFar", { settings: TEN_DAYS });
      if (later === "fails still") { page.control.failing = false; core.rollBack(); await page.retry(); page.card().shows("reviewChanged"); }
      page.card().shows("daysAbsent"); assert.equal(core.sent.length, 1);
    });
  }
  // The settings are read again, still as expected, but by then the page has asked for one more read: that is the one that counts.
  const twice = fakeCore({ build: 252, days: 0 });
  await onPage(twice, async (page) => {
    await tenDaysThenOn(page); await page.refresh();
    page.holding.add("dates_configuration"); await page.held[0].release();
    assert.deepEqual([page.held.length, twice.sent.length], [2, 1], "waiting for the settings");
    twice.rollBack(); await page.refresh(); page.holding.clear();
    await page.held[1].release();
    assert.deepEqual([written(twice.sent), stored(twice, PLUS_LOCK_GLOBAL)], [[[PLUS_LOCK_TRIGGER_DAYS, 10, 0]], [false, 0]]); page.card().shows("reviewChanged");
  });
  // Later in a longer save: the read comes while the second command is on its way.
  const longer = fakeCore({ build: 252, days: 0 });
  await onPage(longer, async (page) => {
    await page.card().setDays("United States", "5"); await tenDaysThenOn(page);
    page.holding.add("dates_configuration_save"); await page.held[0].release(); page.holding.clear();
    longer.rollBack(); await page.refresh(); await page.held[1].release();
    assert.deepEqual(written(longer.sent), [[PLUS_LOCK_TRIGGER_DAYS, 10, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":5}', 0]]);
    page.card().shows("reviewChanged"); page.card().shows("savedSoFar", { settings: `${TEN_DAYS}, ${say(`settings.${PLUS_LOCK_TRIGGER_DAYS_OVERRIDES}`)}` });
  });
});

/** The reads of the settings and the commands, in the order in which they left the browser, from the request `since` on. */
const sequence = (page: Awaited<ReturnType<typeof eyes>>, since: number) => page.requests.slice(since).filter(({ path }) => path.startsWith("dates_configuration")).map(({ path, body }) => path === "dates_configuration" ? "read" : body.key);

test("an ordinary save: a read, then its command, for each command that can make the lock stricter, and it completes", async () => {
  const stricter = fakeCore({ build: 252, days: 10, overrides: { USA: true }, countryDays: { USA: 5 } });
  await onPage(stricter, async (page) => {
    const before = page.requests.length;
    await page.card().setDays(DEFAULT, "7"); await page.card().setDays("United States", "3"); await page.card().setLock(DEFAULT, "needed"); await page.card().setGlobal(true); await page.card().reason("Stricter in every row"); await page.card().press(SAVE);
    assert.deepEqual(sequence(page, before), ["read", PLUS_LOCK_TRIGGER_DAYS, "read", PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, "read", PLUS_LOCK_LIVE_EVENTS, "read", PLUS_LOCK_GLOBAL, "read"]);
    assert.deepEqual(stricter.rows.map((item) => item.revision), [1, 1, 0, 0, 1, 1]); page.card().shows("saved"); assert.equal(await page.help(), ON);
  });
  // With and without a refresh in the middle that shows the same settings. Drawn late: the browser draws nothing before the save is
  // complete, so the card is handed the reads in the middle after its writes.
  for (const refresh of ["none", "the same", "the same, drawn late"] as const) {
    const core = fakeCore({ build: 252, days: 0 });
    await onPage(core, async (page) => {
      await page.refresh(); // before the save, and nothing new
      const before = page.requests.length;
      await page.card().setDays("United States", "5"); await tenDaysThenOn(page);
      if (refresh !== "none") await page.refresh();
      // The read after the whole save is held: what the card says until then is what the save has written, not an older read.
      const command = core.command; core.command = async (sent) => { if (sent.key === PLUS_LOCK_GLOBAL) page.holding.add("admin_me"); return command(sent); };
      if (refresh === "the same, drawn late") await act(async () => { page.held[0].hand(); for (let turn = 0; page.held.length === 1 && turn < 500; turn++) await settled(); });
      else await page.held[0].release();
      assert.equal(page.held.length, 2, "the read after the save is on its way");
      assert.deepEqual(written(core.sent), [[PLUS_LOCK_TRIGGER_DAYS, 10, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":5}', 0], [PLUS_LOCK_GLOBAL, true, 0]]);
      assert.equal(new Set(core.sent.map((sent) => sent.idempotency_key)).size, 3);
      // More days in general can only open events: that command leaves at once, the other two after a read of their own.
      assert.deepEqual(sequence(page, before), [PLUS_LOCK_TRIGGER_DAYS, ...(refresh === "none" ? [] : ["read"]), "read", PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, "read", PLUS_LOCK_GLOBAL, "read"]);
      for (const last of [false, true]) {
        page.card().shows("saved"); page.card().shows("summaryDays", { days: 10 }); page.card().hides("summaryOff");
        assert.deepEqual([page.card().global().props.checked, page.card().days(DEFAULT).props.value], [true, "10"]);
        if (!last) await page.held[1].release();
      }
      assert.deepEqual([page.failed(), await page.help()], [false, ON]);
    });
  }
});

test("a running save goes on with what can only open events, whatever the page has read; a lower number is not that, although the lock was off", async () => {
  // Another operator changes the default lock in the meantime. More days in general, and more for the United States.
  const core = fakeCore({ global: true, build: 252, days: 5, overrides: { USA: true }, countryDays: { USA: 3 } });
  await onPage(core, async (page) => {
    await page.card().setDays(DEFAULT, "10"); await page.card().setDays("United States", "20"); await page.card().reason("More days");
    page.holding.add("dates_configuration_save"); await page.card().press(SAVE); page.holding.clear();
    core.write(PLUS_LOCK_LIVE_EVENTS, true); await page.refresh();
    const readsAtSend: number[] = [], command = core.command; core.command = async (sent) => { readsAtSend.push(page.reads()); return command(sent); };
    await page.held[0].release();
    assert.deepEqual([written(core.sent), readsAtSend], [[[PLUS_LOCK_TRIGGER_DAYS, 10, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":20}', 0]], [2]], "sent without a read");
    page.card().shows("summaryDays", { days: 10 }); assert.deepEqual([page.reads(), page.card().lock(DEFAULT).props.value], [3, "needed"]);
  });
  // Planned while the lock was off: no days for the United States. The page has read that it was turned on.
  const turned = fakeCore({ build: 252, days: 5, overrides: { USA: true }, countryDays: { USA: 3 } });
  await onPage(turned, async (page) => {
    await page.card().setDays(DEFAULT, "10"); await page.card().setDays("United States", "0"); await page.card().reason("While it is off");
    page.holding.add("dates_configuration_save"); await page.card().press(SAVE); page.holding.clear();
    turned.write(PLUS_LOCK_GLOBAL, true); await page.refresh(); await page.held[0].release();
    assert.deepEqual(written(turned.sent), [[PLUS_LOCK_TRIGGER_DAYS, 10, 0]]);
    page.card().shows("reviewChanged"); page.card().shows("summaryDays", { days: 10 }); assert.equal(page.card().days("United States").props.value, "0", "still an unsaved edit");
  });
});

test("a save does not start from settings that the page has already read to be others", async () => {
  // The read came while the card was busy with a save of its own, and the one after that save has not answered yet.
  const core = fakeCore({ build: 252, days: 0 });
  await onPage(core, async (page) => {
    await page.card().setDays(DEFAULT, "10"); await page.card().reason("Ten days");
    page.holding.add("dates_configuration_save"); await page.card().press(SAVE); page.holding.clear();
    core.rollBack(); await page.refresh();
    page.holding.add("admin_me"); await page.held[0].release(); page.holding.clear();
    page.card().shows("saved");
    await page.card().setGlobal(true); await page.card().reason("Then on"); await page.card().press(SAVE);
    assert.deepEqual([core.sent.length, stored(core, PLUS_LOCK_GLOBAL)], [1, [false, 0]]); page.card().shows("reviewChanged"); page.card().shows("daysAbsent");
  });
  // The same of a command in doubt: no days at all, planned while the lock was off, never arrived; the lock is on by now.
  const doubt = fakeCore({ build: 252 }, (_, at) => at === 0 ? "dropped" : "answered");
  await onPage(doubt, async (page) => {
    await page.card().setDays(DEFAULT, "0"); await page.card().reason("While it is off"); await page.card().press(SAVE);
    doubt.write(PLUS_LOCK_GLOBAL, true); await page.refresh(); await page.card().press(RETRY);
    assert.deepEqual([doubt.sent.length, stored(doubt, PLUS_LOCK_TRIGGER_DAYS)], [1, [10, 0]]); page.card().shows("reviewRetryChanged");
  });
});

/** One operator: the lock is Off with ten days; On, with a reason, not saved yet. */
async function on(page: Awaited<ReturnType<typeof eyes>>) { await page.card().setGlobal(true); await page.card().reason("Turn on after ten days"); }
/** Nothing left, the settings after the rollback are what the card shows, and it is up to the operator. */
function rolledBack(page: Awaited<ReturnType<typeof eyes>>, core: FakeCore, name: string) {
  assert.deepEqual([core.sent.length, stored(core, PLUS_LOCK_GLOBAL)], [0, [false, 0]], `${name}: no command left the browser`);
  page.card().shows("reviewChanged"); page.card().shows("savedNothing"); page.card().shows("daysAbsent"); page.card().shows("summaryOff"); page.card().hides("saved"); page.card().hides("rebased");
  assert.deepEqual([page.card().global().props.checked, page.card().days(DEFAULT), page.card().button(SAVE).props.disabled], [true, undefined, false], name);
}

test("the first command of a save does not outrun a refresh that has the settings already and waits for the rest of the page", async () => {
  // W12. Core is rolled back; the refresh has been told so, and waits for the operator or for the reasons.
  for (const rest of ["admin_me", "dates_reason_list"]) for (const release of ["after the save", "never"] as const) {
    const core = fakeCore({ build: 252, days: 10 });
    await onPage(core, async (page) => {
      await on(page); core.rollBack();
      page.holding.add(rest); await page.refresh(); page.holding.clear();
      assert.equal(page.card().days(DEFAULT).props.value, "10", "the card still shows the ten days");
      await page.card().press(SAVE);
      rolledBack(page, core, `${rest} ${release}`);
      if (release === "after the save") await page.held[0].release();
      rolledBack(page, core, `${rest} ${release}`); assert.equal(page.failed(), false);
      // A new, explicit Save is on the settings the card shows now: it says that this Core locks at once.
      await page.card().press(SAVE);
      assert.deepEqual(written(core.sent), [[PLUS_LOCK_GLOBAL, true, 0]]); page.card().shows("saved");
    });
  }
  // Two clicks that the same drawing answered are one save.
  const twice = fakeCore({ build: 252, days: 10 });
  await onPage(twice, async (page) => {
    await on(page); const before = page.reads(), { onClick } = page.card().button(SAVE).props;
    await act(async () => { onClick(); onClick(); });
    assert.deepEqual([written(twice.sent), page.reads() - before], [[[PLUS_LOCK_GLOBAL, true, 0]], 2]); page.card().shows("saved");
  });
  // Every answer of the refresh is still held when Save is pressed, and so is the rest of the save's own read.
  const slow = fakeCore({ build: 252, days: 10 });
  await onPage(slow, async (page) => {
    await on(page); slow.rollBack(); page.holding.add("admin_me"); await page.refresh(); await page.card().press(SAVE);
    rolledBack(page, slow, "both held"); assert.equal(page.held.length, 2);
    for (const held of page.held) { await held.release(); rolledBack(page, slow, "both held"); }
  });
});

test("the first command of a save does not go by what is drawn, when the page has read something else a moment ago", async () => {
  // W12, second form: the read is complete and Save is pressed within one batch, before anything of it is drawn.
  for (const read of ["asked for by the card", "a refresh"] as const) {
    const core = fakeCore({ build: 252, days: 10 });
    await onPage(core, async (page) => {
      await on(page); core.rollBack();
      if (read === "a refresh") { page.holding.add("admin_me"); await page.refresh(); page.holding.clear(); }
      await act(async () => {
        if (read === "a refresh") { page.held[0].hand(); for (let turn = 0; turn < 50; turn++) await settled(); }
        else assert.equal((await page.root.findByType(DatesPlusLockCard).props.onReload()).authority.days.status, "absent");
        assert.equal(page.card().days(DEFAULT).props.value, "10", "not drawn yet");
        await page.card().button(SAVE).props.onClick();
      });
      rolledBack(page, core, read);
    });
  }
});

test("a command waits for a read of its own: not for one that started before, and not for the rest of the page", async () => {
  // The refresh was told ten days, and its answer is on its way while Core is rolled back. It answers after the save's own read, or before.
  for (const first of ["the refresh", "the save's read"] as const) {
    const core = fakeCore({ build: 252, days: 10 });
    await onPage(core, async (page) => {
      await on(page); page.holding.add("dates_configuration"); await page.refresh(); core.rollBack(); await page.card().press(SAVE);
      assert.deepEqual([page.held.length, core.sent.length], [2, 0]);
      for (const at of first === "the refresh" ? [0, 1] : [1, 0]) { await page.held[at].release(); assert.equal(core.sent.length, 0, first); }
      rolledBack(page, core, first);
    });
  }
  // The page asks once more while the save's read is on its way with the old settings: that later one is told of the rollback, so it counts.
  const later = fakeCore({ build: 252, days: 10 });
  await onPage(later, async (page) => {
    await on(page); page.holding.add("dates_configuration"); await page.card().press(SAVE); page.holding.clear();
    later.rollBack(); page.holding.add("admin_me"); await page.refresh(); page.holding.clear();
    await page.held[0].release(); rolledBack(page, later, "a later refresh");
  });
  // Who the operator is and the reasons do not decide it: the settings must not get older while the page waits for them.
  const prompt = fakeCore({ build: 252, days: 10 });
  await onPage(prompt, async (page) => {
    await on(page); page.holding.add("admin_me").add("dates_reason_list"); await page.card().press(SAVE);
    assert.deepEqual(written(prompt.sent), [[PLUS_LOCK_GLOBAL, true, 0]]); page.card().shows("saved");
  });
  // No answer: nothing is sent, the edit stays, and the next good read of the page makes it possible again.
  const silent = fakeCore({ build: 252, days: 10 });
  await onPage(silent, async (page) => {
    await on(page); page.control.failing = true; await page.card().press(SAVE);
    assert.deepEqual([silent.sent.length, page.failed(), page.card().global().props.checked, page.card().button(SAVE).props.disabled], [0, true, true, true]); page.card().shows("reviewUnread"); page.card().shows("savedNothing"); page.card().shows("lastConfirmed");
    page.control.failing = false; await page.retry(); page.card().hides("reviewUnread"); await page.card().press(SAVE);
    assert.deepEqual(written(silent.sent), [[PLUS_LOCK_GLOBAL, true, 0]]); page.card().shows("saved");
  });
});

test("one day row without the other is not a Core without active days: nothing that can make the lock stricter is sent", async () => {
  for (const missing of [PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]) {
    // Before the first command, before a later one, and before the repeat of one in doubt; and where the card knew of a Core without active days.
    for (const when of ["first", "later", "repeat", "none before"] as const) {
      const core = fakeCore({ build: 252, days: when === "later" ? 0 : 10 }, () => when === "repeat" ? "dropped" : "answered"); if (when === "none before") core.rollBack();
      await onPage(core, async (page) => {
        if (when === "later") await tenDaysThenOn(page); else await on(page);
        if (when === "repeat") await page.card().press(SAVE);
        core.rollForward(); core.rollBack(missing);
        if (when === "later") await page.held[0].release(); else await page.card().press(when === "repeat" ? RETRY : SAVE);
        const sent = when === "first" || when === "none before" ? 0 : 1, name = `${when}, ${missing}`;
        assert.deepEqual([core.sent.length, stored(core, PLUS_LOCK_GLOBAL), page.card().global().props.checked], [sent, [false, 0], true], name);
        page.card().shows(when === "repeat" ? "reviewRetryChanged" : "reviewChanged"); page.card().shows("daysUnreadable"); page.card().hides("daysAbsent");
        // Not by a second Save either, as long as it is like that; a readable pair, or none, makes it the operator's decision again.
        page.card().shows("block.daysUnreadable"); assert.equal(page.card().button(SAVE).props.disabled, true); await page.card().press(SAVE); assert.equal(core.sent.length, sent, name);
        core.rollForward(); await page.refresh(); page.card().hides("block.daysUnreadable"); assert.equal(page.card().button(SAVE).props.disabled, false);
      });
    }
  }
  // Broken from the start: what opens events is saved, without a read; what could lock is not.
  const core = fakeCore({ global: true, fallback: true, build: 252 }); core.rollBack(PLUS_LOCK_TRIGGER_DAYS);
  await onPage(core, async (page) => {
    await page.card().setLock(DEFAULT, "free"); await page.card().setLock("Canada", "free"); await page.card().reason("Open");
    page.card().hides("block.daysUnreadable"); assert.equal(page.card().button(SAVE).props.disabled, false);
    await page.card().press(SAVE);
    assert.deepEqual(written(core.sent), [[PLUS_LOCK_LIVE_EVENTS_OVERRIDES, '{"CAN":false,"GBR":true,"USA":true}', 0], [PLUS_LOCK_LIVE_EVENTS, false, 0]]); page.card().shows("saved");
    await page.card().setLock("Canada", "needed"); await page.card().reason("Close"); page.card().shows("block.daysUnreadable"); await page.card().press(SAVE); assert.equal(core.sent.length, 2);
  });
});

test("a build rule that cannot be read is equal to nothing, not even to one that could not be read before: nothing that can make the lock stricter is sent", async () => {
  // W13, as the reviewer has it: Off, free by default, no country, no active days. A Core that serves the row of the build rule twice, or not at all, still goes by it.
  const values = { build: 252, days: 0, overrides: [] };
  for (const build of ["missing", "twice"] as const) {
    // In the page's read and in every later one.
    const core = fakeCore(values); core.serves.build = build;
    await onPage(core, async (page) => {
      page.card().shows("buildUnknown"); await on(page);
      for (const again of [false, true]) {
        // A refresh that says the same is nothing new; and no click gets past the button.
        if (again) await page.refresh();
        const before = page.requests.length;
        page.card().shows("buildUnknown"); page.card().shows("block.buildUnreadable"); page.card().hides("rebased"); assert.equal(page.card().button(SAVE).props.disabled, true);
        await page.card().press(SAVE);
        assert.deepEqual([page.requests.slice(before), core.sent, stored(core, PLUS_LOCK_GLOBAL)], [[], [], [false, 0]], `${build}: nothing left the browser`);
      }
      // The rule can be read again: the operator sees it, and decides.
      core.serves.build = "once"; await page.refresh(); page.card().hides("buildUnknown"); page.card().shows("buildValue", { build: 252 });
      const before = page.requests.length; await page.card().press(SAVE);
      assert.deepEqual([sequence(page, before), written(core.sent)], [["read", PLUS_LOCK_GLOBAL, "read"], [[PLUS_LOCK_GLOBAL, true, 0]]]); page.card().shows("saved");
    });

    // Only the command's own read cannot read it: before the first command, before a later one, and before the repeat of one in doubt.
    for (const rule of [252, 0]) for (const when of ["first", "later", "repeat"] as const) {
      const core = fakeCore({ build: rule, days: when === "later" ? 0 : 10 }, () => when === "repeat" ? "dropped" : "answered"), name = `${build}, rule ${rule}, ${when}`;
      await onPage(core, async (page) => {
        if (when === "later") await tenDaysThenOn(page); else await on(page);
        if (when === "repeat") await page.card().press(SAVE);
        core.serves.build = build; const before = page.requests.length, sent = core.sent.length;
        if (when === "later") await page.held[0].release(); else await page.card().press(when === "repeat" ? RETRY : SAVE);
        assert.deepEqual([sequence(page, before), core.sent.length, stored(core, PLUS_LOCK_GLOBAL), page.card().global().props.checked], [["read"], sent, [false, 0], true], name);
        page.card().shows(when === "repeat" ? "reviewRetryChanged" : "reviewChanged"); page.card().shows("buildUnknown"); page.card().shows("block.buildUnreadable");
        if (when === "later") page.card().shows("savedSoFar", { settings: TEN_DAYS });
        await page.card().press(SAVE); assert.equal(core.sent.length, sent, name);
      });
    }

    // The reverse: the page could not read it. That Core could say it by now does not help a card that does not show it.
    const reverse = fakeCore(values); reverse.serves.build = build;
    await onPage(reverse, async (page) => {
      await on(page); reverse.serves.build = "once"; const before = page.requests.length; await page.card().press(SAVE);
      assert.deepEqual([page.requests.slice(before), reverse.sent], [[], []], build); page.card().shows("block.buildUnreadable");
    });
  }
  // 0 is a value: no build rule, in both reads.
  const none = fakeCore({ ...values, build: 0 });
  await onPage(none, async (page) => {
    page.card().hides("buildUnknown"); page.card().shows("buildNone"); await on(page);
    const before = page.requests.length; await page.card().press(SAVE);
    assert.deepEqual([sequence(page, before), written(none.sent)], [["read", PLUS_LOCK_GLOBAL, "read"], [[PLUS_LOCK_GLOBAL, true, 0]]]); page.card().shows("saved");
  });
});

test("while the build rule cannot be read, what can only open events is saved, and nothing beside it that can do more", async () => {
  const values = { global: true, build: 252, days: 5, overrides: { USA: true }, countryDays: { USA: 3 } };
  type Page = Awaited<ReturnType<typeof eyes>>;
  for (const build of ["missing", "twice"] as const) for (const [edit, commands] of [
    [(page: Page) => page.card().setGlobal(false), [[PLUS_LOCK_GLOBAL, false, 0]]],
    [(page: Page) => page.card().setDays(DEFAULT, "10"), [[PLUS_LOCK_TRIGGER_DAYS, 10, 0]]],
    [async (page: Page) => { await page.card().setDays(DEFAULT, "10"); await page.card().setDays("United States", "20"); }, [[PLUS_LOCK_TRIGGER_DAYS, 10, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":20}', 0]]],
  ] as const) for (const fate of ["answered", "lost"] as const) {
    const core = fakeCore(values, (_, at) => at === 0 ? fate : "answered"); core.serves.build = build;
    await onPage(core, async (page) => {
      await edit(page); await page.card().reason("Open"); page.card().shows("buildUnknown"); page.card().hides("block.buildUnreadable");
      const before = page.requests.length, keys = commands.map(([key]) => key); await page.card().press(SAVE);
      // An answer that did not arrive: the same request again, and what is stored is read before the rest, which is planned anew then.
      if (fate === "lost") await page.card().press(RETRY);
      assert.deepEqual(written(core.sent), fate === "lost" ? [commands[0], ...commands] : commands, `${build} ${fate}`);
      assert.deepEqual(sequence(page, before), fate === "lost" ? [keys[0], keys[0], "read", ...keys.slice(1), ...(keys.length > 1 ? ["read"] : [])] : [...keys, "read"]);
      page.card().shows("saved"); page.card().shows("buildUnknown");
      // More events are open; fewer in the same save, although Off goes first, is no such save.
      await page.card().setGlobal(false); await page.card().setDays(DEFAULT, "0"); await page.card().reason("Off, and none"); page.card().shows("block.buildUnreadable");
      const sent = core.sent.length; await page.card().press(SAVE); assert.equal(core.sent.length, sent);
    });
  }
});

test("what a command can do is judged alone: a country that gives up its own answer waits for a read, although the general one was looser", async () => {
  // Hungary gives up its 5 days for the general 10, or its own Free while everywhere is free. Meanwhile another operator has made the general answer the strictest.
  for (const [name, values, theirs] of [["days", { global: true, build: 252, days: 10, overrides: { HUN: true }, countryDays: { HUN: 5 } }, [PLUS_LOCK_TRIGGER_DAYS, 0]],
    ["lock", { global: true, build: 0, days: 0, overrides: { HUN: false } }, [PLUS_LOCK_LIVE_EVENTS, true]]] as const) for (const fate of ["answered", "dropped"] as const) {
    const core = fakeCore(values, (_, at) => at === 0 ? fate : "answered");
    await onPage(core, async (page) => {
      if (name === "days") await page.card().setDays("Hungary", ""); else await act(async () => { page.card().group("Hungary").findAllByType("button")[0].props.onClick(); });
      await page.card().reason("Hungary follows the default");
      if (fate === "dropped") await page.card().press(SAVE);
      core.write(theirs[0], theirs[1]);
      await page.card().press(fate === "dropped" ? RETRY : SAVE);
      assert.equal(core.sent.length, fate === "dropped" ? 1 : 0, `${name} ${fate}`); page.card().shows(fate === "dropped" ? "reviewRetryChanged" : "reviewChanged");
      assert.deepEqual(stored(core, name === "days" ? PLUS_LOCK_TRIGGER_DAYS_OVERRIDES : PLUS_LOCK_LIVE_EVENTS_OVERRIDES), [name === "days" ? { HUN: 5 } : { HUN: false }, 0]);
    });
  }
});

test("a save that can only open events sends its commands without a read, also while the page cannot be read", async () => {
  const values = { global: true, build: 252, days: 5, overrides: { HUN: true, USA: true }, countryDays: { USA: 3 } };
  const OPENING: Array<[string, unknown, number]> = [[PLUS_LOCK_TRIGGER_DAYS, 10, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":20}', 0], [PLUS_LOCK_LIVE_EVENTS_OVERRIDES, '{"HUN":false,"USA":true}', 0]];
  // Nothing in between; reads fail from before Save; and one that fails, or finds the switches unreadable, while the save is running.
  for (const reads of ["work", "fail", "fail in the middle", "unreadable in the middle"] as const) {
    const core = fakeCore(values);
    await onPage(core, async (page) => {
      await page.card().setDays(DEFAULT, "10"); await page.card().setDays("United States", "20"); await page.card().setLock("Hungary", "free"); await page.card().reason("More days");
      const before = page.reads(); page.control.failing = reads === "fail";
      if (reads.endsWith("middle")) {
        page.holding.add("dates_configuration_save"); await page.card().press(SAVE); page.holding.clear();
        const broken = core.rows[0].type; if (reads === "fail in the middle") page.control.failing = true; else core.rows[0].type = "text";
        await page.refresh(); core.rows[0].type = broken; await page.held[0].release();
      } else await page.card().press(SAVE);
      assert.deepEqual(written(core.sent), OPENING, reads);
      assert.equal(page.reads() - before, reads.endsWith("middle") ? 2 : 1, `${reads}: the read after the save, and the refresh`);
      const order = page.requests.filter(({ path }) => path.startsWith("dates_configuration")).map(({ path }) => path).slice(before);
      assert.equal(order.at(-1), "dates_configuration", "the read comes last"); assert.equal(order.slice(0, -1).filter((path) => path === "dates_configuration").length, reads.endsWith("middle") ? 1 : 0);
      // Everything is stored, so where the page fails to read it again there is nothing the card would have to stay for.
      assert.equal(page.failed(), reads.startsWith("fail")); if (!page.failed()) page.card().shows("saved");
    });
  }
  // Off, while a refresh that will fail is on its way; and the same request again, after an answer that did not arrive.
  const off = fakeCore({ ...values, days: 10 }, (_, at) => at === 0 ? "lost" : "answered");
  await onPage(off, async (page) => {
    await page.card().setGlobal(false); await page.card().reason("Off"); page.control.failing = true; page.holding.add("dates_configuration"); await page.refresh();
    await page.card().press(SAVE); assert.deepEqual([page.reads(), stored(off, PLUS_LOCK_GLOBAL)], [2, [false, 1]]);
    await page.card().press(RETRY); assert.deepEqual([off.sent.length, off.sent[1]], [2, off.sent[0]]); assert.equal(page.requests.filter(({ path }) => path.startsWith("dates_configuration")).at(-2)!.path, "dates_configuration_save", "sent before anything was read");
  });
});

/** What a member meets on this Core, written apart from the planner: active days before the lock, Infinity without a lock. A Core without a readable pair of day rows locks at once. */
function daysOf(rows: readonly Row[], country: string, newBuild: boolean): number {
  const value = (key: string) => rows.find((item) => item.key === key)?.value, [general, own] = [value(PLUS_LOCK_TRIGGER_DAYS), value(PLUS_LOCK_TRIGGER_DAYS_OVERRIDES)];
  const needed = (newBuild && value(PLUS_GATES_FROM_BUILD) > 0) || (value(PLUS_LOCK_LIVE_EVENTS_OVERRIDES)[country] ?? value(PLUS_LOCK_LIVE_EVENTS));
  return !value(PLUS_LOCK_GLOBAL) || !needed ? Infinity : general === undefined || own === undefined ? 0 : own[country] ?? general;
}
/** Whether a command that takes its row from `was` to `value` is one that can make the lock stricter, whatever the other rows hold: the rule as it is written, key by key. */
function canLock(key: string, was: any, value: any): boolean {
  if (key === PLUS_LOCK_GLOBAL || key === PLUS_LOCK_LIVE_EVENTS) return value === true;
  if (key === PLUS_LOCK_TRIGGER_DAYS) return value < was;
  return Object.keys({ ...was, ...value }).some((country) => key === PLUS_LOCK_LIVE_EVENTS_OVERRIDES
    ? value[country] === true ? was[country] !== true : value[country] === undefined && was[country] === false
    : value[country] === undefined ? was[country] > 0 : was[country] === undefined || value[country] < was[country]);
}
/** The same settings: every row and its revision, and the build rule itself, which this console never writes. */
const sameRows = (left: readonly Row[], right: readonly Row[]) => { const said = (rows: readonly Row[]) => JSON.stringify(rows.map(({ key, value, revision }) => [key, typeof value === "object" ? Object.entries(value).sort() : value, key === PLUS_GATES_FROM_BUILD ? null : revision]).sort()); return said(left) === said(right); };

test("whatever comes between Save and the end of a save: what can make the lock stricter is sent only on settings that were just read and are the expected ones", async () => {
  // Random interleavings of the operator's edits, Save, Retry and Refresh, of answers that are held back one by one, of commands that are
  // refused, lost or never arrive, of a Core that is rolled back (with none or one of the day rows left) and forward again, that
  // serves the row of the build rule twice or not at all while it goes by it, and of another operator's saves. The accepted instant (D11) has no length here: Core answers a save's own read and takes its command in one moment.
  // mulberry32: the same interleavings on every run. DATES_LOCK_ROUNDS / DATES_LOCK_SEED run more of them, or others.
  let seed = Number(process.env.DATES_LOCK_SEED ?? 20261225);
  const random = (below: number) => { seed = (seed + 0x6d2b79f5) | 0; let bits = Math.imul(seed ^ (seed >>> 15), 1 | seed); bits = (bits + Math.imul(bits ^ (bits >>> 7), 61 | bits)) ^ bits; return ((bits ^ (bits >>> 14)) >>> 0) % below; };
  const pick = <T,>(items: readonly T[]): T => items[random(items.length)], chance = (of: number) => random(of) === 0;
  const SAVING = EN.common.saving as string, COUNTRIES = { Hungary: "HUN", "United States": "USA" }, NUMBERS = [0, 3, 10, 20];
  const MEMBERS = ["", "HUN", "USA"].flatMap((country) => [false, true].map((newBuild) => [country, newBuild] as const));
  const seen = { tightened: 0, opened: 0, repeated: 0, withheld: 0, unread: 0, saved: 0, outrun: 0, blocked: 0 };
  for (let round = 0; round < Number(process.env.DATES_LOCK_ROUNDS ?? 80); round++) {
    const countries = <T,>(value: () => T) => Object.fromEntries(Object.values(COUNTRIES).filter(() => !chance(3)).map((code) => [code, value()]));
    const core = fakeCore({ global: chance(2), fallback: chance(2), build: pick([0, 252]), days: pick(NUMBERS), overrides: countries(() => chance(2)), countryDays: countries(() => pick(NUMBERS)) },
      () => pick(["answered", "answered", "answered", "answered", "answered", "lost", "dropped", "refused"] as const));
    // What is wrong with a command is kept and raised by the test: thrown at the browser, it would only be an answer that did not arrive.
    const trail: string[] = [], wrong: string[] = [], check = (holds: boolean, what: string) => { if (!holds) wrong.push(`${what}; ${where()}`); }, say = (what: string) => trail.push(what), where = () => `round ${round}: ${trail.join(", ")}`;
    await onPage(core, async (page) => {
      page.control.late = () => true;
      // This test's own account. `believed`: what the card was told is stored; reads up to `order` are no news for it. `wanted`: what the operator asked
      // for, `start`: what was stored then. `mark`: the reads up to this one started before the next command was due.
      let believed = [page.served.get(1)!], order = 1, start: Row[] = [], wanted: Row[] = [], mark = 0, running = false, repeat = false;
      /** The value of a row at a revision, which no roll back changes. */
      const values = new Map<string, unknown>(), note = () => { for (const { key, value, revision } of core.rows) values.set(`${key} ${revision}`, copy(value)); }; note();
      const command = core.command, judge = async (sent: PlusLockCommand) => {
        const value = typeof sent.value === "string" ? JSON.parse(sent.value) : sent.value, before = copy(core.rows);
        const after = (rows: Row[]) => rows.map((item) => item.key === sent.key ? { ...item, value, revision: sent.expected_revision + 1 } : item);
        say(`sent ${sent.key}=${JSON.stringify(sent.value)}${repeat ? " again" : ""}`); if (repeat) seen.repeated++;
        const was = `${sent.key} ${sent.expected_revision}`; check(values.has(was), "a revision that was stored once");
        if (canLock(sent.key, values.get(was) ?? {}, value)) {
          const own = page.reads(), told = page.served.get(own);
          check(own > mark && told != null, "a read of its own, started when it was due");
          check(told != null && sameRows(told, before), "a read of what is stored now");
          check(told != null && believed.some((rows) => sameRows(told, rows) || (repeat && sameRows(told, after(rows)))), "the settings it was planned on");
          if (told != null && !repeat) believed = [told];
        }
        const response = await command(sent); note();
        if (!sameRows(before, core.rows)) for (const [country, newBuild] of MEMBERS) {
          const days = daysOf(core.rows, country, newBuild), was = daysOf(before, country, newBuild);
          check(days >= Math.min(was, daysOf(start, country, newBuild), daysOf(wanted, country, newBuild)), `${country || "elsewhere"} has ${days} days`);
          if (days < was) seen.tightened++; else if (days > was) seen.opened++;
        }
        if (response.ok) believed = believed.map(after);
        say(`answer ${response.status}`); repeat = false; mark = order = page.reads();
        return response;
      };
      core.command = (sent) => judge(sent).catch((error) => { wrong.push(String(error.stack)); throw error; });
      const card = () => page.root.findAllByType(DatesPlusLockCard)[0], has = (label: string) => card() !== undefined && card().findAllByType("button").some((item) => text(item) === label);
      const busy = () => has(SAVING), inDoubt = () => has(RETRY);
      /** What the card has taken in by now. */
      const account = () => {
        if (card() === undefined) { running = false; return; }
        if (busy()) return;
        const shows = text(card()), { read } = card().props, ended = running, says = (...keys: string[]) => keys.some((key) => shows.includes(sayLock(key)));
        const unread = ended && says("reviewUnread", "reviewRetryUnread"); running = false;
        if (ended && says("reviewChanged", "reviewRetryChanged")) { order = page.reads(); believed = [page.served.get(order)!]; seen.withheld++; }
        if (unread) seen.unread++; if (ended && says("saved")) seen.saved++;
        if (inDoubt() || read.status !== "ready" || read.order <= order) return;
        // A read that is shown while a save is running is no news for the card; after a save that could not read, this account cannot tell when it was.
        order = read.order; believed = [...(unread ? believed : []), page.served.get(order)!];
      };
      /** What the fields of the card ask for, as rows. */
      const fields = (): Row[] => {
        const hands = page.card(), general = hands.days(DEFAULT)?.props.value;
        const rows = card().findAll((item) => item.type === "div" && item.props.role === "group" && item.props["aria-label"]).map((row) => { const selects = row.findAllByType("select"), [days] = row.findAllByType("input"); return { country: selects[0].props.value, lock: selects[1].props.value, days: days?.props.value ?? "" }; });
        // The card was not told the build rule: Core's own.
        const build = [believed.at(-1)!, core.rows].flatMap((told) => told.filter((item) => item.key === PLUS_GATES_FROM_BUILD))[0];
        return [build, { key: PLUS_LOCK_GLOBAL, value: hands.global().props.checked }, { key: PLUS_LOCK_LIVE_EVENTS, value: hands.lock(DEFAULT).props.value === "needed" },
          { key: PLUS_LOCK_LIVE_EVENTS_OVERRIDES, value: Object.fromEntries(rows.filter((row) => row.lock !== "default").map((row) => [row.country, row.lock === "needed"])) },
          ...(general === undefined ? [] : [{ key: PLUS_LOCK_TRIGGER_DAYS, value: Number(general) }, { key: PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, value: Object.fromEntries(rows.filter((row) => row.days !== "").map((row) => [row.country, Number(row.days)])) }])];
      };
      const saveButton = () => { const button = card() && page.card().button(inDoubt() ? RETRY : SAVE); return button && !busy() && !button.props.disabled ? button : undefined; };
      const press = () => {
        repeat = inDoubt(); say(repeat ? "Retry" : "Save"); if (!repeat) { start = copy(core.rows); wanted = fields(); }
        if (!sameRows(believed.at(-1)!, core.rows) && page.reads() > order) seen.outrun++;
        // A save starts with a request, a read or a command. Where something newer is about to be drawn, there is none.
        const asked = page.requests.length; mark = page.reads(); saveButton()!.props.onClick(); running = page.requests.length > asked;
        if (!running) { repeat = false; say("nothing"); }
      };
      const release = (at: number) => { const [held] = page.held.splice(at, 1); say(`${held.path} arrives`); if (held.path === "dates_configuration_save") mark = order = page.reads(); held.hand(); };
      const editable = () => card() !== undefined && page.card().root.findAllByType("fieldset").length > 0 && !page.card().root.findAllByType("fieldset")[0].props.disabled;
      const steps: Array<[number, () => Promise<void>]> = [
        [6, async () => {
          if (!editable()) return;
          const hands = page.card(), days = hands.days(DEFAULT) !== undefined, name = pick(Object.keys(COUNTRIES)), choice = random(6);
          if (choice < 2) await hands.setGlobal(chance(2)); else if (choice === 2) await hands.setLock(DEFAULT, pick(["needed", "free"])); else if (choice === 3 && days) await hands.setDays(DEFAULT, String(pick(NUMBERS)));
          else if (hands.group(name) === undefined) {
            if (hands.button(sayLock("addCountry")).props.disabled) return;
            await hands.press(sayLock("addCountry")); await hands.setCountry(sayLock("newCountry"), COUNTRIES[name as keyof typeof COUNTRIES]); await hands.setLock(name, pick(["needed", "free"]));
          } else if (chance(4)) await act(async () => { hands.group(name).findAllByType("button")[0].props.onClick(); });
          else if (days && chance(2)) await hands.setDays(name, pick(["", ...NUMBERS.map(String)])); else await hands.setLock(name, pick(["default", "needed", "free"]));
          say("edit");
        }],
        [6, async () => { if (editable()) await page.card().reason("A reason"); if (saveButton()) await act(async () => { press(); }); else if (card() && text(card()).includes(sayLock("block.buildUnreadable"))) seen.blocked++; }],
        [5, async () => {
          // Each part of it may be held, and what is held of the settings may have been taken before or be asked of Core only later.
          const kept = [...page.holding], parts = ["dates_configuration", "dates_reason_list", "admin_me"].filter(() => chance(3)), late = chance(2); for (const part of parts) page.holding.add(part);
          say(`Refresh, held: ${parts.join(" and ") || "nothing"}`); page.control.late = () => late; await (page.failed() ? page.retry() : page.refresh()); page.control.late = () => true;
          page.holding.clear(); for (const part of kept) page.holding.add(part);
        }],
        [3, async () => { const path = pick(["dates_configuration", "dates_configuration_save", "dates_configuration_save", "admin_me", "dates_reason_list"]); if (page.holding.delete(path)) return; page.holding.add(path); say(`${path} is held`); }],
        [6, async () => { if (page.held.length > 0) await act(async () => { release(random(page.held.length)); }); }],
        // An answer arrives and Save is pressed before anything of it is drawn.
        [2, async () => { if (!editable() || page.held.length === 0) return; await page.card().reason("A reason"); if (saveButton()) await act(async () => { release(random(page.held.length)); for (let turn = 0; turn < 20; turn++) await settled(); press(); }); }],
        [2, async () => { if (core.rows.length === 6) { const keys = pick([[], [], [PLUS_LOCK_TRIGGER_DAYS], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]]); core.rollBack(...keys); say(`rolled back, ${keys.length ? `without ${keys}` : "no days"}`); } else { core.rollForward(); say("rolled forward"); } }],
        [2, async () => { const { key } = pick(core.rows), value = key === PLUS_LOCK_TRIGGER_DAYS ? pick(NUMBERS) : key === PLUS_GATES_FROM_BUILD ? pick([0, 252]) : key === PLUS_LOCK_TRIGGER_DAYS_OVERRIDES ? countries(() => pick(NUMBERS)) : key === PLUS_LOCK_LIVE_EVENTS_OVERRIDES ? countries(() => chance(2)) : chance(2); core.write(key, value); note(); say(`theirs: ${key}=${JSON.stringify(value)}`); }],
        [2, async () => { core.serves.build = core.serves.build === "once" ? pick(["missing", "twice"]) : "once"; say(`the build rule is served: ${core.serves.build}`); }],
        [4, async () => { page.control.failing = !page.control.failing && chance(2); say(`reads ${page.control.failing ? "fail" : "work"}`); }],
      ];
      /** One step, until nothing happens any more by itself: no answer is read and nothing is asked for. */
      const take = async (step: () => Promise<void>) => {
        await step();
        for (let still = 0, asked = -1; still < 3;) { await act(async () => { await settled(); }); still = page.requests.length + page.held.length === asked ? still + 1 : 0; asked = page.requests.length + page.held.length; }
        assert.deepEqual(wrong, []); account();
      };
      assert.notEqual(card(), undefined, "the page is here");
      const all = steps.flatMap(([weight, step]) => Array.from({ length: weight }, () => step));
      for (let at = 0; at < 40; at++) await take(pick(all));
      // Everything arrives in the end: the card is not waiting for anything, and after one more read it shows what is stored.
      page.holding.clear(); page.control.failing = false; core.serves.build = "once";
      while (page.held.length > 0) await take(() => act(async () => { release(0); }));
      assert.equal(busy(), false, where());
      await take(() => page.failed() ? page.retry() : page.refresh());
      if (!inDoubt()) assert.ok(sameRows(believed.at(-1)!, core.rows), where());
    });
  }
  // The interleavings do reach what they are about.
  assert.ok(Object.values(seen).every((count) => count >= 10), JSON.stringify(seen));
  if (process.env.DATES_LOCK_ROUNDS) console.log(`${process.env.DATES_LOCK_ROUNDS} rounds: ${JSON.stringify(seen)}`);
});
