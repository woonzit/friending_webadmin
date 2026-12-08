import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createTranslator } from "next-intl";
import { configurationInputValue, createAdminIdempotencyKey, datesConfigurationRawValue, datesSettingEffectiveText, datesSettingStorefrontEffective } from "../lib/datesAdmin.ts";
import { DATES_ADMIN_PLUS_LOCK_ROUTES, datesAdminPlusLockContractParams, withDatesAdminContract } from "../lib/datesAdminContract.ts";
import { projectDatesAdminBody } from "../lib/datesAdminProjection.ts";
import { datesSettingSaveReceipt } from "../lib/datesCommandReceipts.ts";
import { datesCommandOutcome } from "../lib/datesExternalAdmin.ts";
import {
  SUPPORTER_OFFER_SETTING_KEYS, isSupporterOfferSettingKey, supporterOfferSaveValue, supporterOfferSettings, supporterOfferSummary,
  PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_SETTING_KEYS, isPlusLockSettingKey, plusLockOverridesListed, plusLockSaveValue,
  plusLockSettings, plusLockSummary, type PlusLockValues,
} from "../lib/datesPlusLock.ts";
import { isLeaderboardSettingKey } from "../lib/datesSuggestionLeaderboard.ts";

// D-154 / D-154d (T-941, T-947): "Live and upcoming events need PLUS" in AreYouIn -> Configuration
// (team/handoffs/areyouin-plus-lock-countries.md, "Console contract" and "Webadmin card";
// team/handoffs/areyouin-plus-lock-contract.md, section 8).
//
// GENUINE: Core's configuration read with the intake selector (54 rows, the leaderboard's four last) and without it
// (33 rows). DERIVED: the card's three rows as the countries specification defines them, until Core's corpus captures
// them: the same row shape as the leaderboard's switch and its overrides (`boolean` default false,
// `storefront_overrides`, `effective_by_storefront: null`), appended after the leaderboard's four, in the order of the
// specification: the global switch, the value of the countries without their own setting, the per-country map (whose
// code default is Canada, the United Kingdom and the United States).
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/dates_event_intake_admin_wire/${name}.json`, import.meta.url), "utf8"));
const CONFIGURATION = fixture("admin-configuration");
const RELEASED = fixture("admin-configuration-released-console");
const genuine = (key: string) => (CONFIGURATION.settings as Array<Record<string, unknown>>).find((row) => row.key === key)!;
const CODE_DEFAULT_OVERRIDES = { CAN: true, GBR: true, USA: true };
type Triple<T> = [T, T, T];
const rows = (global: unknown = false, fallback: unknown = false, overrides: unknown = CODE_DEFAULT_OVERRIDES, revisions: Triple<number> = [0, 0, 0],
  valid: Triple<boolean> = [true, true, true], effective: Triple<unknown> = [global, fallback, overrides]) => [
  { ...genuine("dates_suggestion_leaderboard_enabled"), key: PLUS_LOCK_GLOBAL, value: global, effective_value: effective[0], valid: valid[0], revision: revisions[0] },
  { ...genuine("dates_suggestion_leaderboard_enabled"), key: PLUS_LOCK_LIVE_EVENTS, value: fallback, effective_value: effective[1], valid: valid[1], revision: revisions[1] },
  { ...genuine("dates_suggestion_leaderboard_enabled_overrides"), key: PLUS_LOCK_LIVE_EVENTS_OVERRIDES, value: overrides, effective_value: effective[2],
    default_value: CODE_DEFAULT_OVERRIDES, valid: valid[2], revision: revisions[2] },
];
/** The configuration read as the browser receives it (the bridge's projection), with the given rows after Core's 54. */
const readWith = (extra: unknown[]) => (projectDatesAdminBody("dates_configuration", { ...CONFIGURATION, settings: [...CONFIGURATION.settings, ...extra] }) as { settings: any[] }).settings;
const page = readFileSync(new URL("../app/(dashboard)/dates/configuration/page.tsx", import.meta.url), "utf8");
const messages = Object.fromEntries(["en", "hu"].map((locale) => [locale, JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"))]));

test("the PLUS lock console selector 2 goes with the configuration read and save only, and only beside the intake selector", () => {
  assert.deepEqual([...DATES_ADMIN_PLUS_LOCK_ROUTES], ["dates_configuration", "dates_configuration_save"]);
  for (const action of DATES_ADMIN_PLUS_LOCK_ROUTES) {
    assert.deepEqual(datesAdminPlusLockContractParams(action), { dates_plus_lock_admin_contract_version: 2 }, action);
    // Written last by the server: a browser value under the name does not survive.
    const sent = withDatesAdminContract(action, Object.assign(Object.create(null), { admin_email: "operator@example.test", dates_plus_lock_admin_contract_version: 1 }));
    assert.deepEqual({ ...sent }, { admin_email: "operator@example.test", dates_event_intake_admin_contract_version: 1, dates_plus_lock_admin_contract_version: 2, plus_supporter_offer_admin_contract_version: 1, travel_plus_gate_admin_contract_version: 1 }, action);
    // Core serves the rows only with both selectors: without the intake one this one asks for nothing and is not sent.
    assert.deepEqual(datesAdminPlusLockContractParams(action, null), {}, action);
    assert.deepEqual({ ...withDatesAdminContract(action, Object.assign(Object.create(null), { admin_email: "operator@example.test" }), null) }, { admin_email: "operator@example.test" });
  }
  for (const action of ["dates_activity_type_save", "dates_reason_list", "dates_external_pins", "dates_event_icons", "dates_external_event_list", "dates_configuration_saves",
    "users_list", "admin_me"]) assert.deepEqual(datesAdminPlusLockContractParams(action), {}, action);
});

test("a Core that serves none of the rows (one that does not know selector 2): the control is absent, and nothing else changes", () => {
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

test("the three rows decode at Core's defaults and with stored values; the bridge forwards them as served", () => {
  assert.deepEqual([...PLUS_LOCK_SETTING_KEYS], ["dates_plus_lock_global", "dates_plus_lock_live_events", "dates_plus_lock_live_events_overrides"]);
  const served = readWith(rows());
  assert.equal(served.length, 57);
  assert.deepEqual(served.slice(54).map((row) => row.key), [...PLUS_LOCK_SETTING_KEYS]);
  assert.deepEqual(served.slice(54), JSON.parse(JSON.stringify(rows())), "the projection keeps every field of the three rows");
  const read = plusLockSettings(served);
  assert.equal(read.status, "ready");
  if (read.status !== "ready") return;
  // Nothing stored: the global switch is Off (nobody is locked), the countries without their own setting are free,
  // and the per-country map is the code default.
  assert.deepEqual(read.values, { global: false, fallback: false, overrides: CODE_DEFAULT_OVERRIDES });
  assert.equal(read.global, served[54]); assert.equal(read.fallback, served[55]); assert.equal(read.overrides, served[56]);
  // The generic list gets the 50 rows before the leaderboard's (the page hides the section switch among them), not these.
  assert.equal(served.filter((row) => !isLeaderboardSettingKey(row.key) && !isPlusLockSettingKey(row.key)).length, 50);
  // The generic editors read them: Off, Off, and the map as JSON text.
  assert.equal(datesConfigurationRawValue("boolean", read.global.value), "false");
  assert.equal(datesConfigurationRawValue("boolean", read.fallback.value), "false");
  assert.equal(datesConfigurationRawValue("storefront_overrides", read.overrides.value), '{\n  "CAN": true,\n  "GBR": true,\n  "USA": true\n}');
  assert.equal(datesSettingEffectiveText("boolean", read.global.effective_value, { on: "On", off: "Off" }), "Off");
  for (const row of [read.global, read.fallback, read.overrides]) assert.deepEqual(datesSettingStorefrontEffective(row), { status: "notApplicable" });

  // Stored: global On, the rest free, the US on and Hungary off; the map's codes come back sorted.
  const stored = plusLockSettings(readWith(rows(true, false, { USA: true, HUN: false }, [2, 3, 5])));
  assert.equal(stored.status, "ready");
  if (stored.status !== "ready") return;
  assert.deepEqual(stored.values, { global: true, fallback: false, overrides: { HUN: false, USA: true } });
  assert.deepEqual(Object.keys(stored.values.overrides), ["HUN", "USA"]);
  assert.deepEqual([stored.global.revision, stored.fallback.revision, stored.overrides.revision], [2, 3, 5]);
  // Core's empty map is `[]`: no country listed.
  const empty = plusLockSettings(readWith(rows(true, true, [])));
  assert.equal(empty.status, "ready");
  if (empty.status === "ready") assert.deepEqual(empty.values, { global: true, fallback: true, overrides: {} });
  // The rows in another order are still the same three rows.
  const [global, fallback, overrides] = rows(true);
  const shuffled = plusLockSettings([overrides, global, fallback]);
  assert.equal(shuffled.status, "ready");
  if (shuffled.status === "ready") assert.equal(shuffled.values.global, true);

  // A row Core reports as not valid: the control shows Core's fail-closed reading (effective_value), never the raw value.
  const invalid = plusLockSettings(readWith(rows("yes", 1, { usa: 1 }, [1, 1, 1], [false, false, false], [false, false, []])));
  assert.equal(invalid.status, "ready");
  if (invalid.status === "ready") assert.deepEqual(invalid.values, { global: false, fallback: false, overrides: {} });
});

test("a read this console cannot vouch for is unreadable, never Off", () => {
  const [global, fallback, overrides] = rows();
  const cases: Array<[string, unknown]> = [
    ["not a list", { settings: [] }],
    ["the global row missing (two rows, as selector 1 serves them)", [fallback, overrides]], ["the countries without a setting missing", [global, overrides]],
    ["the per-country map missing", [global, fallback]], ["the global row alone", [global]],
    ["a duplicate global row", [global, fallback, overrides, global]], ["a duplicate map", [global, fallback, overrides, overrides]],
    ["the global row typed enum", [{ ...global, type: "enum" }, fallback, overrides]], ["the global row typed storefront_overrides", [{ ...global, type: "storefront_overrides" }, fallback, overrides]],
    ["the fallback typed string", [global, { ...fallback, type: "string" }, overrides]], ["the map typed boolean", [global, fallback, { ...overrides, type: "boolean" }]],
    ["a negative revision", [{ ...global, revision: -1 }, fallback, overrides]], ["a revision as text", [global, fallback, { ...overrides, revision: "1" }]],
    ["valid not a boolean", [{ ...global, valid: 1 }, fallback, overrides]], ["a global switch as text", [{ ...global, value: "true" }, fallback, overrides]],
    ["a global switch as null", [{ ...global, value: null }, fallback, overrides]], ["a fallback as a number", [global, { ...fallback, value: 1 }, overrides]],
    ["an invalid global switch without a boolean effective value", [{ ...global, valid: false, effective_value: "off" }, fallback, overrides]],
    ["a lower-case code", [global, fallback, { ...overrides, value: { usa: true } }]], ["ALL", [global, fallback, { ...overrides, value: { ALL: true } }]],
    ["a code of two letters", [global, fallback, { ...overrides, value: { US: true } }]], ["a value as text", [global, fallback, { ...overrides, value: { USA: "true" } }]],
    ["a non-empty list", [global, fallback, { ...overrides, value: [true] }]], ["null", [global, fallback, { ...overrides, value: null }]],
    ["a map as JSON text", [global, fallback, { ...overrides, value: '{"USA":true}' }]],
  ];
  for (const [name, settings] of cases) assert.deepEqual(plusLockSettings(settings), { status: "unreadable" }, name);
  // Rendered as a notice, not as a control showing Off.
  assert.match(page, /plusLock\.status === "unreadable" \? <p className="alert alert-error" role="status">\{t\("plusLock\.unreadable"\)\}<\/p>/);
});

test("the card's summary line says what is in effect, with the countries by name, in both languages", () => {
  const line = (locale: string, values: PlusLockValues) => {
    const t = createTranslator({ locale, messages: messages[locale], namespace: "datesAdmin.configuration.plusLock", onError: (error) => { throw error; } });
    const summary = plusLockSummary(values, locale);
    return t(summary.message, { countries: summary.countries });
  };
  const usCaGb = { CAN: true, GBR: true, USA: true };
  // Global Off: off everywhere, whatever the rows below say.
  for (const values of [{ global: false, fallback: false, overrides: usCaGb }, { global: false, fallback: true, overrides: { HUN: false } }]) {
    assert.equal(line("en", values), "Now: off everywhere (global switch Off)");
    assert.equal(line("hu", values), "Most: mindenhol ki (a globális kapcsoló Ki)");
  }
  // The owner's default: PLUS needed in the US, Canada and the UK, free everywhere else (alphabetical by name).
  assert.equal(line("en", { global: true, fallback: false, overrides: usCaGb }), "Now: PLUS needed in Canada, United Kingdom, United States; free everywhere else");
  assert.equal(line("hu", { global: true, fallback: false, overrides: usCaGb }), "Most: PLUS kell itt: Egyesült Államok, Egyesült Királyság, Kanada; mindenhol máshol ingyenes");
  // The default On with Hungary Off; an override equal to the default changes nothing and is not named.
  assert.equal(line("en", { global: true, fallback: true, overrides: { HUN: false, USA: true } }), "Now: free in Hungary; PLUS needed everywhere else");
  assert.equal(line("hu", { global: true, fallback: true, overrides: { HUN: false, USA: true } }), "Most: ingyenes itt: Magyarország; mindenhol máshol PLUS kell");
  // No exception either way.
  assert.equal(line("en", { global: true, fallback: true, overrides: { USA: true } }), "Now: PLUS needed everywhere");
  assert.equal(line("en", { global: true, fallback: false, overrides: { HUN: false } }), "Now: free everywhere (no country needs PLUS)");
  assert.equal(line("hu", { global: true, fallback: false, overrides: {} }), "Most: mindenhol ingyenes (egyetlen országban sem kell PLUS)");
  // A code the ISO table does not know is named by its code.
  assert.deepEqual(plusLockSummary({ global: true, fallback: false, overrides: { XKX: true } }, "en"), { message: "summaryNeededIn", countries: "XKX" });
  assert.match(page, /plusLockSummary\(plusLock\.values, locale\)/);
  assert.match(page, /t\(`plusLock\.\$\{plusLockSummaryNow\.message\}`, \{ countries: plusLockSummaryNow\.countries \}\)/);
});

test("the per-country editor names each listed code in the operator's language", () => {
  assert.deepEqual(plusLockOverridesListed('{\n  "USA": true,\n  "CAN": true,\n  "HUN": false\n}', "en"), [
    { code: "CAN", name: "Canada", known: true, on: true }, { code: "HUN", name: "Hungary", known: true, on: false }, { code: "USA", name: "United States", known: true, on: true }]);
  assert.deepEqual(plusLockOverridesListed('{"GBR":true}', "hu"), [{ code: "GBR", name: "Egyesült Királyság", known: true, on: true }]);
  assert.deepEqual(plusLockOverridesListed('{"XKX":true}', "en"), [{ code: "XKX", name: "XKX", known: false, on: true }]);
  assert.deepEqual(plusLockOverridesListed("{}", "en"), []);
  for (const raw of ["", "not json", '{"usa":true}', '{"USA":"true"}', "[]"]) assert.equal(plusLockOverridesListed(raw, "en"), null, raw);
  assert.match(page, /after: plusLockListed/);
});

test("a save sends each row's closed value: a switch as a boolean, the map as the JSON text of an alpha-3 -> boolean map", () => {
  for (const key of [PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS]) {
    assert.equal(plusLockSaveValue(key, "true"), true, key);
    assert.equal(plusLockSaveValue(key, "false"), false, key);
    for (const raw of ["on", "1", "", "TRUE", "{}"]) assert.equal(plusLockSaveValue(key, raw), null, `${key} ${raw}`);
  }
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
    DATES_CONSENT_VERSION_SETTING: "dates_event_suggestion_consent_version", isSupporterOfferSettingKey, supporterOfferSaveValue, isPlusLockSettingKey, plusLockSaveValue,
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

test("the production setting editor saves the three rows with the audited writer: key, closed value, expected revision, reason, request key", async () => {
  // The global switch saves exactly like the switch of the countries without their own setting.
  for (const [key, revision] of [[PLUS_LOCK_GLOBAL, 0], [PLUS_LOCK_LIVE_EVENTS, 3]] as const) {
    const on = await editorSave({ key, type: "boolean", revision }, "true");
    assert.deepEqual({ ...on.sent[0], idempotency_key: null }, { action: "dates_configuration_save", key, value: true, expected_revision: revision,
      reason: "PLUS lock for the US launch", idempotency_key: null }, key);
    assert.match(String(on.sent[0].idempotency_key), /^dates-configuration-save:[0-9a-f-]{36}$/);
    assert.deepEqual([on.problems, on.errors, on.unknown, on.saved], [[], [], [], 1], key);
    const off = await editorSave({ key, type: "boolean", revision: revision + 1 }, "false");
    assert.deepEqual([off.sent[0].value, off.sent[0].expected_revision, off.saved], [false, revision + 1, 1], key);
  }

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

test("the card's copy exists in both languages, with the owner's wording in English and the D-154d country rule in the help", () => {
  const en = messages.en.datesAdmin.configuration.plusLock;
  const hu = messages.hu.datesAdmin.configuration.plusLock;
  assert.deepEqual(Object.keys(hu), Object.keys(en));
  assert.equal(en.title, "Live and upcoming events need PLUS");
  assert.equal(en.copy, "When on, members without PLUS see only the counts of live and upcoming events, the events they host or joined, and the past 30 days. PLUS members see everything.");
  assert.equal(en.globalLabel, "Global switch");
  assert.equal(en.globalHint, "Off: nobody needs PLUS for live and upcoming events, whatever the countries below say.");
  assert.equal(en.fallbackLabel, "Countries without their own setting");
  assert.equal(en.overridesLabel, "Per country");
  assert.deepEqual([en.off, en.on, en.needed, en.free, hu.off, hu.on, hu.needed, hu.free], ["Off", "On", "PLUS needed", "Free", "Ki", "Be", "PLUS kell", "Ingyenes"]);
  for (const key of Object.keys(en)) assert.ok(typeof en[key] === "string" && typeof hu[key] === "string" && hu[key].length > 1, key);
  assert.notEqual(hu.title, en.title); assert.notEqual(hu.copy, en.copy);
  assert.match(hu.copy, /PLUS nélküli tagok/);
  // The D-154b wording (overrides reach only App Store-verified storefronts) is gone; the country rule replaces it.
  for (const locale of ["en", "hu"]) {
    const configuration = messages[locale].datesAdmin.configuration;
    const text = JSON.stringify([configuration.plusLock, configuration.runtimeHelp.groups.plusLock,
      ...PLUS_LOCK_SETTING_KEYS.map((key) => configuration.runtimeHelp.settings[key])]);
    assert.doesNotMatch(text, locale === "en" ? /storefront|App Store purchase/i : /storefront|App Store-vásárlás/i, locale);
  }
  assert.match(en.countryHelp, /current location in the app; without one, their signup location; without that, their App Store country/);
  assert.match(hu.countryHelp, /jelenlegi helyének országa; ha ilyen nincs, a regisztrációkor megadott helyé; ha az sincs, az App Store-országa/);
  assert.match(messages.en.datesAdmin.configuration.runtimeHelp.settings.dates_plus_lock_global.purpose, /default is OFF/);
  assert.match(messages.hu.datesAdmin.configuration.runtimeHelp.settings.dates_plus_lock_global.purpose, /Alapértéke KI/);
  for (const key of ["title", "copy", "countryHelp", "globalLabel", "globalHint", "fallbackLabel", "fallbackHint", "overridesLabel", "overridesHint", "overridesFieldLabel",
    "overridesFieldHelp", "on", "off", "needed", "free"]) assert.ok(page.includes(`t("plusLock.${key}")`), key);
});

test("the supporter offer is absent on released Core and requires three consistent, readable rows", () => {
  const [global, fallback, overrides] = SUPPORTER_OFFER_SETTING_KEYS;
  const row = (key: string, value: unknown) => ({ key, type: key === overrides ? "storefront_overrides" : "boolean",
    value, effective_value: value, valid: true, revision: 1 });
  const a = row(global, true), b = row(fallback, false), c = row(overrides, { CAN: true });
  assert.equal(supporterOfferSettings([row(PLUS_LOCK_GLOBAL, true)]).status, "absent");
  const ready = supporterOfferSettings([c, a, b]);
  assert.equal(ready.status, "ready");
  if (ready.status === "ready") assert.deepEqual(ready.values, { global: true, fallback: false, overrides: { CAN: true } });
  for (const bad of [null, [a], [a, b, b, c], [a, b, { ...c, valid: false }], [a, b, { ...c, type: "boolean" }],
    [a, { ...b, effective_value: true }, c], [a, b, row(overrides, { ZZZ: true })], [a, b, row(overrides, { USA: 1 })],
    [a, b, { ...c, effective_value: [] }], [{ ...a, value: "true" }, b, c], [a, b, { ...c, revision: -1 }]]) {
    assert.equal(supporterOfferSettings(bad).status, "unreadable", JSON.stringify(bad));
  }
  assert.equal(supporterOfferSettings([a, b, { ...c, value: [], effective_value: {} }]).status, "ready");
  assert.ok(page.indexOf('aria-labelledby="supporter-offer-title"') > page.indexOf('aria-labelledby="dates-plus-lock-title"'));
});

test("the supporter offer summary follows the global switch, default and effective country exceptions in both languages", () => {
  for (const [locale, expected] of [["en", ["On everywhere", "Off everywhere", "Off in 2 countries", "On in 1 country"]],
    ["hu", ["Mindenhol bekapcsolva", "Mindenhol kikapcsolva", "2 országban kikapcsolva", "1 országban bekapcsolva"]]] as const) {
    const t = createTranslator({ locale, messages: messages[locale], namespace: "datesAdmin.configuration.supporterOffer",
      onError: (error) => { throw error; } });
    const cases: PlusLockValues[] = [
      { global: true, fallback: true, overrides: { CAN: true } }, { global: false, fallback: true, overrides: { CAN: true } },
      { global: true, fallback: true, overrides: { CAN: false, USA: false, HUN: true } }, { global: true, fallback: false, overrides: { HUN: true } },
    ];
    assert.deepEqual(cases.map((values) => { const { message, count } = supporterOfferSummary(values); return t(message, { count }); }), expected);
    assert.ok(t("overridesHelp").includes("{}"));
    assert.ok(t("countryHelp").includes("4.9.0") && t("countryHelp").includes("App Store"));
  }
});

test("the supporter setting editor sends a typed, revision-fenced change and rejects invalid stored-country keys", async () => {
  const [global, fallback, overrides] = SUPPORTER_OFFER_SETTING_KEYS;
  for (const [key, type, raw, expected] of [[global, "boolean", "false", false], [fallback, "boolean", "true", true],
    [overrides, "storefront_overrides", '{"USA":false,"CAN":true}', '{"CAN":true,"USA":false}']] as const) {
    const result = await editorSave({ key, type, revision: 3 }, raw);
    assert.equal(result.sent[0].value, expected);
    assert.equal(result.sent[0].key, key);
    assert.equal(result.sent[0].expected_revision, 3);
    assert.equal(result.saved, 1);
  }
  for (const raw of ['{"USA":"false"}', '{"ZZZ":true}', '[]']) {
    const result = await editorSave({ key: overrides, type: "storefront_overrides", revision: 0 }, raw);
    assert.equal(result.sent.length, 0);
    assert.equal(result.problems.length, 1);
  }
});

test("the selected Core fixture projects to the three editable supporter rows", () => {
  // Core 49353e3b, tests/plus_supporter_offer_configuration_test.php --write.
  const source = readFileSync(new URL("./fixtures/plus_supporter_offer_configuration.json", import.meta.url), "utf8");
  const rows = JSON.parse(source);
  const projected = projectDatesAdminBody("dates_configuration", { success: true, status_code: 200, settings: rows });
  const result = supporterOfferSettings((projected as { settings: unknown }).settings);
  assert.equal(result.status, "ready");
  if (result.status === "ready") {
    assert.deepEqual(result.values, { global: true, fallback: true, overrides: { CAN: false, GBR: false } });
    assert.equal(result.overrides.revision, 3);
    assert.deepEqual(supporterOfferSummary(result.values), { message: "offIn", count: 2 });
  }
});
