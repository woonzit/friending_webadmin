import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { serverModule, writerRequest, DerivedNextResponse } from "./support/adminMembershipServerHarness.mts";
import { MEMBERSHIP_EMAIL, MEMBERSHIP_MEMBER, membershipRefusal } from "./support/adminMembershipCases.mts";
const action = "didit_attempt_list";
const capability = { contract_version: 1, ready: true, can_read: true, can_grant: true };
const fixture = (file: string) => JSON.parse(readFileSync(new URL(`./fixtures/didit_attempts_wire/${file}`, import.meta.url), "utf8"));
async function harness() {
  const state = { signedIn: true, membership: { status: 200, data: { ...MEMBERSHIP_MEMBER, didit_attempts: capability } } as any,
    result: { status: 200, data: fixture("list-all.json") } };
  const calls: { action: string; payload: Record<string, unknown>; options: any }[] = [];
  const api = await serverModule("app/api/admin/[action]/route.ts", {
    NextResponse: DerivedNextResponse,
    readAdminSession: async () => state.signedIn ? { email: MEMBERSHIP_EMAIL } : null,
    coreCall: async (name: string, payload: Record<string, unknown>, _timeout: unknown, options: unknown) => {
      calls.push({ action: name, payload, options });
      return name === "admin_me" ? state.membership : state.result;
    },
  });
  const controller = new AbortController();
  const req = writerRequest(controller.signal);
  return { state, calls, req, invoke: () => api.POST(req.request, { params: Promise.resolve({ action }) }) as Promise<Response> };
}
test("Didit real bridge authenticates freshly, sends only server-owned identity and selector, returns genuine no-store body", async () => {
  const h = await harness();
  h.req.send('{"state":"all","limit":25,"cursor":""}');
  const response = await h.invoke();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), fixture("list-all.json"));
  assert.deepEqual(h.calls.map(x => x.action), ["admin_me", action]);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls[1].payload)), { contract_version: 1, state: "all", limit: 25, cursor: "", admin_email: MEMBERSHIP_EMAIL });
  assert.equal(h.calls[1].options.strictResponse, true); assert.equal(h.calls[1].options.uniqueJson, true);
});
test("Didit bridge refuses guest, foreign origin, revoked or missing capability before reading/forwarding body", async () => {
  for (const kind of ["guest", "origin", "revoked", "capability"]) {
    const h = await harness();
    if (kind === "guest") h.state.signedIn = false;
    if (kind === "origin") h.req.request.headers.set("origin", "https://foreign.example.test");
    if (kind === "revoked") h.state.membership = { status: 403, data: membershipRefusal(403, "admin-revoked") };
    if (kind === "capability") delete h.state.membership.data.didit_attempts;
    const response = await h.invoke();
    assert.equal(response.status, kind === "guest" || kind === "revoked" ? 401 : 403, kind);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(h.req.bodyReads, 0, kind);
    assert.ok(h.calls.every(x => x.action === "admin_me"), kind);
  }
});
test("Didit bridge rejects duplicate or actor/selector injection before Core feature call", async () => {
  for (const raw of ['{"state":"all","state":"declined"}', '{"admin_email":"attacker@example.test"}', '{"secret":"attacker"}', '{"contract_version":1}']) {
    const h = await harness(); h.req.send(raw);
    assert.equal((await h.invoke()).status, 400, raw);
    assert.deepEqual(h.calls.map(x => x.action), ["admin_me"]);
  }
});
test("Didit bridge preserves a genuine raced refusal, rejects private fields and contradictory grant capability", async () => {
  const refusal = await harness(); refusal.state.result = { status: 403, data: fixture("revoked.json") };
  const denied = await refusal.invoke(); assert.equal(denied.status, 403); assert.deepEqual(await denied.json(), fixture("revoked.json"));
  for (const kind of ["private", "grant", "transport"]) {
    const h = await harness();
    if (kind === "private") h.state.result.data.data.items[0].document_number = "must-not-serve";
    if (kind === "grant") h.state.membership.data.didit_attempts = { ...capability, can_grant: false };
    if (kind === "transport") h.state.result.status = 503;
    const response = await h.invoke(); assert.equal(response.status, 502, kind);
    assert.doesNotMatch(await response.text(), /must-not-serve/);
  }
});
