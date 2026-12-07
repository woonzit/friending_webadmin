import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React, { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { NextIntlClientProvider } from "next-intl";
import WaitlistConsole from "../components/WaitlistConsole.tsx";
import WaitlistDelivery from "../components/WaitlistDelivery.tsx";
import { DEFAULT_ADMIN_REQUEST_TIMEOUT_MS } from "../lib/requestGuard.ts";
import { readPending, STORAGE_KEY } from "../lib/waitlistClient.ts";

// The repository test runner uses the classic JSX transform for Next client components.
Object.assign(globalThis, {React});

const fixture = (name: string) => JSON.parse(readFileSync(new URL("./fixtures/waitlist_admin_wire/" + name + ".json", import.meta.url), "utf8"));
const catalogue = (locale: string) => JSON.parse(readFileSync(new URL("../messages/" + locale + ".json", import.meta.url), "utf8"));
function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === "string" ? child : text(child)).join("");
}
function button(root: ReactTestInstance, label: string) {
  const match = root.findAllByType("button").find(child => text(child) === label);
  assert.ok(match, "Missing button " + label);
  return match;
}

test("launch confirmation and receipt show unique reachable members, inclusive channels and individual skips", () => {
  const counts = fixture("announce-three-of-six").data.delivery;
  for (const locale of ["en", "hu"]) {
    const messages = catalogue(locale);
    for (const completed of [false, true]) {
      const tree = create(createElement(NextIntlClientProvider, { locale, messages, timeZone: "UTC" },
        createElement(WaitlistDelivery, { counts, completed })));
      try {
        const words = text(tree.root);
        assert.match(words, completed ? /3 members reached|3 tagot elértünk/ : /3 members will be notified now|3 tag kap most értesítést/);
        const lines = tree.root.findAllByType("li").map(text);
        assert.deepEqual(lines, [
          messages.waitlist.launchByPush.replace("{n}", "1"), messages.waitlist.launchByEmail.replace("{n}", "3"),
          ...["none", "moderated", "deleted"].map(k => messages.waitlist.launchSkip[k].replace("{n}", "1")),
        ]);
      } finally { tree.unmount(); }
    }
  }
});

