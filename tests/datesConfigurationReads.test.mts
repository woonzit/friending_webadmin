import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React, { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { NextIntlClientProvider } from "next-intl";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import DatesConfigurationPage from "../app/(dashboard)/dates/configuration/page.tsx";
import { projectDatesAdminBody } from "../lib/datesAdminProjection.ts";
import { PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES } from "../lib/datesPlusLock.ts";
import { createOrderedReads } from "../lib/orderedReads.ts";
import type { PlusLockCommand } from "../lib/datesPlusLockEditor.ts";
import { DEFAULT, EN, RETRY, SAVE, copy, fakeCore, hand, inBrowser, say, text, written, type FakeCore } from "./support/plusLockCore.mts";
import { CONFIGURATION } from "./support/plusLockRows.mts";

// D-173, W08 and W11: the reads of AreYouIn -> Configuration overlap each other and its saves. Here the real page is mounted, on a
// Core whose answers can be held back one by one.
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
type Held = { path: string; release: () => Promise<void>; /** The same within an `act` of the test's own. */ hand: () => void };
/** The page of `core`. Every answer to a path in `holding` is taken when it is asked for, and handed over on `release`. */
async function onPage(core: FakeCore, run: (page: Awaited<ReturnType<typeof eyes>>) => Promise<void>) {
  const asked: string[] = [], holding = new Set<string>(), held: Held[] = [], requests: Array<{ path: string; body: Record<string, unknown> }> = [], control = { failing: false };
  const answer = async (url: string, body: Record<string, unknown>): Promise<Response> => {
    const path = url.replace("/api/admin/", "");
    requests.push({ path, body: copy(body) });
    const response = path === "dates_configuration" ? control.failing ? Response.json({ success: false, status_code: 500, error: "core-unavailable" }, { status: 500 })
        : Response.json(projectDatesAdminBody("dates_configuration", { ...CONFIGURATION, settings: [...CONFIGURATION.settings, ...copy(core.rows)] }))
      : path === "dates_reason_list" ? Response.json({ ...REASONS, reasons: body.scope === "all" || body.scope === "activity" ? REASONS.reasons : [] })
      : path === "admin_me" ? Response.json(ME) : path === "get_settings" ? Response.json(VOCABULARY)
      : path === "dates_configuration_save" ? await core.command(body as unknown as PlusLockCommand)
      : Response.json({ success: false, status_code: 404, error: "not-found" }, { status: 404 });
    if (holding.has(path)) await new Promise<void>((resolve) => held.push({ path, hand: resolve, release: () => act(async () => { resolve(); }) }));
    return response;
  };
  await inBrowser(answer, asked, async () => {
    let tree: ReactTestRenderer | undefined;
    try {
      await act(async () => { tree = create(createElement(PathnameContext.Provider, { value: "/dates/configuration" },
        createElement(NextIntlClientProvider, { locale: "en", messages: EN, timeZone: "UTC" }, createElement(DatesConfigurationPage))), CONCURRENT); });
      await run(await eyes(tree!.root, { holding, held, requests, control }));
    } finally { await act(async () => { tree?.unmount(); }); }
  });
}
async function eyes(root: ReactTestInstance, on: { holding: Set<string>; held: Held[]; requests: Array<{ path: string; body: Record<string, unknown> }>; control: { failing: boolean } }) {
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
      // The refresh has read Off at revision 0, from before the save.
      if (last === "the read after the save") {
        await page.held[0].release();
        assert.equal(page.card().global().props.checked, true); page.card().shows("saved"); page.card().hides("summaryOff");
        await page.held[1].release();
      } else await page.held[0].release();
      assert.deepEqual([page.card().global().props.checked, await page.help(), page.reads(), page.failed()], [true, ON, 3, false], last);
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
    page.holding.add("admin_me"); await page.card().press(RETRY);
    assert.deepEqual([other.sent.length, page.held.length], [2, 1], "waiting for the check");
    // Somebody sets the number back while the check is on its way; a Refresh that began after that sees it.
    page.holding.clear(); other.write(PLUS_LOCK_TRIGGER_DAYS, 0); await page.refresh();
    await page.held[0].release();
    assert.equal(other.sent.length, 2, "the switch does not follow a number that is no longer stored");
    page.card().shows("reviewChanged"); assert.deepEqual([page.card().days(DEFAULT).props.value, page.card().global().props.checked], ["0", true]);
  });
});

