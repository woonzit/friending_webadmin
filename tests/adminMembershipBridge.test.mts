import * as diditAttempts from "../lib/diditAttempts.ts";
import { parseUniqueJson } from "../lib/uniqueJson.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as actions from "../lib/adminActions.ts";
import { ADMIN_MEMBERSHIP_UNCONFIRMED, classifyAdminMembership } from "../lib/adminMembership.ts";
import { adminBridgeCoreTransportError } from "../lib/adminBridge.ts";
import { webadminErrorEnvelope } from "../lib/webadminEnvelope.ts";
import { normalizeDatesResearchProxyBody, datesResearchProxyCapabilityAuthorized } from "../lib/datesResearchProxy.ts";
import { isDatesAdminRoute, projectDatesAdminResponse } from "../lib/datesAdminProjection.ts";
import { prepareResearchCommand, runResearchCommand } from "../lib/datesResearchConsole.ts";
import { GENUINE_AREA, researchFixture } from "./support/datesResearchCorpus.ts";
import { isTrustedAdminRequest } from "../lib/requestGuard.ts";
import { withDatesAdminContract } from "../lib/datesAdminContract.ts";
import { MEMBERSHIP_CASES, MEMBERSHIP_EMAIL, MEMBERSHIP_MEMBER, type MembershipCase } from "./support/adminMembershipCases.mts";
import { readBoundedText } from "../lib/boundedStream.ts";
import { requestBody } from "./support/requestBody.mts";

