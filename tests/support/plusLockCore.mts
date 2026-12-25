import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { act, type ReactTestInstance } from "react-test-renderer";
import { createTranslator } from "next-intl";
import { projectDatesAdminBody } from "../../lib/datesAdminProjection.ts";
import { PLUS_GATES_FROM_BUILD, PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, plusLockSettings, type PlusLockRead } from "../../lib/datesPlusLock.ts";
import type { PlusLockCommand } from "../../lib/datesPlusLockEditor.ts";
import { lockRows, readWith } from "./plusLockRows.mts";

/**
 * A Core behind the browser and the operator's hand on the PLUS lock card, for the tests that mount the card
 * (tests/datesPlusLockCard.test.mts) and the page it is on (tests/datesConfigurationReads.test.mts).
 */
const fixture = (path: string) => JSON.parse(readFileSync(new URL(`../fixtures/${path}`, import.meta.url), "utf8"));
export const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
export type Rows = Parameters<typeof lockRows>[0];

// GENUINE, Core's corpora: the receipt of a saved number of active days, a refused number, a stale refusal.
const RECEIPT = projectDatesAdminBody("dates_configuration_save", fixture("dates_active_days_wire/console-save-days.json"));
export const VALUE_INVALID = projectDatesAdminBody("dates_configuration_save", fixture("dates_active_days_wire/console-save-days-invalid-denied.json"));
export const STALE = projectDatesAdminBody("dates_configuration_save", fixture("dates_active_days_wire/console-save-stale-denied.json"));
/** DERIVED: that receipt, naming the row and the value of another command (its replay flag, for a replay). */
export const receiptOf = (command: PlusLockCommand, replayed = false) => ({ ...copy(RECEIPT as Record<string, unknown>), idempotency_replayed: replayed,
  setting: { key: command.key, value: typeof command.value === "string" ? JSON.parse(command.value) : command.value, revision: command.expected_revision + 1 } });

export const text = (node: ReactTestInstance): string => node.children.map((child) => typeof child === "string" ? child : text(child)).join("");
export const EN = JSON.parse(readFileSync(new URL("../../messages/en.json", import.meta.url), "utf8"));
export const say = createTranslator({ locale: "en", messages: EN, namespace: "datesAdmin.configuration.plusLock" }) as (key: string, values?: Record<string, string | number>) => string;

/** What the browser gets for a command: Core's answer, a timeout although Core has stored it, a timeout of a request that never arrived, or a refusal. */
export type Fate = "answered" | "lost" | "dropped" | "refused";
/** A Core for the mounted card: the lock's rows with a revision each, a stale refusal, and replays by request key. */
export function fakeCore(values: Rows, fate: (command: PlusLockCommand, at: number) => Fate | Promise<Fate> = () => "answered") {
  const rows = copy(lockRows(values)) as Array<Record<string, any>>, gone: typeof rows = [], receipts = new Map<string, Record<string, unknown>>(), sent: PlusLockCommand[] = [];
  const write = (key: string, value: unknown) => { const row = rows.find((item) => item.key === key)!; Object.assign(row, { value, effective_value: value, valid: true, revision: row.revision + 1 }); };
  /** How often a read is told the row of the build rule. Whatever it is, Core goes by the one row it has. */
  const serves = { build: "once" as "once" | "missing" | "twice" };
  const told = () => copy(rows.flatMap((item) => item.key !== PLUS_GATES_FROM_BUILD || serves.build === "once" ? [item] : serves.build === "twice" ? [item, item] : []));
  return { rows, sent, serves, /** The lock's rows as a read is told them now. */ told, /** Another operator's save. */ write,
    /** Core is rolled back to a version without the active days: their rows are gone, every other row and revision stays. With one key: a broken pair. */
    rollBack(...keys: string[]) { gone.push(...rows.filter((item) => (keys.length > 0 ? keys : [PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]).includes(item.key))); for (const row of gone) if (rows.includes(row)) rows.splice(rows.indexOf(row), 1); },
    /** And forward again: what was stored for them is still there. */
    rollForward() { rows.push(...gone.splice(0)); },
    read: (): PlusLockRead => plusLockSettings(readWith(told())),
    async command(command: PlusLockCommand): Promise<Response> {
      sent.push(command);
      const does = await fate(command, sent.length - 1);
      if (does === "refused" || !rows.some((item) => item.key === command.key)) return Response.json(VALUE_INVALID, { status: 422 });
      if (does === "dropped") return timeout();
      const before = receipts.get(command.idempotency_key), row = rows.find((item) => item.key === command.key)!;
      if (!before && row.revision !== command.expected_revision) return Response.json(STALE, { status: 409 });
      if (!before) { write(command.key, typeof command.value === "string" ? JSON.parse(command.value) : command.value); receipts.set(command.idempotency_key, receiptOf(command)); }
      // The bridge gave up waiting: Core has answered, the browser is told nothing about it.
      if (does === "lost") return timeout();
      return Response.json(before ? { ...before, idempotency_replayed: true } : receipts.get(command.idempotency_key));
    } };
}
const timeout = () => Response.json({ success: false, status_code: 504, error: "core-timeout" }, { status: 504 });
export type FakeCore = ReturnType<typeof fakeCore>;

