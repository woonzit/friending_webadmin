import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { projectDatesAdminBody } from "../lib/datesAdminProjection.ts";
import { PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, plusLockSettings, plusLockSummary, type PlusLockAuthority } from "../lib/datesPlusLock.ts";
import {
  PLUS_LOCK_EDITOR_INITIAL, plusLockEditorReducer, plusLockSaveQueue, plusLockVerdict, type PlusLockCommand, type PlusLockEditorAction, type PlusLockEditorState,
} from "../lib/datesPlusLockEditor.ts";
import { readWith } from "./support/plusLockRows.mts";

// Core's genuine console bodies of the active days before the paywall (D-173, T-993), read by the production bridge
// projection, the lock's reader and its editor. No Core process.
/** THE PIN (docs/WIRE_CORPUS_PINNING.md, "Active days console corpus", with the re-vendoring step). */
const PIN = {
  core: "c8c6fae16d3f548f62f8c1cd0d4620b4b65bcdae",
  source_commit: "89ea1b412d6da40b26faccd83bd804b5df60a2cb",
  generator: "1dad2a479ff00e770610139d98007b8c071cd2cd4b5dbc076363a2646f1aff4b",
  manifest: "fffddc523a896c0658de32b624a0076da20661cc3b432e589f66c11f2ad6d480",
  configuration: "0bb3b1925f2ecbc124d6c5959761d03d9ee3c154ebdbbecc271964dfd3e456e1",
};
const DIRECTORY = new URL("./fixtures/dates_active_days_wire/", import.meta.url), ROWS = new URL("./fixtures/dates_plus_free_days_configuration.json", import.meta.url);
const sha256 = (value: Buffer) => createHash("sha256").update(value).digest("hex");
const body = (name: string) => JSON.parse(readFileSync(new URL(`console-${name}.json`, DIRECTORY), "utf8")) as Record<string, any>;
/** An answer of `dates_configuration_save` as the browser gets it. */
const answer = (name: string) => projectDatesAdminBody("dates_configuration_save", body(`save-${name}`));
/** The two rows at Core's defaults, with a stored 0 and one country, and with stored values Core cannot use. */
const DAY_ROWS = JSON.parse(readFileSync(ROWS, "utf8")) as Record<"default" | "saved" | "malformed", unknown[]>;
const SWITCHES = (body("configuration-read").settings as unknown[]).slice(0, 4);
const authorityOf = (rows: unknown[]): PlusLockAuthority => {
  const read = plusLockSettings(readWith(rows));
  assert.equal(read.status, "ready");
  return (read as { authority: PlusLockAuthority }).authority;
};
const command = (key: PlusLockCommand["key"], value: PlusLockCommand["value"], expected_revision: number): PlusLockCommand => ({ key, value, expected_revision, reason: "Free active days test", idempotency_key: "active-days-wire-0001" });

test("the pinned bodies are Core's, byte for byte, and every console body of its corpus is here", () => {
  const source = readFileSync(new URL("manifest.json", DIRECTORY)), manifest = JSON.parse(source.toString("utf8"));
  assert.equal(sha256(source), PIN.manifest); assert.equal(sha256(readFileSync(ROWS)), PIN.configuration);
  assert.deepEqual([manifest.contract, manifest.source_commit, manifest.generator_sha256], ["dates-active-days-v1", PIN.source_commit, PIN.generator]);
  assert.match(PIN.core, /^[a-f0-9]{40}$/);
  // Its member bodies are the app's to read and are not copied.
  const listed = (manifest.fixtures as Array<{ file: string; sha256: string }>).filter(({ file }) => file.startsWith("console-"));
  assert.deepEqual(readdirSync(DIRECTORY).sort(), [...listed.map(({ file }) => file), "manifest.json"].sort());
  for (const { file, sha256: digest } of listed) assert.equal(sha256(readFileSync(new URL(file, DIRECTORY))), digest, file);
});

test("the genuine read: 0 is a number of days, and each country's own number is there", () => {
  const read = authorityOf(body("configuration-read").settings);
  assert.deepEqual(read, { switches: { global: true, fallback: true, overrides: { CAN: true, GBR: true, USA: true } }, gateBuild: 0, invalid: [],
    days: { status: "ready", fallback: 0, overrides: { HUN: 5, USA: 3 }, minimum: 0, maximum: 100 },
    revisions: { dates_plus_lock_global: 1, dates_plus_lock_live_events: 1, dates_plus_lock_live_events_overrides: 0, [PLUS_LOCK_TRIGGER_DAYS]: 1, [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]: 1 } });
  assert.deepEqual(plusLockSummary(read, "en").at(-1), { message: "summaryDays", days: 0, countries: [{ name: "Hungary", days: 5 }, { name: "United States", days: 3 }] });
});