// Actual production POST function; controlled session/Core/Next adapters.
// DERIVED handler execution, not mounted Next or authenticated provider proof.
const source = readFileSync(new URL("../app/api/admin/[action]/route.ts", import.meta.url), "utf8");
const tree = ts.createSourceFile("route.ts", source, ts.ScriptTarget.Latest, true);
const code = ts.transpileModule(tree.statements.filter((node) => !ts.isImportDeclaration(node)).map((node) => node.getText(tree)).join("\n"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;

async function bridge(answer: MembershipCase, action: string, config: { guest?: boolean; sessionThrows?: boolean; throws?: boolean; finalMe?: MembershipCase; abandonBody?: boolean; research?: boolean; body?: unknown; featureAnswer?: { status: number; data: unknown; abandoned?: boolean } } = {}) {
  const controller = new AbortController(), forwarded: string[] = [], checks: unknown[] = [];
  let bodyReads = 0;
  const context: any = { exports: {}, Buffer, JSON, readBoundedText, ...actions, ...diditAttempts, parseUniqueJson, ADMIN_MEMBERSHIP_UNCONFIRMED, classifyAdminMembership,
    adminBridgeCoreTransportError, webadminErrorEnvelope, isTrustedAdminRequest, withDatesAdminContract,
    ADMIN_GRANTED_VERIFICATION_CONTRACT_READY: true,
    readAdminSession: async () => { if (config.sessionThrows) throw new Error("DERIVED cookie read failure"); return config.guest ? null : { email: MEMBERSHIP_EMAIL }; },
    coreCall: async (name: string, payload: Record<string, unknown>, timeout: number, options: unknown) => {
      assert.equal(payload.admin_email, MEMBERSHIP_EMAIL);
      if (name === "admin_me") {
        checks.push(options);
        assert.equal((options as { signal: AbortSignal }).signal, controller.signal);
        assert.equal((options as { membershipCheck: boolean }).membershipCheck, true);
        if (config.throws) throw new Error("DERIVED service setup failure");
        const value = checks.length > 1 && config.finalMe ? config.finalMe : answer;
        if (value.abandoned) controller.abort();
        return { status: value.status, data: value.data };
      }
      forwarded.push(name); if (config.featureAnswer?.abandoned) controller.abort();
      return config.featureAnswer ?? { status: 200, data: { success: true, protected_value: "derived protected result" } };
    },
    mergeCoreParams: (input: Record<string, unknown>, owned: Record<string, unknown>) => ({ ...input, ...owned }),
    datesAvailabilityWriteIsRetired: () => false, isDatesAdminRoute: config.research ? isDatesAdminRoute : () => false,
    ...(config.research ? { normalizeDatesResearchProxyBody, datesResearchProxyCapabilityAuthorized, projectDatesAdminResponse } : {}),
    NextResponse: { json: (value: unknown, options: ResponseInit) => new Response(JSON.stringify(value), options) },
  };
  for (const node of tree.statements) {
    if (!ts.isImportDeclaration(node) || !node.importClause?.namedBindings || !ts.isNamedImports(node.importClause.namedBindings)) continue;
    for (const item of node.importClause.namedBindings.elements) {
      const name = item.name.text;
      if (context[name] !== undefined || name === "NextRequest") continue;
      assert.match(name, /^(normalize[A-Za-z]+|[A-Za-z]+(?:Authorized|RetryAuthorized)|projectDatesAdminResponse)$/);
      context[name] = () => undefined;
    }
  }
  vm.runInNewContext(code, context);
  const headers = new Headers({ origin: "https://admin.example.test", host: "admin.example.test", "sec-fetch-site": "same-origin", "x-friending-admin-request": "1" });
  const { body } = requestBody(JSON.stringify(config.body ?? {}), { onRead: () => { bodyReads++; if (config.abandonBody) controller.abort(); } });
  const response = await context.exports.POST({ headers, signal: controller.signal, body }, { params: Promise.resolve({ action }) }) as Response;
  return { status: response.status, body: await response.json(), headers: response.headers, checks, forwarded, bodyReads };
}

for (const answer of MEMBERSHIP_CASES) for (const action of ["overview", "set_settings"]) {
  test(`DERIVED action gate / ${action}: ${answer.name}`, async () => {
    const result = await bridge(answer, action);
    const viewerWrite = answer.kind === "confirmed" && (answer.data as { role: string }).role === "viewer" && action === "set_settings";
    const expected = answer.kind === "unconfirmed" ? 503 : answer.kind === "revoked" ? 401 : viewerWrite ? 403 : 200;
    assert.equal(result.status, expected); assert.equal(result.headers.get("cache-control"), "no-store");
    assert.equal(result.checks.length, 1, "confirmation is fresh on this request");
    assert.deepEqual(result.forwarded, expected === 200 ? [action] : []);
    if (expected !== 200) assert.equal(result.body.protected_value, undefined);
    if (expected === 503) { assert.equal(result.body.error, ADMIN_MEMBERSHIP_UNCONFIRMED); assert.equal(result.bodyReads, 0); }
    if (expected === 401) assert.equal(result.body.error, "auth-required");
  });
}
test("DERIVED action gate: a local non-session never reaches Core", async () => {
  const result = await bridge(MEMBERSHIP_CASES[0], "set_settings", { guest: true });
  assert.equal(result.status, 401); assert.equal(result.checks.length, 0); assert.deepEqual(result.forwarded, []);
});
test("DERIVED action gate: service setup failure is unconfirmed and accepts no action", async () => {
  const result = await bridge(MEMBERSHIP_CASES[0], "set_settings", { throws: true });
  assert.equal(result.status, 503); assert.deepEqual(result.forwarded, []);
});
test("DERIVED action gate: a local session-read exception is unconfirmed, not signed out, and sends nothing", async () => {
  const result = await bridge(MEMBERSHIP_CASES[0], "set_settings", { sessionThrows: true });
  assert.equal(result.status, 503); assert.equal(result.body.error, ADMIN_MEMBERSHIP_UNCONFIRMED);
  assert.equal(result.checks.length, 0); assert.equal(result.bodyReads, 0); assert.deepEqual(result.forwarded, []);
});
test("DERIVED action gate: a slow request body abandoned after membership does not forward a write", async () => {
  const result = await bridge(MEMBERSHIP_CASES[0], "set_settings", { abandonBody: true });
  assert.equal(result.status, 503); assert.deepEqual(result.forwarded, []);
});
// A browser `admin_me` is answered by the proxy's own membership check: one Core call, never a second one, and
// the same status and body for every outcome as when the proxy forwarded the question again (the forward asked
// Core exactly the same thing: `admin_email` and nothing else). scan/server-admin-me-parity.txt ran the route of
// main 47a3aec against this one over these cases.
for (const answer of MEMBERSHIP_CASES) test(`DERIVED browser admin_me / ${answer.name}: one Core call, answered as before`, async () => {
  // Were Core asked again, it would now say "revoked": the reply must still be the one check's answer.
  const result = await bridge(answer, "admin_me", { finalMe: MEMBERSHIP_CASES.find((row) => row.name === "revoked") });
  assert.equal(result.checks.length, 1, "exactly one Core call"); assert.deepEqual(result.forwarded, []);
  assert.equal(result.headers.get("cache-control"), "no-store");
  if (answer.kind === "confirmed") {
    assert.equal(result.status, 200); assert.deepEqual(result.body, answer.data, "Core's confirmed answer, whole and unchanged");
    assert.equal(result.bodyReads, 1, "the body is still read, after the check");
  } else {
    const [status, error] = answer.kind === "revoked" ? [401, "auth-required"] : [503, ADMIN_MEMBERSHIP_UNCONFIRMED];
    assert.equal(result.status, status); assert.deepEqual(result.body, { success: false, status_code: status, error });
    assert.equal(result.bodyReads, 0, "a refusal reads nothing of the body");
  }
});
test("DERIVED browser admin_me: a Core call that throws, a session read that throws and a guest are classified as before", async () => {
  const thrown = await bridge(MEMBERSHIP_CASES[0], "admin_me", { throws: true });
  assert.equal(thrown.status, 503); assert.deepEqual(thrown.body, { success: false, status_code: 503, error: ADMIN_MEMBERSHIP_UNCONFIRMED }); assert.equal(thrown.checks.length, 1);
  const session = await bridge(MEMBERSHIP_CASES[0], "admin_me", { sessionThrows: true });
  assert.equal(session.status, 503); assert.equal(session.body.error, ADMIN_MEMBERSHIP_UNCONFIRMED); assert.equal(session.checks.length, 0);
  const guest = await bridge(MEMBERSHIP_CASES[0], "admin_me", { guest: true });
  assert.equal(guest.status, 401); assert.equal(guest.body.error, "auth-required"); assert.equal(guest.checks.length, 0);
});
test("DERIVED browser admin_me: the body asks for nothing; a field is refused, not ignored, and an abandoned read answers nothing", async () => {
  for (const body of [{ extra: 1 }, { admin_email: "other@example.test" }, { __proto__: null, contract_version: 1 }]) {
    const result = await bridge(MEMBERSHIP_CASES[0], "admin_me", { body });
    assert.equal(result.status, 400); assert.deepEqual(result.body, { success: false, status_code: 400, error: "invalid-input" });
    assert.equal(result.checks.length, 1); assert.deepEqual(result.forwarded, []);
  }
  const abandoned = await bridge(MEMBERSHIP_CASES[0], "admin_me", { abandonBody: true });
  assert.equal(abandoned.status, 503); assert.equal(abandoned.body.email, undefined); assert.equal(abandoned.checks.length, 1);
});
test("DERIVED action gate: only a complete definite revocation after forwarding can force login; unknown 401s stay errors", async () => {
  for (const answer of MEMBERSHIP_CASES.filter((row) => row.status === 401 || row.kind === "revoked")) {
    const result = await bridge(MEMBERSHIP_CASES[0], "set_settings", { featureAnswer: answer });
    assert.equal(result.status, answer.abandoned ? 504 : answer.kind === "revoked" ? 401 : 502, answer.name);
    assert.deepEqual(result.forwarded, ["set_settings"], "the already forwarded write is never represented as a pre-forward refusal");
    assert.equal(result.body.error, answer.abandoned ? "core-timeout" : answer.kind === "revoked" ? "auth-required" : "invalid-core-response");
  }
});
test("DERIVED action gate: an abandoned late feature answer never returns protected data or claims that no action was forwarded", async () => {
  const result = await bridge(MEMBERSHIP_CASES[0], "set_settings", { featureAnswer: { status: 200, data: { success: true, protected_value: "derived" }, abandoned: true } });
  assert.equal(result.status, 504); assert.equal(result.body.error, "core-timeout"); assert.equal(result.body.protected_value, undefined);
  assert.deepEqual(result.forwarded, ["set_settings"]);
});
for (const status of [500, 503]) for (const action of ["overview", "set_settings"]) {
  test(`DERIVED generic post-forward ${action} / HTTP ${status}: even a complete success body is an unknown outcome`, async () => {
    for (const data of [{ ...MEMBERSHIP_MEMBER, protected_value: "DERIVED must not escape" }, { success: true, data: { count: 2 } },
      { ...MEMBERSHIP_MEMBER, success: false, status_code: 403, error: "admin-revoked" }, { success: false, error: "storage-failed" }, null]) {
      const result = await bridge(MEMBERSHIP_CASES[0], action, { featureAnswer: { status, data } });
      assert.equal(result.status, 502); assert.deepEqual(result.body, { success: false, status_code: 502, error: "invalid-core-response" });
      assert.deepEqual(result.forwarded, [action]); assert.equal(result.headers.get("cache-control"), "no-store");
    }
  });
}
test("DERIVED generic post-forward: named synthesized transport failures retain public status, while healthy feature success is unchanged", async () => {
  for (const [status, error] of [[502, "core-unavailable"], [504, "core-timeout"], [502, "invalid-core-response"]] as const) {
    const result = await bridge(MEMBERSHIP_CASES[0], "set_settings", { featureAnswer: { status, data: { success: false, error } } });
    assert.equal(result.status, status); assert.deepEqual(result.body, { success: false, status_code: status, error });
  }
  const data = { success: true, message: { smid: 91 }, protected_value: "DERIVED healthy feature response" };
  const result = await bridge(MEMBERSHIP_CASES[0], "set_settings", { featureAnswer: { status: 200, data } });
  assert.equal(result.status, 200); assert.deepEqual(result.body, data);
});
test("DERIVED generic bridge: complete named Core 5xx refusals keep status/name while incomplete or successful bodies stay unknown", async () => {
  for (const [status, error] of [[503, "location-access-policy-unavailable"], [503, "dates-admin-unavailable"], [503, "dates-intake-storage-unavailable"], [500, "derived-storage-refusal"]] as const) {
    const data = { ...MEMBERSHIP_MEMBER, success: false, status_code: status, error };
    const result = await bridge(MEMBERSHIP_CASES[0], "overview", { featureAnswer: { status, data } });
    assert.equal(result.status, status); assert.deepEqual(result.body, data); assert.deepEqual(result.forwarded, ["overview"]);
    const incomplete = await bridge(MEMBERSHIP_CASES[0], "overview", { featureAnswer: { status, data: { success: false, status_code: status, error } } });
    assert.equal(incomplete.status, 502); assert.equal(incomplete.body.error, "invalid-core-response");
  }
});
test("GENUINE city-unavailable 503 through the production bridge/projection settles the first command; HTTP 500 success remains unknown", async () => {
  const command = prepareResearchCommand(MEMBERSHIP_EMAIL, "dates_event_research_area_save", {
    place_id: "derived_city", mode: "auto", overrides: GENUINE_AREA.overrides, reason: "Choose a supported city" });
  assert.ok(command);
  const member: MembershipCase = { ...MEMBERSHIP_CASES[0], data: { ...MEMBERSHIP_MEMBER, dates: { email: MEMBERSHIP_EMAIL, role: "administrator", rank: 40,
    linked_uid: null, sensitive_location: false, break_glass: false, capabilities: ["dates_external_event_manage"] } } };
  const data = researchFixture("admin-place-unavailable-denied.json");
  const refused = await bridge(member, command.action, { research: true, body: command.body, featureAnswer: { status: 503, data } });
  assert.equal(refused.status, 503); assert.equal(refused.body.error, "dates-research-place-unavailable");
  assert.deepEqual(refused.forwarded, [command.action]);
  assert.deepEqual(await runResearchCommand(async () => refused.body, command), { kind: "refused", error: "dates-research-place-unavailable" });
  const unknown = await bridge(member, command.action, { research: true, body: command.body, featureAnswer: { status: 500, data: { ...MEMBERSHIP_MEMBER } } });
  assert.equal(unknown.status, 502); assert.equal(unknown.body.success, false);
  assert.equal((await runResearchCommand(async () => unknown.body, command)).kind, "uncertain");
});
