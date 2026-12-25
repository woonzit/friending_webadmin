import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React, { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { NextIntlClientProvider } from "next-intl";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import DatesConfigurationPage from "../app/(dashboard)/dates/configuration/page.tsx";
import { projectDatesAdminBody } from "../lib/datesAdminProjection.ts";
import { PLUS_LOCK_GLOBAL, PLUS_LOCK_TRIGGER_DAYS } from "../lib/datesPlusLock.ts";
import { createOrderedReads } from "../lib/orderedReads.ts";
import type { PlusLockCommand } from "../lib/datesPlusLockEditor.ts";
import { DEFAULT, EN, RETRY, SAVE, copy, fakeCore, hand, inBrowser, say, text, written, type FakeCore } from "./support/plusLockCore.mts";
import { CONFIGURATION } from "./support/plusLockRows.mts";

// D-173, W08: the reads of AreYouIn -> Configuration overlap each other and its saves. Here the real page is mounted, on a
// Core whose answers can be held back one by one.
Object.assign(globalThis, { React });
const fixture = (path: string) => JSON.parse(readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8"));
// GENUINE bodies; the principal is DERIVED (an administrator of the consoles with the one capability the card asks for).
const REASONS = fixture("dates_external_admin_wire/admin-reason-list-external.json"), VOCABULARY = fixture("auth_policy_wire/webadmin-vocabulary-clean.json");
const OPERATOR = "operator@example.com";
const ME = { success: true, status_code: 200, message: 200, status: 200, can_send: 0, email: OPERATOR, role: "admin",
  dates: { email: OPERATOR, role: "administrator", rank: 40, linked_uid: null, sensitive_location: false, break_glass: false, capabilities: ["dates_configuration_manage"] } };

const settled = () => new Promise((resolve) => setImmediate(resolve));

test("ordered reads: an overtaken read is not shown, and its caller gets the newest answer", async () => {
  const shown: string[] = [];
  /** A read whose answer is given by hand. */
  const held = () => { let answer = (_: string) => {}; const asked: number[] = []; const ask = () => { asked.push(1); return new Promise<() => string>((resolve) => { answer = (value) => resolve(() => { shown.push(value); return value; }); }); }; return { ask, asked, answer: (value: string) => answer(value) }; };
  // The later one answers first.
  let reads = createOrderedReads<string>(), first = held(), second = held();
  let one = reads.read(first.ask), two = reads.read(second.ask);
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
  // A save that was read after: the older read joins that one.
  shown.length = 0; reads = createOrderedReads(); first = held(); second = held();
  one = reads.read(first.ask); reads.written(); two = reads.read(second.ask);
  first.answer("before the save"); await settled(); assert.deepEqual([shown, first.asked.length], [[], 1]);
  second.answer("after the save"); assert.deepEqual([await one, shown], ["after the save", ["after the save"]]);
});

type Held = { path: string; release: () => Promise<void> };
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
    if (holding.has(path)) await new Promise<void>((resolve) => held.push({ path, release: () => act(async () => { resolve(); }) }));
    return response;
  };
  await inBrowser(answer, asked, async () => {
    let tree: ReactTestRenderer | undefined;
    try {
      await act(async () => { tree = create(createElement(PathnameContext.Provider, { value: "/dates/configuration" },
        createElement(NextIntlClientProvider, { locale: "en", messages: EN, timeZone: "UTC" }, createElement(DatesConfigurationPage)))); });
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
