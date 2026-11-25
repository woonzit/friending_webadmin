import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { configurationInputValue, createAdminIdempotencyKey, datesConfigurationRawValue, datesSettingEffectiveText, datesSettingStorefrontEffective } from "../lib/datesAdmin.ts";
import { DATES_ADMIN_PLUS_LOCK_ROUTES, datesAdminPlusLockContractParams, withDatesAdminContract } from "../lib/datesAdminContract.ts";
import { projectDatesAdminBody } from "../lib/datesAdminProjection.ts";
import { datesSettingSaveReceipt } from "../lib/datesCommandReceipts.ts";
import { datesCommandOutcome } from "../lib/datesExternalAdmin.ts";
import {
  PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_SETTING_KEYS, isPlusLockSettingKey, plusLockSaveValue, plusLockSettings,
} from "../lib/datesPlusLock.ts";
import { isLeaderboardSettingKey } from "../lib/datesSuggestionLeaderboard.ts";

// D-154 (T-941): "Live and upcoming events need PLUS" in AreYouIn -> Configuration
// (team/handoffs/areyouin-plus-lock-contract.md, section 8).
//
// GENUINE: Core's configuration read with the intake selector (54 rows, the leaderboard's four last) and without it
// (33 rows). DERIVED: the switch's two rows as section 8 defines them, until Core's corpus captures them: the same row
// shape as the leaderboard's switch and its overrides (`boolean` default false, `storefront_overrides` default `[]`,
// `effective_by_storefront: null`), appended after the leaderboard's four, in the order of the contract.
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/dates_event_intake_admin_wire/${name}.json`, import.meta.url), "utf8"));
const CONFIGURATION = fixture("admin-configuration");
const RELEASED = fixture("admin-configuration-released-console");
const genuine = (key: string) => (CONFIGURATION.settings as Array<Record<string, unknown>>).find((row) => row.key === key)!;
const rows = (enabled: unknown = false, overrides: unknown = [], revisions: [number, number] = [0, 0], valid: [boolean, boolean] = [true, true],
  effective: [unknown, unknown] = [enabled, overrides]) => [
  { ...genuine("dates_suggestion_leaderboard_enabled"), key: PLUS_LOCK_LIVE_EVENTS, value: enabled, effective_value: effective[0], valid: valid[0], revision: revisions[0] },
  { ...genuine("dates_suggestion_leaderboard_enabled_overrides"), key: PLUS_LOCK_LIVE_EVENTS_OVERRIDES, value: overrides, effective_value: effective[1], valid: valid[1], revision: revisions[1] },
];
/** The configuration read as the browser receives it (the bridge's projection), with the given rows after Core's 54. */
const readWith = (extra: unknown[]) => (projectDatesAdminBody("dates_configuration", { ...CONFIGURATION, settings: [...CONFIGURATION.settings, ...extra] }) as { settings: any[] }).settings;
const page = readFileSync(new URL("../app/(dashboard)/dates/configuration/page.tsx", import.meta.url), "utf8");

test("the PLUS lock console selector goes with the configuration read and save only, and only beside the intake selector", () => {
  assert.deepEqual([...DATES_ADMIN_PLUS_LOCK_ROUTES], ["dates_configuration", "dates_configuration_save"]);
  for (const action of DATES_ADMIN_PLUS_LOCK_ROUTES) {
    assert.deepEqual(datesAdminPlusLockContractParams(action), { dates_plus_lock_admin_contract_version: 1 }, action);
    // Written last by the server: a browser value under the name does not survive.
    const sent = withDatesAdminContract(action, Object.assign(Object.create(null), { admin_email: "operator@example.test", dates_plus_lock_admin_contract_version: 9 }));
    assert.deepEqual({ ...sent }, { admin_email: "operator@example.test", dates_event_intake_admin_contract_version: 1, dates_plus_lock_admin_contract_version: 1 }, action);
    // Core serves the rows only with both selectors: without the intake one this one asks for nothing and is not sent.
    assert.deepEqual(datesAdminPlusLockContractParams(action, null), {}, action);
    assert.deepEqual({ ...withDatesAdminContract(action, Object.assign(Object.create(null), { admin_email: "operator@example.test" }), null) }, { admin_email: "operator@example.test" });
  }
  for (const action of ["dates_activity_type_save", "dates_reason_list", "dates_external_pins", "dates_event_icons", "dates_external_event_list", "dates_configuration_saves",
    "users_list", "admin_me"]) assert.deepEqual(datesAdminPlusLockContractParams(action), {}, action);
});

test("a Core that does not serve the two rows: the control is absent, and nothing else changes", () => {
  for (const body of [CONFIGURATION, RELEASED]) {
    const settings = (projectDatesAdminBody("dates_configuration", body) as { settings: unknown[] }).settings;
    assert.deepEqual(plusLockSettings(settings), { status: "absent" });
  }
  assert.deepEqual(plusLockSettings([]), { status: "absent" });
  assert.equal(PLUS_LOCK_SETTING_KEYS.some((key) => (CONFIGURATION.settings as Array<{ key: string }>).some((row) => row.key === key)), false);
  // The page reads them out of the whole list and keeps them out of the generic list, like the leaderboard's.
  assert.match(page, /datesRuntimeSettingVisible\(setting\?\.key\) && !isLeaderboardSettingKey\(setting\?\.key\) && !isPlusLockSettingKey\(setting\?\.key\)/);
  assert.match(page, /setPlusLock\(plusLockSettings<Setting>\(configuration\.settings\)\);/);
  assert.match(page, /\{plusLock\.status !== "absent" && <section className="panel dates-section"/);
});

test("the two rows decode at Core's defaults and with stored values; the bridge forwards them as served", () => {
  const served = readWith(rows());
  assert.equal(served.length, 56);
  assert.deepEqual(served.slice(54).map((row) => row.key), [...PLUS_LOCK_SETTING_KEYS]);
  assert.deepEqual(served.slice(54), JSON.parse(JSON.stringify(rows())), "the projection keeps every field of the two rows");
  const read = plusLockSettings(served);
  assert.equal(read.status, "ready");
  if (read.status !== "ready") return;
  assert.deepEqual(read.values, { enabled: false, overrides: {} });
  assert.equal(read.enabled, served[54]); assert.equal(read.overrides, served[55]);
  // The generic list gets the 50 rows before the leaderboard's (the page hides the section switch among them), not these.
  assert.equal(served.filter((row) => !isLeaderboardSettingKey(row.key) && !isPlusLockSettingKey(row.key)).length, 50);
  // The generic editors read them as they read the external-events pair: Off, and an empty JSON object.
  assert.equal(datesConfigurationRawValue("boolean", read.enabled.value), "false");
  assert.equal(datesConfigurationRawValue("storefront_overrides", read.overrides.value), "{}");
  assert.equal(datesSettingEffectiveText("boolean", read.enabled.effective_value, { on: "On", off: "Off" }), "Off");
  assert.equal(datesSettingEffectiveText("storefront_overrides", read.overrides.effective_value), "{}");
  for (const row of [read.enabled, read.overrides]) assert.deepEqual(datesSettingStorefrontEffective(row), { status: "notApplicable" });

  // Stored: on by default, the US on and Hungary off; the map's codes come back sorted.
  const stored = plusLockSettings(readWith(rows(true, { USA: true, HUN: false }, [3, 5])));
  assert.equal(stored.status, "ready");
  if (stored.status !== "ready") return;
  assert.deepEqual(stored.values, { enabled: true, overrides: { HUN: false, USA: true } });
  assert.deepEqual(Object.keys(stored.values.overrides), ["HUN", "USA"]);
  assert.deepEqual([stored.enabled.revision, stored.overrides.revision], [3, 5]);
  assert.equal(datesConfigurationRawValue("storefront_overrides", stored.overrides.value), '{\n  "USA": true,\n  "HUN": false\n}');

  // A row Core reports as not valid: the control shows Core's fail-closed reading (effective_value), never the raw value.
  const invalid = plusLockSettings(readWith(rows("yes", { usa: 1 }, [1, 1], [false, false], [false, []])));
  assert.equal(invalid.status, "ready");
  if (invalid.status === "ready") assert.deepEqual(invalid.values, { enabled: false, overrides: {} });
});

test("a read this console cannot vouch for is unreadable, never Off", () => {
  const [enabled, overrides] = rows();
  const cases: Array<[string, unknown]> = [
    ["not a list", { settings: [] }], ["the switch alone", [enabled]], ["the overrides alone", [overrides]], ["a duplicate", [enabled, overrides, enabled]],
    ["the switch typed enum", [{ ...enabled, type: "enum" }, overrides]], ["the overrides typed boolean", [enabled, { ...overrides, type: "boolean" }]],
    ["a negative revision", [{ ...enabled, revision: -1 }, overrides]], ["a revision as text", [enabled, { ...overrides, revision: "1" }]],
    ["valid not a boolean", [{ ...enabled, valid: 1 }, overrides]], ["a switch as text", [{ ...enabled, value: "true" }, overrides]],
    ["a switch as null", [{ ...enabled, value: null }, overrides]], ["an invalid switch without a boolean effective value", [{ ...enabled, valid: false, effective_value: "off" }, overrides]],
    ["a lower-case code", [enabled, { ...overrides, value: { usa: true } }]], ["ALL", [enabled, { ...overrides, value: { ALL: true } }]],
    ["a code of two letters", [enabled, { ...overrides, value: { US: true } }]], ["a value as text", [enabled, { ...overrides, value: { USA: "true" } }]],
    ["a non-empty list", [enabled, { ...overrides, value: [true] }]], ["null", [enabled, { ...overrides, value: null }]],
  ];
  for (const [name, settings] of cases) assert.deepEqual(plusLockSettings(settings), { status: "unreadable" }, name);
  // Rendered as a notice, not as a control showing Off.
  assert.match(page, /plusLock\.status === "unreadable" \? <p className="alert alert-error" role="status">\{t\("plusLock\.unreadable"\)\}<\/p>/);
});

test("a save sends each row's closed value: the switch as a boolean, the overrides as the JSON text of an alpha-3 -> boolean map", () => {
  assert.equal(plusLockSaveValue(PLUS_LOCK_LIVE_EVENTS, "true"), true);
  assert.equal(plusLockSaveValue(PLUS_LOCK_LIVE_EVENTS, "false"), false);
  for (const raw of ["on", "1", "", "TRUE"]) assert.equal(plusLockSaveValue(PLUS_LOCK_LIVE_EVENTS, raw), null, raw);
  assert.equal(plusLockSaveValue(PLUS_LOCK_LIVE_EVENTS_OVERRIDES, '{\n  "USA": true,\n  "HUN": false\n}'), '{"HUN":false,"USA":true}');
  assert.equal(plusLockSaveValue(PLUS_LOCK_LIVE_EVENTS_OVERRIDES, "{}"), "{}");
  assert.equal(plusLockSaveValue(PLUS_LOCK_LIVE_EVENTS_OVERRIDES, datesConfigurationRawValue("storefront_overrides", [])), "{}", "the editor's text of Core's empty map");
  for (const raw of ["[]", "null", "true", '{"usa":true}', '{"ALL":true}', '{"USA":"true"}', '{"USA":1}', '{"US":true}', "{USA: true}", "", `{${'"USA":true,'.repeat(1500)}"HUN":true}`])
    assert.equal(plusLockSaveValue(PLUS_LOCK_LIVE_EVENTS_OVERRIDES, raw), null, raw.slice(0, 40));
  assert.equal(plusLockSaveValue("dates_external_events_enabled_overrides", "{}"), null, "another setting is not this function's");
  // Core's writer for the overrides reads the JSON text (DatesConfigurationAdminService::storefrontOverrides); the
  // generic editor's other rows keep their encoding.
  assert.equal(configurationInputValue("storefront_overrides", '{"USA":true}', "dates_external_events_enabled_overrides"), '{"USA":true}');
});

// The production editor's save, run with a controlled transport (as in tests/datesCommandOutcome.test.mts).
const tree = ts.createSourceFile("page.tsx", page, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const editor = tree.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === "SettingEditor");
assert.ok(editor?.body);
const saveSource = editor.body.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === "save");
assert.ok(saveSource);
const saveCode = ts.transpileModule(`${saveSource.getText(tree)}\nexports.save = save;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;

