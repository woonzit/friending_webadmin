import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { DiditAttemptsView } from "../components/DiditAttemptsConsole.tsx";
import { DIDIT_ATTEMPT_ACTION, diditCapability, diditProxyAuthorized, normalizeDiditBody, normalizeDiditResponse, parseDiditList, type DiditRequest } from "../lib/diditAttempts.ts";
import { parseUniqueJson } from "../lib/uniqueJson.ts";
import { isAdminActionAllowed, isAdminBridgeActionAuthorized, adminPrincipalFrom } from "../lib/adminActions.ts";
import { isAdminClientReadAction } from "../lib/adminClientReadActions.ts";
Object.assign(globalThis, { React }); // tsx's standalone SSR uses the classic JSX runtime.

const directory = new URL("./fixtures/didit_attempts_wire/", import.meta.url);
const load = (file: string) => JSON.parse(readFileSync(new URL(file, directory), "utf8"));
const manifest = load("manifest.json");
const owner = { contract_version: 1 as const, ready: true as const, can_read: true, can_grant: true };
const request: DiditRequest = { contract_version: 1, state: "all", limit: 25, cursor: "" };
const all = load("list-all.json");
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
// Pinned from the committed provider submitted for coordinated review; every body is genuine controller output.
const PIN = {"source": "f12c0b8203f7542dcc40cc0b6e108b9635e8a283", "set": "daf8b231a7b595073c17e3ca0619cdefc1ebfefaf6e50eca996a1c6c9047c245", "manifest": "f822bf439d5ea28fd2416c19a9ec3429c2a1fbbcf939d9dd9e1eb9e66a955e88"};

test("Didit list corpus is genuine Core output with exact inventory and hashes", () => {
  assert.equal(hash(readFileSync(new URL("manifest.json", directory))), PIN.manifest);
  assert.equal(manifest.source_commit, PIN.source);
  const files = manifest.fixtures.map((entry: { file: string }) => entry.file);
  assert.deepEqual(readdirSync(directory).sort(), [...files, "manifest.json"].sort());
  const lines: string[] = [];
  for (const entry of manifest.fixtures) {
    const bytes = readFileSync(new URL(entry.file, directory));
    assert.equal(hash(bytes), entry.sha256, entry.file);
    lines.push(`${entry.file}\0${entry.sha256}`);
  }
  assert.equal(hash(lines.join("\n")), manifest.fixture_set_sha256);
  assert.equal(manifest.fixture_set_sha256, PIN.set);
});

test("every genuine list and refusal decodes, including cursor pages, manual approval and missing history", () => {
  for (const entry of manifest.fixtures) {
    const body = load(entry.file);
    const input = { ...request, state: entry.request.state ?? "all", limit: Number(entry.request.limit ?? 25), cursor: entry.request.cursor ?? "" };
    const decoded = normalizeDiditResponse(body, 200, input, owner);
    assert.deepEqual(decoded, body, entry.file);
  }
  assert.equal(all.data.items[0].decided_by, "manual");
  assert.equal(all.data.items[0].steps.document, "in_review");
  assert.equal(all.data.items[1].summary_observed_at, null);
  assert.equal(load("document-not-original.json").data.items[0].reason, "document_not_original");
  assert.equal(load("normalized-name-and-clock.json").data.items[0].display_name, "Fallback");
});

test("decline copy uses English singular and plural", () => {
  const messages = JSON.parse(readFileSync(new URL("../messages/en.json", import.meta.url), "utf8"));
  const t = createTranslator({ locale: "en", messages });
  assert.equal(t("diditAttempts.declinesOnly", { count: 1 }), "1 decline");
  assert.equal(t("diditAttempts.declinesOnly", { count: 2 }), "2 declines");
});

test("read capability and strict browser input cannot be replaced by a role or extra fields", () => {
  assert.ok(isAdminActionAllowed(DIDIT_ATTEMPT_ACTION));
  assert.ok(isAdminClientReadAction(DIDIT_ATTEMPT_ACTION));
  assert.ok(isAdminBridgeActionAuthorized(DIDIT_ATTEMPT_ACTION, adminPrincipalFrom({ role: "viewer" })));
  assert.equal(diditProxyAuthorized(DIDIT_ATTEMPT_ACTION, { role: "owner" }), false);
  assert.equal(diditProxyAuthorized(DIDIT_ATTEMPT_ACTION, { didit_attempts: owner }), true);
  assert.equal(diditProxyAuthorized("unrelated", {}), undefined);
  for (const bad of [null, {}, { ...owner, contract_version: 2 }, { ...owner, can_read: "true" }, { ...owner, extra: true }, { ...owner, can_read: false }]) assert.equal(diditCapability(bad), null);
  assert.deepEqual(normalizeDiditBody(DIDIT_ATTEMPT_ACTION, {}), request);
  for (const bad of [{ admin_email: "owner@example.test" }, { secret: "x" }, { contract_version: 1 }, { state: "unknown" }, { state: null },
    { limit: "25" }, { limit: 0 }, { limit: 101 }, { limit: null }, { cursor: null }, { cursor: "x=" }, { cursor: "x".repeat(513) }]) {
    assert.equal(normalizeDiditBody(DIDIT_ATTEMPT_ACTION, bad), null, JSON.stringify(bad));
  }
});