test("the genuine rows at Core's defaults, saved and damaged: a damaged number is the default, a damaged map lists no country", () => {
  const days = (rows: unknown[]) => { const { days, invalid, revisions } = authorityOf([...SWITCHES, ...rows]); return [days, invalid, revisions[PLUS_LOCK_TRIGGER_DAYS], revisions[PLUS_LOCK_TRIGGER_DAYS_OVERRIDES]]; };
  const ready = (fallback: number, overrides: Record<string, number>) => ({ status: "ready", fallback, overrides, minimum: 0, maximum: 100 });
  assert.deepEqual(days(DAY_ROWS.default), [ready(10, {}), [], 0, 0]);
  assert.deepEqual(days(DAY_ROWS.saved), [ready(0, { USA: 3 }), [], 4, 2]);
  assert.deepEqual(days(DAY_ROWS.malformed), [ready(10, {}), [PLUS_LOCK_TRIGGER_DAYS, PLUS_LOCK_TRIGGER_DAYS_OVERRIDES], 4, 2]);
  // A damaged map beside a good number: every country uses the general number.
  assert.deepEqual(days([DAY_ROWS.saved[0], DAY_ROWS.malformed[1]]), [ready(0, {}), [PLUS_LOCK_TRIGGER_DAYS_OVERRIDES], 4, 2]);
});

test("a save from the genuine default rows is answered by the genuine receipts and ends at the genuine read", () => {
  const reduce = (state: PlusLockEditorState, ...actions: PlusLockEditorAction[]) => actions.reduce(plusLockEditorReducer, state), known = new Set(["CAN", "GBR", "HUN", "USA"]);
  const save = (state: PlusLockEditorState) => plusLockSaveQueue(state, true, known, () => "active-days-wire-0001");
  let state = reduce(PLUS_LOCK_EDITOR_INITIAL, { type: "authority", authority: authorityOf([...SWITCHES, ...DAY_ROWS.default]), force: false });
  // The map first: with a general 0 the two countries' numbers would otherwise follow a step in which they had none.
  state = reduce(state, { type: "edited", draft: { ...state.draft!, days: "0", rows: [...state.draft!.rows.filter((row) => row.country !== "USA"), { ...state.draft!.rows.find((row) => row.country === "USA")!, days: "3" },
    { id: "new", country: "HUN", lock: "default", days: "5" }] } }, { type: "reason", value: "Free active days test" });
  const queue = save(state);
  assert.deepEqual(queue.map(({ key, value, expected_revision }) => [key, value, expected_revision]), [[PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"HUN":5,"USA":3}', 0], [PLUS_LOCK_TRIGGER_DAYS, 0, 0]]);
  state = reduce(state, { type: "saveStarted", queue }, { type: "commandAnswered", response: answer("overrides") }, { type: "commandAnswered", response: answer("days") });
  assert.deepEqual(state.outcome, { kind: "saved" }); assert.deepEqual(state.authority, authorityOf(body("configuration-read").settings));
});

test("the genuine answers: a receipt or its replay settles exactly the value it names, a refusal says that nothing was written", () => {
  const zero = command(PLUS_LOCK_TRIGGER_DAYS, 0, 0), map = command(PLUS_LOCK_TRIGGER_DAYS_OVERRIDES, '{"HUN":5,"USA":3}', 0);
  assert.equal(plusLockVerdict(answer("days"), zero, false).kind, "success"); assert.equal(plusLockVerdict(answer("days-replay"), zero, true).kind, "success");
  assert.equal(plusLockVerdict(answer("overrides"), map, false).kind, "success");
  // The same receipts against another value of the same row.
  for (const [name, other] of [["days", { ...zero, value: 5 }], ["days-replay", { ...zero, value: 5 }], ["overrides", { ...map, value: '{"HUN":5}' }], ["overrides", { ...map, value: "{}" }]] as const)
    assert.equal(plusLockVerdict(answer(name), other, false).kind, "uncertain", `${name} ${other.value}`);
  for (const [name, error, sent] of [["days-invalid-denied", "dates-configuration-value-invalid", { ...zero, value: 101 }], ["overrides-invalid-denied", "dates-configuration-value-invalid", map],
    ["stale-denied", "dates-admin-stale-revision", { ...zero, value: 5 }],
    // What a request without the active-days selector gets: the bridge always sends it.
    ["released-console-denied", "dates-configuration-key-invalid", { ...zero, value: 5 }]] as const)
    assert.deepEqual(plusLockVerdict(answer(name), sent, false), { kind: "refused", error }, name);
});