async function editorSave(setting: { key: string; type: string; revision: number }, value: string) {
  const sent: Array<Record<string, unknown>> = [], problems: string[] = [], errors: unknown[] = [], unknown: Array<string | null> = []; let saved = 0;
  const context: any = { exports: {}, editable: true, reason: "PLUS lock for the US launch", busy: false, value, items: [], setting,
    DATES_AI_MODEL_SETTING_KEYS: [], datesModelIdValid: () => true, datesStringListProblem: () => null, configurationInputValue,
    DATES_CONSENT_VERSION_SETTING: "dates_event_suggestion_consent_version", isPlusLockSettingKey, plusLockSaveValue,
    datesCommandOutcome, datesSettingSaveReceipt, createAdminIdempotencyKey, t: (key: string) => key,
    setProblem: (text: string) => { if (text !== "") problems.push(text); }, setBusy: () => {},
    adminCall: async (action: string, body: Record<string, unknown>) => {
      sent.push({ action, ...JSON.parse(JSON.stringify(body)) });
      // Core's receipt (the genuine receipt's shape): this setting, one revision on.
      return { success: true, status_code: 200, setting: { key: body.key, value: body.value, revision: (body.expected_revision as number) + 1 },
        audit_id: "aud_" + "0".repeat(31) + "f", idempotency_replayed: false, server_now: 1790000000, message: 200, status: 200, can_send: 0 };
    },
    onError: (error: unknown) => errors.push(error), onUnknown: (error: string | null) => unknown.push(error), onSaved: async () => { saved++; } };
  vm.runInNewContext(saveCode, context);
  await context.exports.save({ preventDefault() {} });
  return { sent, problems, errors, unknown, saved };
}

