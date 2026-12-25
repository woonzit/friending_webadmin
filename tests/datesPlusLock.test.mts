import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createTranslator } from "next-intl";
import { configurationInputValue, createAdminIdempotencyKey } from "../lib/datesAdmin.ts";
import { DATES_ADMIN_PLUS_LOCK_ROUTES, datesAdminPlusLockContractParams, withDatesAdminContract } from "../lib/datesAdminContract.ts";
import { projectDatesAdminBody } from "../lib/datesAdminProjection.ts";
import { datesSettingSaveReceipt } from "../lib/datesCommandReceipts.ts";
import { datesCommandOutcome } from "../lib/datesExternalAdmin.ts";
import {
  SUPPORTER_OFFER_SETTING_KEYS, isSupporterOfferSettingKey, supporterOfferListed, supporterOfferSaveValue, supporterOfferSettings, supporterOfferSummary,
  PLUS_GATES_FROM_BUILD, PLUS_LOCK_EDITABLE_KEYS, PLUS_LOCK_GLOBAL, PLUS_LOCK_LIVE_EVENTS, PLUS_LOCK_LIVE_EVENTS_OVERRIDES, PLUS_LOCK_SETTING_KEYS, PLUS_LOCK_TRIGGER_DAYS,
  PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, isPlusLockSettingKey, plusLockSettings, plusLockSummary, type CountrySwitchValues, type PlusLockAuthority, type PlusLockDays,
} from "../lib/datesPlusLock.ts";
import { isLeaderboardSettingKey } from "../lib/datesSuggestionLeaderboard.ts";
import { CODE_DEFAULT_OVERRIDES, CONFIGURATION, buildRow, dayRows, lockRows, readWith, switchRows } from "./support/plusLockRows.mts";