/** Runs `run` in what the card and its page use of a browser; `asked`: the questions the operator was asked, all answered with yes. */
export async function inBrowser(answer: (path: string, body: Record<string, unknown>) => Promise<Response>, asked: string[], run: () => Promise<void>) {
  const original = Object.fromEntries(["window", "document", "fetch", "self"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const stubs = { window: { setTimeout, clearTimeout, confirm: (question: string) => { asked.push(question); return true; } }, document: { addEventListener() {}, removeEventListener() {} },
    fetch: (path: string, init: RequestInit) => answer(path, JSON.parse(String(init.body))), /* next/link waits for an idle moment to prefetch: there is none. */ self: { setTimeout: () => 0 } };
  for (const [key, value] of Object.entries(stubs)) Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  try { await run(); } finally {
    for (const [key, descriptor] of Object.entries(original)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete (globalThis as Record<string, unknown>)[key]; }
  }
}

/** The operator's hand on the card (`root`: the card or anything it is on), and eyes. */
export function hand(root: ReactTestInstance) {
  const button = (label: string) => root.findAllByType("button").find((item) => text(item) === label)!;
  /** The row of a country, or the default row, found as a screen reader names it. */
  const group = (name: string) => root.findAll((item) => item.type === "div" && item.props.role === "group"
    && (item.props["aria-label"] ?? (item.props["aria-labelledby"] ? text(root.findAll((label) => label.props.id === item.props["aria-labelledby"])[0]) : "")) === name)[0];
  const fields = (name: string, type: "input" | "select") => group(name).findAll((item) => item.type === type);
  const change = (node: ReactTestInstance, target: Record<string, unknown>) => act(async () => { node.props.onChange({ target }); });
  /** Whether the card says a message now. */
  const says = (key: string, values?: Record<string, string | number>) => text(root).includes(say(key, values));
  return { root, button, group, text: () => text(root), shows: (key: string, values?: Record<string, string | number>) => assert.equal(says(key, values), true, `the card says ${key}`),
    hides: (key: string, values?: Record<string, string | number>) => assert.equal(says(key, values), false, `the card does not say ${key}`), press: (label: string) => act(async () => { await button(label).props.onClick(); }),
    days: (name: string) => fields(name, "input")[0], setDays: (name: string, value: string) => change(fields(name, "input")[0], { value }),
    lock: (name: string) => fields(name, "select").at(-1)!, setLock: (name: string, value: string) => change(fields(name, "select").at(-1)!, { value }),
    setCountry: (name: string, value: string) => change(fields(name, "select")[0], { value }),
    global: () => root.findAllByProps({ type: "checkbox" })[0], setGlobal: (checked: boolean) => change(root.findAllByProps({ type: "checkbox" })[0], { checked }),
    reason: (value: string) => change(root.findAll((item) => item.type === "input" && item.props["aria-required"] === "true")[0], { value }) };
}
export const DEFAULT = EN.datesAdmin.configuration.plusLock.fallbackLabel as string, SAVE = EN.common.save as string;
export const RETRY = EN.datesAdmin.eventIcons.retry as string;
export const written = (commands: PlusLockCommand[]) => commands.map(({ key, value, expected_revision }) => [key, value, expected_revision]);