test("a read that a save made out of date is asked again, for the reasons that are selected then", async () => {
  const core = fakeCore({ build: 252 });
  await onPage(core, async (page) => {
    page.holding.add("dates_reason_list"); await page.setScope("message"); page.holding.clear();
    // The save ends in doubt, so no read of its own follows it.
    await page.card().setGlobal(true); await page.card().reason("Launch");
    page.holding.add("dates_configuration_save"); await page.card().press(SAVE); page.holding.clear();
    const [scoped, save] = page.held;
    await save.release(); await scoped.release();
    assert.deepEqual(page.requests.filter(({ path }) => path === "dates_reason_list").map(({ body }) => body.scope), ["all", "message", "message"]);
    assert.deepEqual([page.failed(), page.card().global().props.checked, await page.help()], [false, true, ON]);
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
  // The page could not read at all: nothing more is sent either, also when it can read again by the time of the answer.
  for (const failing of [true, false]) {
    const core = fakeCore({ build: 252, days: 0 });
    await onPage(core, async (page) => {
      await tenDaysThenOn(page);
      page.control.failing = true; await page.refresh(); page.control.failing = failing; await page.held[0].release();
      assert.deepEqual([page.failed(), page.reads(), core.sent.length, page.card().global().props.checked], [failing, 3, 1, true]);
      page.card().shows(failing ? "reviewUnread" : "reviewRest"); page.card().shows("savedSoFar", { settings: TEN_DAYS });
      page.control.failing = false; core.rollBack(); await (failing ? page.retry() : page.refresh());
      page.card().shows("daysAbsent"); page.card().shows(failing ? "reviewChanged" : "rebased"); assert.equal(core.sent.length, 1);
    });
  }
  // The settings are read again, still as expected, but by then the page has asked for one more read: that is the one that counts.
  const twice = fakeCore({ build: 252, days: 0 });
  await onPage(twice, async (page) => {
    await tenDaysThenOn(page); await page.refresh();
    page.holding.add("admin_me"); await page.held[0].release();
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

test("a running save goes on: without a read in between at once, after one that shows the same settings when they were read again", async () => {
  // Drawn late: the browser draws nothing before the save is complete, so the card is handed the read in the middle after its writes.
  for (const read of ["none", "the same", "the same, drawn late"] as const) {
    const refreshed = read !== "none";
    const core = fakeCore({ build: 252, days: 0 });
    await onPage(core, async (page) => {
      await page.refresh(); // before the save, and nothing new: the save is planned on this one
      const before = page.reads();
      await page.card().setDays("United States", "5"); await tenDaysThenOn(page);
      if (refreshed) await page.refresh();
      // The read after the whole save is held: what the card says until then is what the save has written, not an older read.
      const readsAtSend: number[] = [], command = core.command;
      core.command = async (sent) => { readsAtSend.push(page.reads() - before); page.holding.add("admin_me"); return command(sent); };
      if (read === "the same, drawn late") await act(async () => { page.held[0].hand(); for (let turn = 0; page.held.length === 1 && turn < 500; turn++) await settled(); });
      else await page.held[0].release();
      assert.equal(page.held.length, 2, "the read after the save is on its way");
      assert.deepEqual(written(core.sent), [[PLUS_LOCK_TRIGGER_DAYS, 10, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":5}', 0], [PLUS_LOCK_GLOBAL, true, 0]]);
      assert.equal(new Set(core.sent.map((sent) => sent.idempotency_key)).size, 3);
      assert.deepEqual(readsAtSend, refreshed ? [2, 2] : [0, 0], "read again only where the page has read since, and once");
      for (const last of [false, true]) {
        page.card().shows("saved"); page.card().shows("summaryDays", { days: 10 }); page.card().hides("summaryOff");
        assert.deepEqual([page.card().global().props.checked, page.card().days(DEFAULT).props.value], [true, "10"]);
        if (!last) await page.held[1].release();
      }
      assert.deepEqual([page.reads() - before, page.failed(), await page.help()], [refreshed ? 3 : 1, false, ON]);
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
    assert.deepEqual([written(core.sent), readsAtSend], [[[PLUS_LOCK_TRIGGER_DAYS, 10, 0], [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"USA":20}', 0]], [2]], "sent without another read");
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