// "Live and upcoming events need PLUS" in AreYouIn -> Configuration: what this console reads and says
// (D-154 / D-154d / D-172; the active days: D-173, team/handoffs/areyouin-active-days-paywall.md, sections 2 to 5).
// The card and its saves: tests/datesPlusLockCard.test.mts. What the rows of these tests are: tests/support/plusLockRows.mts.
const RELEASED = JSON.parse(readFileSync(new URL("./fixtures/dates_event_intake_admin_wire/admin-configuration-released-console.json", import.meta.url), "utf8"));
const page = readFileSync(new URL("../app/(dashboard)/dates/configuration/page.tsx", import.meta.url), "utf8");
const messages = Object.fromEntries(["en", "hu"].map((locale) => [locale, JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"))]));
const authorityOf = (settings: unknown): PlusLockAuthority => { const read = plusLockSettings(settings); assert.equal(read.status, "ready"); return (read as { authority: PlusLockAuthority }).authority; };

test("lock selector 3 and active-days selector 1 go with the configuration read and save only, and only beside the intake selector", () => {
  assert.deepEqual([...DATES_ADMIN_PLUS_LOCK_ROUTES], ["dates_configuration", "dates_configuration_save"]);
  for (const action of DATES_ADMIN_PLUS_LOCK_ROUTES) {
    assert.deepEqual(datesAdminPlusLockContractParams(action), { dates_plus_lock_admin_contract_version: 3, dates_plus_free_days_admin_contract_version: 1 }, action);
    // Written last by the server: a browser value under either name does not survive.
    const sent = withDatesAdminContract(action, Object.assign(Object.create(null), { admin_email: "operator@example.test", dates_plus_lock_admin_contract_version: 1,
      dates_plus_free_days_admin_contract_version: 7 }));
    assert.deepEqual({ ...sent }, { admin_email: "operator@example.test", dates_event_intake_admin_contract_version: 1, dates_plus_lock_admin_contract_version: 3,
      dates_plus_free_days_admin_contract_version: 1, plus_supporter_offer_admin_contract_version: 1, travel_plus_gate_admin_contract_version: 1 }, action);
    // Core serves the rows only beside the intake selector: without it these ask for nothing and are not sent.
    assert.deepEqual(datesAdminPlusLockContractParams(action, null), {}, action);
    assert.deepEqual({ ...withDatesAdminContract(action, Object.assign(Object.create(null), { admin_email: "operator@example.test" }), null) }, { admin_email: "operator@example.test" });
  }
  for (const action of ["dates_activity_type_save", "dates_reason_list", "dates_external_pins", "dates_event_icons", "dates_external_event_list", "dates_configuration_saves",
    "users_list", "admin_me"]) assert.deepEqual(datesAdminPlusLockContractParams(action), {}, action);
});

test("a Core that serves none of the rows: no card, and nothing else changes; the rows never reach the generic list", () => {
  for (const body of [CONFIGURATION, RELEASED]) {
    const settings = (projectDatesAdminBody("dates_configuration", body) as { settings: unknown[] }).settings;
    assert.deepEqual(plusLockSettings(settings), { status: "absent" });
  }
  assert.deepEqual(plusLockSettings([]), { status: "absent" });
  assert.deepEqual([...PLUS_LOCK_SETTING_KEYS], ["dates_plus_lock_global", "dates_plus_lock_live_events", "dates_plus_lock_live_events_overrides", "plus_gates_from_build",
    "dates_plus_lock_trigger_days", "dates_plus_lock_trigger_days_overrides"]);
  // The page reads them out of the whole list and keeps them out of the generic list, like the leaderboard's.
  assert.match(page, /datesRuntimeSettingVisible\(setting\?\.key\) && !isLeaderboardSettingKey\(setting\?\.key\) && !isPlusLockSettingKey\(setting\?\.key\)/);
  assert.match(page, /const lock = \{ \.\.\.plusLockSettings\(configuration\.settings\), order \};\s+setPlusLock\(lock\);/);
  // The card gets that very read back when it asks for one, and stays on the page while it holds something.
  assert.match(page, /setState\("error"\);\s+return null;/); assert.match(page, /setState\("ready"\);\s+return lock;/);
  assert.match(page, /\(ready \|\| plusLockHold\) && <DatesPlusLockCard read=\{plusLock\} canManage=\{ready \? canManageConfiguration : null\} onReload=\{load\} readNow=\{readLockNow\} latestRead=\{reads\.latest\} onWritten=\{reads\.written\} onHoldChange=\{setPlusLockHold\} \/>/);
  const served = readWith(lockRows());
  assert.equal(served.length, 60);
  assert.deepEqual(served.slice(54), JSON.parse(JSON.stringify(lockRows())), "the bridge's projection keeps every field of the six rows");
  assert.equal(served.filter((row) => !isLeaderboardSettingKey(row.key) && !isPlusLockSettingKey(row.key)).length, 50);
});

test("the rows decode at Core's defaults and with stored values", () => {
  assert.deepEqual(authorityOf(readWith(lockRows())), {
    switches: { global: false, fallback: false, overrides: CODE_DEFAULT_OVERRIDES }, gateBuild: 0,
    days: { status: "ready", fallback: 10, overrides: {}, minimum: 0, maximum: 100 }, invalid: [],
    revisions: { [PLUS_LOCK_GLOBAL]: 0, [PLUS_LOCK_LIVE_EVENTS]: 0, [PLUS_LOCK_LIVE_EVENTS_OVERRIDES]: 0, [PLUS_LOCK_TRIGGER_DAYS]: 0, [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]: 0 },
  });
  // Stored, in another order of the rows: the maps' countries come back sorted, 0 is a number like another.
  const stored = authorityOf([...lockRows({ global: true, overrides: { USA: true, HUN: false }, build: 252, days: 0, countryDays: { USA: 3, HUN: 0 }, revisions: [2, 3, 5, 1, 7, 4] })].reverse());
  assert.deepEqual([stored.switches, stored.gateBuild], [{ global: true, fallback: false, overrides: { HUN: false, USA: true } }, 252]);
  assert.deepEqual(stored.days, { status: "ready", fallback: 0, overrides: { HUN: 0, USA: 3 }, minimum: 0, maximum: 100 });
  assert.deepEqual(Object.keys(stored.days.status === "ready" ? stored.days.overrides : {}), ["HUN", "USA"]);
  assert.deepEqual(PLUS_LOCK_EDITABLE_KEYS.map((key) => stored.revisions[key]), [7, 4, 5, 3, 2]);
  assert.equal(Object.hasOwn(stored.revisions, PLUS_GATES_FROM_BUILD), false, "the gate build is shown, not saved");
  // Core's empty map is `[]`: no country listed.
  assert.deepEqual(authorityOf(readWith(lockRows({ overrides: [] }))).switches.overrides, {});
});

test("an invalid stored value shows what Core says is in effect, and is named", () => {
  const rows = [...switchRows({ global: "yes", fallback: 1, overrides: { usa: 1 } }).map((row, at) => ({ ...row, valid: false, effective_value: [false, false, []][at] })),
    { ...buildRow("252"), valid: false, effective_value: 0 },
    ...dayRows("ten", "broken").map((row, at) => ({ ...row, valid: false, effective_value: [10, []][at] }))];
  const read = authorityOf(readWith(rows));
  assert.deepEqual([read.switches, read.gateBuild], [{ global: false, fallback: false, overrides: {} }, 0]);
  assert.deepEqual(read.days, { status: "ready", fallback: 10, overrides: {}, minimum: 0, maximum: 100 });
  assert.deepEqual([...read.invalid], [...PLUS_LOCK_EDITABLE_KEYS]);
  // Only the number of days is broken: only it is named, and 10 is what counts.
  const [bad, countries] = dayRows("5 days", { USA: 3 });
  const one = authorityOf(readWith([...switchRows({ global: true }), buildRow(252), { ...bad, valid: false, effective_value: 10 }, countries]));
  assert.deepEqual([[...one.invalid], one.days.status === "ready" && one.days.fallback], [[PLUS_LOCK_TRIGGER_DAYS], 10]);
  // Only the country map is broken: it counts as empty, so every country uses the default number.
  const [number, broken] = dayRows(5, { USA: "3" });
  const map = authorityOf(readWith([...switchRows({ global: true }), buildRow(252), number, { ...broken, valid: false, effective_value: [] }]));
  assert.deepEqual([[...map.invalid], map.days.status === "ready" && [map.days.fallback, map.days.overrides]], [[PLUS_LOCK_TRIGGER_DAYS_OVERRIDES], [5, {}]]);
  assert.deepEqual(plusLockSummary(map, "en").at(-1), { message: "summaryDays", days: 5, countries: [] });
});

test("switch rows this console cannot vouch for are unreadable, never Off", () => {
  const [global, fallback, overrides] = switchRows();
  const cases: Array<[string, unknown]> = [
    ["not a list", { settings: [] }], ["null", null],
    ["the global row missing (two rows, as selector 1 serves them)", [fallback, overrides]], ["the countries without a setting missing", [global, overrides]],
    ["the per-country map missing", [global, fallback]], ["the global row alone", [global]],
    ["the days without the switches", dayRows()], ["the build without the switches", [buildRow(252)]],
    ["a duplicate global row", [global, fallback, overrides, global]], ["a duplicate map", [global, fallback, overrides, overrides]],
    ["the global row typed enum", [{ ...global, type: "enum" }, fallback, overrides]], ["the map typed boolean", [global, fallback, { ...overrides, type: "boolean" }]],
    ["a negative revision", [{ ...global, revision: -1 }, fallback, overrides]], ["a revision as text", [global, fallback, { ...overrides, revision: "1" }]],
    ["valid not a boolean", [{ ...global, valid: 1 }, fallback, overrides]], ["a global switch as text", [{ ...global, value: "true" }, fallback, overrides]],
    ["a global switch as null", [{ ...global, value: null }, fallback, overrides]], ["a fallback as a number", [global, { ...fallback, value: 1 }, overrides]],
    ["an invalid global switch without a boolean effective value", [{ ...global, valid: false, effective_value: "off" }, fallback, overrides]],
    ["a lower-case code", [global, fallback, { ...overrides, value: { usa: true } }]], ["ALL", [global, fallback, { ...overrides, value: { ALL: true } }]],
    ["a value as text", [global, fallback, { ...overrides, value: { USA: "true" } }]], ["a non-empty list", [global, fallback, { ...overrides, value: [true] }]],
    ["a map as JSON text", [global, fallback, { ...overrides, value: '{"USA":true}' }]],
  ];
  for (const [name, settings] of cases) assert.deepEqual(plusLockSettings(settings), { status: "unreadable" }, name);
});

test("active days that are not served or not readable leave the switches as they are", () => {
  const switches = switchRows({ global: true }), build = buildRow(252), [number, countries] = dayRows(10, { USA: 3 });
  const days = (rows: unknown[]) => { const read = authorityOf([...switches, build, ...rows]); assert.equal(read.switches.global, true); assert.equal(read.gateBuild, 252);
    assert.equal(Object.keys(read.revisions).length, read.days.status === "ready" ? 5 : 3); return read.days.status; };
  assert.equal(days([]), "absent", "a Core from before the active days, or rolled back to it");
  assert.equal(days([number, countries]), "ready");
  for (const [name, rows] of [["the number alone", [number]], ["the countries alone", [countries]], ["the number twice", [number, number]], ["three rows", [number, countries, countries]],
    ["the number typed boolean", [{ ...number, type: "boolean" }, countries]], ["the map typed storefront_overrides", [number, { ...countries, type: "storefront_overrides" }]],
    ["a number as text", [{ ...number, value: "10" }, countries]], ["a fraction", [{ ...number, value: 1.5 }, countries]], ["a negative number", [{ ...number, value: -1 }, countries]],
    ["null", [{ ...number, value: null }, countries]], ["no bounds", [{ ...number, minimum: null, maximum: null }, countries]], ["bounds upside down", [{ ...number, minimum: 5, maximum: 4 }, countries]],
    ["a switch map", [number, { ...countries, value: { USA: true } }]], ["a country's number as text", [number, { ...countries, value: { USA: "3" } }]],
    ["a lower-case code", [number, { ...countries, value: { usa: 3 } }]], ["a list", [number, { ...countries, value: [3] }]], ["no revision", [{ ...number, revision: null }, countries]],
    ["an invalid number without one in effect", [{ ...number, valid: false, effective_value: null }, countries]]] as const) assert.equal(days([...rows]), "unreadable", name);
});

test("the gate build is known only from one readable row", () => {
  const read = (rows: unknown[]) => authorityOf([...switchRows({ global: true }), ...rows, ...dayRows()]).gateBuild;
  assert.equal(read([buildRow(252)]), 252);
  assert.equal(read([buildRow(0)]), 0);
  assert.equal(read([{ ...buildRow("x"), valid: false, effective_value: 0 }]), 0, "Core applies no rule for a stored value it cannot use");
  for (const rows of [[], [buildRow(252), buildRow(252)], [buildRow("252")], [buildRow(-1)], [{ ...buildRow(252), type: "string" }], [{ ...buildRow(252), valid: "yes" }]]) assert.equal(read(rows), null, JSON.stringify(rows));
});

const READY = (fallback: number, overrides: Record<string, number> = {}): PlusLockDays => ({ status: "ready", fallback, overrides, minimum: 0, maximum: 100 });
const usCaGb = { CAN: true, GBR: true, USA: true };

test("the summary says what is in effect: every country from the gate build, the country rows before it, and the active days", () => {
  const lines = (switches: CountrySwitchValues, gateBuild: number | null, days: PlusLockDays, locale = "en") => plusLockSummary({ switches, gateBuild, days }, locale);
  // Global Off: off everywhere, whatever the build, the rows and the days say.
  assert.deepEqual(lines({ global: false, fallback: true, overrides: usCaGb }, 252, READY(10)), [{ message: "summaryOff" }]);
  // Live since D-172: from build 252 every country; before it Canada, the United Kingdom and the United States (alphabetical by name).
  assert.deepEqual(lines({ global: true, fallback: false, overrides: { ...usCaGb, HUN: false } }, 252, READY(10, { USA: 3, CAN: 10, HUN: 0 })), [
    { message: "summaryGate", build: 252 },
    { message: "summaryNeededIn", builds: { before: 252 }, countries: "Canada, United Kingdom, United States" },
    { message: "summaryDays", days: 10, countries: [{ name: "Hungary", days: 0 }, { name: "United States", days: 3 }] },
  ]);
  // No country needs PLUS on older builds: with a build rule the days still matter, without one nobody meets the lock.
  assert.deepEqual(lines({ global: true, fallback: false, overrides: {} }, 252, READY(10)).map((line) => line.message), ["summaryGate", "summaryNowhere", "summaryDays"]);
  assert.deepEqual(lines({ global: true, fallback: false, overrides: { HUN: false } }, 0, READY(10)), [{ message: "summaryNowhere", builds: "all", countries: "" }]);
  // Without a build rule there is one line about the countries, and it is about every build.
  assert.deepEqual(lines({ global: true, fallback: true, overrides: { HUN: false, USA: true } }, 0, READY(5), "hu"), [
    { message: "summaryFreeIn", builds: "all", countries: "Magyarország" }, { message: "summaryDays", days: 5, countries: [] }]);
  // Core did not say the gate build: the line does not claim to be about every build.
  assert.deepEqual(lines({ global: true, fallback: true, overrides: {} }, null, READY(10)).map((line) => [line.message, "builds" in line ? line.builds : undefined]),
    [["summaryEverywhere", null], ["summaryDays", undefined]]);
  // Days that are not served or not readable are not spoken of.
  for (const status of ["absent", "unreadable"] as const) assert.deepEqual(lines({ global: true, fallback: true, overrides: {} }, 252, { status }).map((line) => line.message), ["summaryGate", "summaryEverywhere"]);
  // A code the ISO table does not know is named by its code.
  assert.deepEqual(lines({ global: true, fallback: false, overrides: { XKX: true } }, 0, { status: "absent" }), [{ message: "summaryNeededIn", builds: "all", countries: "XKX" }]);
});

test("the supporter offer's per-country text names each listed code in the operator's language", () => {
  assert.deepEqual(supporterOfferListed('{\n  "USA": true,\n  "CAN": true,\n  "HUN": false\n}', "en"), [
    { code: "CAN", name: "Canada", known: true, on: true }, { code: "HUN", name: "Hungary", known: true, on: false }, { code: "USA", name: "United States", known: true, on: true }]);
  assert.deepEqual(supporterOfferListed('{"GBR":true}', "hu"), [{ code: "GBR", name: "Egyesült Királyság", known: true, on: true }]);
  assert.deepEqual(supporterOfferListed('{"XKX":true}', "en"), [{ code: "XKX", name: "XKX", known: false, on: true }]);
  assert.deepEqual(supporterOfferListed("{}", "en"), []);
  for (const raw of ["", "not json", '{"usa":true}', '{"USA":"true"}', "[]"]) assert.equal(supporterOfferListed(raw, "en"), null, raw);
});

/** Every text of a message tree with its key path. */
const texts = (tree: unknown, path = ""): Array<[string, string]> => typeof tree === "string" ? [[path, tree]]
  : Object.entries(tree as Record<string, unknown>).flatMap(([key, value]) => texts(value, path ? `${path}.${key}` : key));

test("the copy is true for the active days, exists in both languages, and keeps the Hungarian number rule", () => {
  const en = messages.en.datesAdmin.configuration, hu = messages.hu.datesAdmin.configuration;
  assert.deepEqual(texts(hu.plusLock).map(([key]) => key), texts(en.plusLock).map(([key]) => key));
  assert.equal(en.plusLock.title, "Live and upcoming events need PLUS");
  assert.deepEqual(["off", "on", "needed", "free"].map((key) => [en.plusLock[key], hu.plusLock[key]]), [["Off", "Ki"], ["On", "Be"], ["PLUS needed", "PLUS kell"], ["Free", "Ingyenes"]]);
  for (const [locale, configuration] of [["en", en], ["hu", hu]] as const) {
    const help = Object.fromEntries(PLUS_LOCK_SETTING_KEYS.map((key) => [key, configuration.runtimeHelp.settings[key]]));
    for (const key of PLUS_LOCK_SETTING_KEYS) for (const field of ["title", "purpose", "effect", "caution"]) assert.ok(help[key][field].length > 3, `${locale}.${key}.${field}`);
    const all = texts([configuration.plusLock, configuration.runtimeHelp.groups.plusLock, help]);
    for (const [path, text] of all) {
      // The App Store country only stands in for a location (D-154d); the console's word for the map is "country".
      assert.doesNotMatch(text, /storefront|App Store purchase|App Store-vásárlás/i, `${locale}.${path}`);
      if (locale === "hu") {
        assert.doesNotMatch(text, /(^|[^\p{L}])(a|az) \{(days|build|minimum|maximum|min)[},]/iu, `an article before a number: ${path}`);
        assert.doesNotMatch(text, /\{(days|build|minimum|maximum|min)\}[-\p{L}]/u, `a suffix on a number: ${path}`);
      }
      // D-172: with a gate build no text may promise that a country set to free is free everywhere.
      assert.doesNotMatch(text, /^Now: PLUS needed in|^Most: PLUS kell itt/, path);
    }
  }
  // What the card has to say (section 5): which day counts, that the last one stays open, what 0 means, whose time zone, the whole history.
  const [day, source, last, zero, zone, history, change] = ["day", "source", "last", "zero", "zone", "history", "change"].map((key) => [en.plusLock.daysHelp[key], hu.plusLock.daysHelp[key]]);
  // R7: which way of opening an event counts, and that the older builds do not say it.
  assert.match(source[0], /newer app builds: only events opened from AreYouIn or from the events row on People count.+Older builds don't report it, so there any event opened on a day when a list was served counts\. That is an approximation\./);
  assert.match(source[1], /újabb alkalmazásbuildeken.+csak az AreYouIn felületéről vagy a People eseménysorából.+régebbi buildek ezt nem közlik.+Ez csak közelítés\./);
  // A higher number reopens nothing for a member who has that many days already.
  assert.match(change[0], /higher one opens the events again only for members who had fewer active days before today than the new number/); assert.match(change[1], /csak azoknál a tagoknál nyílnak meg újra, akiknek a mai nap előtt az új számnál kevesebb aktív napjuk volt/);
  assert.equal(en.plusLock.fallbackHint, "Applies to every country without its own value, and to members whose country is not known.");
  assert.match(hu.plusLock.fallbackHint, /amelynek nincs saját értéke, és azokra a tagokra, akiknek az országa nem ismert/);
  // The help dialog says the same of the setting.
  const runtime = [en, hu].map((configuration) => configuration.runtimeHelp.settings[PLUS_LOCK_TRIGGER_DAYS]);
  assert.match(runtime[0].purpose, /only events opened from AreYouIn or from the events row on People count; on older builds, any event opened on a day when a list was served \(an approximation\)/); assert.match(runtime[1].purpose, /ez csak közelítés/);
  assert.match(runtime[0].caution, /only for members who had fewer active days before today/); assert.match(runtime[1].caution, /az új számnál kevesebb aktív napjuk volt/);
  assert.match(runtime[0].effect, /time zone Core has stored from the member's device/); assert.match(runtime[1].effect, /amelyet a Core a tag eszközétől eltárolt/);
  assert.match(day[0], /got an AreYouIn list and opened an upcoming or ongoing event that no member hosts/); assert.match(day[1], /AreYouIn-listát kapott, és megnyitott egy közelgő vagy éppen zajló eseményt, amelyet nem tag szervez/);
  assert.match(last[0], /stays open to its end/); assert.match(last[1], /a végéig nyitva marad/);
  assert.match(zero[0], /^0 means the paywall at once/); assert.match(zero[1], /^0 esetén a fizetési képernyő azonnal/);
  assert.match(zone[0], /time zone Core has stored from the member's device/); assert.match(zone[1], /időzóna adja meg, amelyet a Core a tag eszközétől eltárolt/);
  assert.match(history[0], /whole recorded history, including days as a PLUS member/); assert.match(history[1], /teljes rögzített előzményt.+amikor a tag PLUS-tag volt/);
  assert.match(en.plusLock.countryHelp, /current location in the app; without one, their signup location; without that, their App Store country/);
  assert.match(hu.plusLock.countryHelp, /jelenlegi helyének országa; ha ilyen nincs, a regisztrációkor megadott helyé; ha az sincs, az App Store-országa/);
  assert.match(en.runtimeHelp.settings.dates_plus_lock_global.purpose, /default is OFF/); assert.match(hu.runtimeHelp.settings.dates_plus_lock_global.purpose, /Alapértéke KI/);
  // The Hungarian plural picks the "at once" wording for 0 only.
  const t = createTranslator({ locale: "hu", messages: messages.hu, namespace: "datesAdmin.configuration.plusLock", onError: (error) => { throw error; } });
  assert.deepEqual([0, 1, 10].map((days) => t("summaryDays", { days })), ["0 (azonnal)", "1", "10"].map((value) => `Aktív napok a fizetési képernyő előtt: ${value}.`));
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
  const context: any = { exports: {}, editable: true, reason: "Supporter offer in Canada", busy: false, value, items: [], setting,
    DATES_AI_MODEL_SETTING_KEYS: [], datesModelIdValid: () => true, datesStringListProblem: () => null, configurationInputValue,
    DATES_CONSENT_VERSION_SETTING: "dates_event_suggestion_consent_version", isSupporterOfferSettingKey, supporterOfferSaveValue,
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
  assert.ok(page.indexOf('aria-labelledby="supporter-offer-title"') > page.indexOf("<DatesPlusLockCard "));
});

test("the supporter offer summary follows the global switch, default and effective country exceptions in both languages", () => {
  for (const [locale, expected] of [["en", ["On everywhere", "Off everywhere", "Off in 2 countries", "On in 1 country"]],
    ["hu", ["Mindenhol bekapcsolva", "Mindenhol kikapcsolva", "2 országban kikapcsolva", "1 országban bekapcsolva"]]] as const) {
    const t = createTranslator({ locale, messages: messages[locale], namespace: "datesAdmin.configuration.supporterOffer",
      onError: (error) => { throw error; } });
    const cases: CountrySwitchValues[] = [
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