test("an unknown command stays with its area and an absent receipt clears only after the bridge timeout", async () => {
  const messages = catalogue("en");
  const area = fixture("area-ready").data.area.area_key;
  const list = fixture("areas-ready");
  const second = list.data.rows.find((row: {area_key: string}) => row.area_key !== area);
  assert.ok(second);
  const storage = new Map<string,string>();
  const realNow = Date.now;
  let now = 1_800_018_000_000;
  Date.now = () => now;
  const calls: { action: string; fields: Record<string,string> }[] = [];
  const original = Object.fromEntries(["window","document","fetch","self"].map(k => [k, Object.getOwnPropertyDescriptor(globalThis,k)]));
  const setGlobal = (key: string, value: unknown) => Object.defineProperty(globalThis, key, { value, writable:true, configurable:true });
  setGlobal("window", { setTimeout, clearTimeout, sessionStorage: {
    getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string,val: string) => storage.set(key,val), removeItem: (key: string) => storage.delete(key),
  } });
  setGlobal("self", globalThis);
  setGlobal("document", { addEventListener() {}, removeEventListener() {} });
  let releaseOpen!: (value: Response) => void;
  setGlobal("fetch", async (input: string, init: RequestInit) => {
    const action = input.split("/").pop()!;
    const fields = JSON.parse(String(init.body));
    calls.push({ action, fields });
    const answer = (body: object, status = 200) => Response.json(body, { status });
    if (action === "waitlist_open") return new Promise<Response>(resolve => { releaseOpen = resolve; });
    if (action === "waitlist_command_status") return answer(fixture("status-absent"));
    if (action === "waitlist_areas") return answer(list);
    if (action === "waitlist_open_preview") return answer(fixture("open-preview-city"));
    if (action === "waitlist_campaigns") return answer(fixture("campaign-history"));
    if (action === "waitlist_announce_preview") return answer(fixture("announce-three-of-six"));
    if (action === "waitlist_area") {
      const detail = fixture("area-ready");
      if (fields.area_key === second.area_key) detail.data.area = second;
      return answer(detail);
    }
    throw new Error("Unexpected action " + action);
  });
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => { tree = create(createElement(NextIntlClientProvider, { locale:"en", messages, timeZone:"UTC" },
      createElement(WaitlistConsole, {operator:"owner@example.test"}))); });
    const root = tree!.root;
    await act(async () => { await button(root, messages.waitlist.open).props.onClick(); });
    assert.match(text(root.findByProps({role:"alertdialog"})), /Sacramento, California/);
    await act(async () => { root.findByProps({role:"alertdialog"}).findByType("textarea").props.onChange({target:{value:"Local opening check"}}); });
    await act(async () => { void button(root, messages.waitlist.confirm).props.onClick(); });
    assert.equal(storage.size, 1, "saved before dispatch returns");
    const [saved] = JSON.parse(storage.get(STORAGE_KEY)!);
    assert.equal(saved.sentAt, now);
    assert.equal(button(root, messages.waitlist.checkStatus).props.disabled, true);
    await act(async () => { releaseOpen(Response.json({success:false,status_code:503,error:"waitlist-unavailable",message:200,status:200,can_send:0},{status:503})); });
    assert.equal(button(root, messages.waitlist.checkStatus).props.disabled, false);
    assert.equal(button(root, messages.waitlist.open).props.disabled, true);
    await act(async () => { button(root, second.label).props.onClick(); });
    assert.equal(button(root, messages.waitlist.open).props.disabled, false, "an unknown request in the first area cannot disable the second");
    now += DEFAULT_ADMIN_REQUEST_TIMEOUT_MS - 1;
    await act(async () => { await button(root, messages.waitlist.checkStatus).props.onClick(); });
    assert.equal(storage.size, 1, "an early absent lookup retains the original request");
    assert.match(text(root), /Not recorded yet\. Check again in a moment\./);
    now++;
    await act(async () => { await button(root, messages.waitlist.checkStatus).props.onClick(); });
    const write = calls.filter(call => call.action === "waitlist_open");
    const status = calls.find(call => call.action === "waitlist_command_status");
    assert.equal(write.length, 1);
    assert.deepEqual(status?.fields, {operation:"waitlist_open",request_id:write[0].fields.request_id});
    assert.equal(storage.size, 0);
    assert.match(text(root), /No operation was recorded/);
    await act(async () => { button(root, list.data.rows[0].label).props.onClick(); });
    assert.equal(button(root, messages.waitlist.open).props.disabled, false);
    await act(async () => { await button(root, messages.waitlist.announce).props.onClick(); });
    await act(async () => { button(root, messages.waitlist.confirmAnnouncement).props.onClick(); });
    assert.match(text(root.findByProps({role:"alertdialog"})), /3 members will be notified now/);
    delete saved.sentAt;
    storage.set(STORAGE_KEY, JSON.stringify(saved));
    const [legacy] = readPending("owner@example.test");
    assert.equal(legacy.sentAt, now);
    now += DEFAULT_ADMIN_REQUEST_TIMEOUT_MS;
    assert.equal(readPending("owner@example.test")[0].sentAt, legacy.sentAt, "legacy pending commands keep their first recovery timestamp");
    const send = {operator: saved.operator, action: "waitlist_message_send", sentAt: now,
      fields: {area_key: area, reason: "Reviewed local email", ...fixture("pending-owner").data.rows[0].resume}};
    storage.set(STORAGE_KEY, JSON.stringify([send]));
    await act(async () => { tree!.update(createElement(NextIntlClientProvider, {locale:"en", messages, timeZone:"UTC"},
      createElement(WaitlistConsole, {operator: saved.operator, key: "reloaded-send"}))); });
    await act(async () => { await button(tree!.root, messages.waitlist.checkStatus).props.onClick(); });
    assert.deepEqual(readPending(saved.operator), [send], "an uncommitted send keeps its original preview and request ID on reload");
    now += DEFAULT_ADMIN_REQUEST_TIMEOUT_MS;
    await act(async () => { await button(tree!.root, messages.waitlist.checkStatus).props.onClick(); });
    assert.equal(storage.size, 0);
    assert.equal(calls.filter(call => call.action === "waitlist_message_send").length, 0, "a status check never resends");
  } finally {
    Date.now = realNow;
    await act(async () => { tree?.unmount(); });
    for (const [k,v] of Object.entries(original)) {
      if (v) Object.defineProperty(globalThis,k,v); else Reflect.deleteProperty(globalThis,k);
    }
  }
});