test("the production setting editor saves the two rows with the audited writer: key, closed value, expected revision, reason, request key", async () => {
  const on = await editorSave({ key: PLUS_LOCK_LIVE_EVENTS, type: "boolean", revision: 0 }, "true");
  assert.deepEqual({ ...on.sent[0], idempotency_key: null }, { action: "dates_configuration_save", key: PLUS_LOCK_LIVE_EVENTS, value: true, expected_revision: 0,
    reason: "PLUS lock for the US launch", idempotency_key: null });
  assert.match(String(on.sent[0].idempotency_key), /^dates-configuration-save:[0-9a-f-]{36}$/);
  assert.deepEqual([on.problems, on.errors, on.unknown, on.saved], [[], [], [], 1]);

  const map = await editorSave({ key: PLUS_LOCK_LIVE_EVENTS_OVERRIDES, type: "storefront_overrides", revision: 4 }, '{\n  "USA": true,\n  "HUN": false\n}');
  assert.deepEqual({ ...map.sent[0], idempotency_key: null }, { action: "dates_configuration_save", key: PLUS_LOCK_LIVE_EVENTS_OVERRIDES, value: '{"HUN":false,"USA":true}',
    expected_revision: 4, reason: "PLUS lock for the US launch", idempotency_key: null });
  assert.deepEqual([map.problems, map.errors, map.unknown, map.saved], [[], [], [], 1]);

  // A map Core would refuse is said beside the field and never sent.
  for (const raw of ['{"usa":true}', '{"USA":"yes"}', "not json"]) {
    const refused = await editorSave({ key: PLUS_LOCK_LIVE_EVENTS_OVERRIDES, type: "storefront_overrides", revision: 4 }, raw);
    assert.deepEqual([refused.sent, refused.problems, refused.saved], [[], ["plusLock.overridesInvalid"], 0], raw);
  }
  // Another row of the generic list keeps its own encoding.
  const other = await editorSave({ key: "dates_external_events_enabled_overrides", type: "storefront_overrides", revision: 1 }, '{"usa":true}');
  assert.equal(other.sent[0].value, '{"usa":true}', "Core validates the external-events map; this console does not change how it is sent");
});

test("the control's copy exists in both languages, with the owner's wording in English", () => {
  const en = JSON.parse(readFileSync(new URL("../messages/en.json", import.meta.url), "utf8")).datesAdmin.configuration.plusLock;
  const hu = JSON.parse(readFileSync(new URL("../messages/hu.json", import.meta.url), "utf8")).datesAdmin.configuration.plusLock;
  assert.deepEqual(Object.keys(hu), Object.keys(en));
  assert.equal(en.title, "Live and upcoming events need PLUS");
  assert.equal(en.copy, "When on, members without PLUS see only the counts of live and upcoming events, the events they host or joined, and the past 30 days. PLUS members see everything.");
  assert.deepEqual([en.off, en.on, hu.off, hu.on], ["Off", "On", "Ki", "Be"]);
  for (const key of Object.keys(en)) assert.ok(typeof en[key] === "string" && typeof hu[key] === "string" && hu[key].length > 1, key);
  assert.notEqual(hu.title, en.title); assert.notEqual(hu.copy, en.copy);
  assert.match(hu.copy, /PLUS nélküli tagok/);
  assert.match(page, /t\("plusLock\.title"\)/); assert.match(page, /t\("plusLock\.copy"\)/);
});