test("malformed or private Core fields, duplicate rows, unsafe links, wrong counts/filter/order fail closed", () => {
  // DERIVED negative controls from a genuine successful body, never synthetic successes.
  const mutations: Array<(value: typeof all) => void> = [
    value => { value.secret = "private"; }, value => { value.data.extra = true; },
    value => { value.data.items[0].portrait_image = "private"; }, value => { value.data.items[0].steps.extra = "passed"; },
    value => { value.data.items[0].didit_url = "https://evil.test"; }, value => { value.data.items[0].didit_url += "?token=private"; },
    value => { value.data.items[0].session_number = "18"; }, value => { value.data.items[0].reason = "raw warning"; },
    value => { value.data.items[0].reason = "other"; }, value => { value.data.items[0].steps.document = "approved"; },
    value => { value.data.items[1].steps.selfie = "declined"; }, value => { value.data.counts.all++; },
    value => { value.data.recent_start_refused.count = 0; }, value => { value.data.items.reverse(); },
    value => { value.data.items[1] = value.data.items[0]; }, value => { value.data.state = "declined"; },
    value => { value.data.items[0].member_exists = false; }, value => { value.data.items[0].uid = 0; },
    value => { value.data.items[0].started_at = value.data.evaluated_at + 1; }, value => { value.data.items[0].display_name = "x".repeat(161); },
    value => { delete value.data.items[0].decided_by; }, value => { value.data.items = []; },
    value => { value.data.items.find((row: {state: string}) => row.state === "needs_decision").decided_by = "automatic"; },
  ];
  for (const mutate of mutations) {
    const value = structuredClone(all); mutate(value);
    assert.equal(normalizeDiditResponse(value, 200, request, owner), null, mutate.toString());
  }
  for (const status of [0, 201, 401, 403, 500, 502, 503]) assert.equal(normalizeDiditResponse(all, status, request, owner), null);
  assert.equal(normalizeDiditResponse(all, 200, request, { ...owner, can_grant: false }), null);
  assert.equal(normalizeDiditResponse({ success: false, status_code: 400, error: "unknown" }, 200, request, owner), null);
});

test("duplicate JSON keys are rejected before object projection, including escaped and nested keys", () => {
  for (const raw of ['{"state":"all","state":"declined"}', '{"state":"all","st\\u0061te":"declined"}',
    '{"items":[{"uid":1,"uid":2}]}', '['.repeat(34) + '0' + ']'.repeat(34)]) assert.throws(() => parseUniqueJson(raw));
  for (const value of [all, [], null, 2, "escaped \" key", { a: [{ b: "\\" }, {}] }]) assert.deepEqual(parseUniqueJson(JSON.stringify(value)), value);
});

test("EN/HU render genuine states, conditional notice and links without mutation actions", () => {
  for (const locale of ["en", "hu"]) {
    const messages = JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"));
    const props = { data: parseDiditList(all.data, request), state: "all" as const, loading: false, error: false, previous: false,
      onState: () => {}, onRefresh: () => {}, onPrevious: () => {}, onNext: () => {} };
    const render = (next = props) => renderToStaticMarkup(React.createElement(NextIntlClientProvider, { locale, messages, timeZone: "UTC" }, React.createElement(DiditAttemptsView, next)));
    const html = render();
    assert.match(html, /\/users\/101#admin-granted-verification/);
    assert.match(html, /business\.didit\.me\/console\//);
    assert.match(html, /rel="noopener noreferrer"/);
    assert.match(html, /alert-warning/);
    assert.ok(html.includes(messages.diditAttempts.noSummary));
    assert.ok(html.includes(messages.diditAttempts.decidedBy.manual));
    assert.doesNotMatch(html, /never-serve-this|Remind|Ask to try again/);
    const empty = parseDiditList(load("empty.json").data, request);
    const emptyHtml = render({ ...props, data: empty });
    assert.doesNotMatch(emptyHtml, /alert-warning/);
    assert.ok(emptyHtml.includes(messages.diditAttempts.empty));
    assert.ok(render({ ...props, data: null, error: true }).includes(messages.diditAttempts.loadError));
    assert.doesNotMatch(render({ ...props, data: parseDiditList(load("list-viewer.json").data, request) }), /#admin-granted-verification/);
  }
});
