import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import DatesTravelGateCard from "../components/DatesTravelGateCard.tsx";
import { TRAVEL_GATE_KEY, normalizeDatesTravelGateProxyBody, readTravelGate, projectTravelGate, travelGateCommand, travelGateReceipt } from "../lib/datesTravelGate.ts";
import { projectDatesAdminResponse } from "../lib/datesAdminProjection.ts";

const row = { key: TRAVEL_GATE_KEY, type: "boolean", value: false, effective_value: false, effective_scope: "global", effective_by_storefront: null,
  default_value: false, minimum: null, maximum: null, allowed_values: null, system_owned: true, deletable: false, valid: true, revision: 0, updated_at: null };
const block = { schema_version: 1, revision: 0, enabled: false, can_write: true,
  counts: { plus_members: 1, free_with_trip: 1, free_hometown_change_left: 998 } };
const configuration = { success: true, settings: [row], travel_plus_gate: block };
const command = { key: TRAVEL_GATE_KEY, value: true, expected_revision: 0, reason: "Enable travel access", idempotency_key: "travel-gate:00000000001" } as const;

test("missing, partial, duplicated, mismatched and malformed reads cannot offer a write", () => {
  assert.deepEqual(readTravelGate({ settings: [] }), { status: "absent" });
  for (const damaged of [{ ...configuration, settings: [] }, { settings: [row] }, { ...configuration, settings: [row, row] },
    { ...configuration, travel_plus_gate: { ...block, can_write: 1 } }, { ...configuration, settings: [{ ...row, value: true }] },
    { ...configuration, settings: [{ ...row, revision: 8 }] }, { ...configuration, settings: [{ ...row, valid: false }] },
    { ...configuration, travel_plus_gate: { ...block, counts: { ...block.counts, free_with_trip: -1 } } }]) {
    assert.deepEqual(readTravelGate(damaged), { status: "unreadable" });
  }
  assert.equal(readTravelGate(configuration).status, "ready");
});

test("bridge returns only typed travel fields and drops all opaque values on an unreadable travel row", () => {
  const clean = projectDatesAdminResponse("dates_configuration", { ...configuration,
    settings: [{ ...row, allowed_values: { member: "private" } }], travel_plus_gate: { ...block, payload: "private", counts: { ...block.counts, extra: "private" } } }) as typeof configuration;
  assert.deepEqual(clean.travel_plus_gate, block);
  assert.equal(JSON.stringify(clean).includes("private"), false);
  const unreadable = projectDatesAdminResponse("dates_configuration", { ...configuration, settings: [{ ...row, value: { member: "private" } }] });
  assert.deepEqual(readTravelGate(unreadable), { status: "unreadable" });
  assert.equal(JSON.stringify(unreadable).includes("private"), false);
});

test("a save requires a closed command and a receipt for its boolean and revision", () => {
  assert.equal(normalizeDatesTravelGateProxyBody("dates_configuration", { future_selector: 1 }), undefined);
  assert.deepEqual(travelGateCommand(command), command);
  for (const invalid of [{ ...command, value: "false" }, { ...command, expected_revision: -1 }, { ...command, expected_revision: "0" },
    { ...command, reason: "  " }, { ...command, reason: "a".repeat(1001) }, { ...command, extra: 1 }, { ...command, idempotency_key: "tiny" }]) {
    assert.equal(travelGateCommand(invalid), null);
  }
  const receipt = { success: true, status_code: 200, audit_id: "aud_" + "a".repeat(32), idempotency_replayed: false,
    setting: { key: command.key, value: command.value, revision: 1 } };
  assert.equal(travelGateReceipt(receipt, command), true);
  assert.equal(travelGateReceipt({ ...receipt, idempotency_replayed: true }, command), true);
  assert.equal(travelGateReceipt(receipt, { ...command, expected_revision: 1 }), false);
  assert.equal(projectTravelGate("dates_configuration_save", { ...receipt, setting: { ...receipt.setting, value: false } }, command), undefined);
  assert.equal(projectTravelGate("dates_configuration_save", receipt, command), receipt);
});

for (const locale of ["en", "hu"]) test(`board 24 renders real counts, edit rights and damaged/released states in ${locale}`, () => {
  const messages = JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"));
  const text = messages.datesAdmin.configuration.travelGate;
  const errors: string[] = [];
  const render = (source: unknown) => renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages, timeZone: "UTC", onError: (e: unknown) => errors.push(String(e)) },
    createElement(DatesTravelGateCard, { read: readTravelGate(source), operator: "fixture@example.test", reload: async () => {}, saved: () => {} })));
  const html = render(configuration);
  assert.ok(html.includes(text.title) && html.includes('role="switch"') && html.includes('aria-checked="false"'));
  for (const value of Object.values(text.counts) as { title: string; hint: string }[]) assert.ok(html.includes(value.title) && html.includes(value.hint));
  assert.ok(html.includes("998") && html.includes('id="travel-gate-reason"') && /type="submit"[^>]+disabled/.test(html));
  const readOnly = render({ ...configuration, travel_plus_gate: { ...block, can_write: false } });
  assert.ok(readOnly.includes(text.readOnly) && !readOnly.includes('type="submit"'));
  assert.ok(render({ ...configuration, settings: [] }).includes(text.unreadable));
  assert.equal(render({ settings: [] }), "");
  assert.deepEqual(errors, []);
});
