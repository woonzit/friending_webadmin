import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adminActionAccess, adminActionBodyLimit, adminActionTimeoutMs, adminPrincipalFrom, isAdminActionAuthorized } from "../lib/adminActions.ts";
import { DEFAULT_ADMIN_REQUEST_TIMEOUT_MS } from "../lib/requestGuard.ts";
import { isAdminClientReadAction } from "../lib/adminClientReadActions.ts";
import { WAITLIST_ACTIONS, waitlistBody, normalizeWaitlistProxyBody, waitlistData } from "../lib/waitlist.ts";
import { waitlistCsv } from "../lib/waitlistExport.ts";

const area = "wla_" + "1".repeat(32);
const key = "a0000000-0000-4000-8000-000000000001";
const reads = new Set(["waitlist_area", "waitlist_areas", "waitlist_campaigns", "waitlist_announce_preview"]);

test("the registered operator routes use the role from current membership and share one selector", () => {
  for (const action of WAITLIST_ACTIONS) {
    assert.equal(adminActionAccess(action), reads.has(action) ? "read" : "write");
    assert.equal(isAdminClientReadAction(action), reads.has(action));
    assert.equal(adminActionTimeoutMs(action), DEFAULT_ADMIN_REQUEST_TIMEOUT_MS, action);
    for (const role of ["viewer", "owner", "admin"]) {
      assert.equal(isAdminActionAuthorized(action, adminPrincipalFrom({role})), role !== "viewer" || reads.has(action));
    }
  }
  const command = { area_key: area, expected_revision: "0", scope_token: "a".repeat(64), request_id: key, reason: "Research nearby events" };
  assert.deepEqual(normalizeWaitlistProxyBody("waitlist_open", command), { ...command, contract_version:"1" });
  for (const extra of [{ admin_email:"another@example.test" }, { secret:"local" }, { contract_version:"2" }, { lat:"0" }]) {
    assert.equal(waitlistBody("waitlist_open", { ...command, ...extra }), null);
  }
  assert.equal(waitlistBody("waitlist_areas", {q:"", country:"HU", status:"", sort:"signups", page:"1", export:"1"}), null);
  assert.equal(waitlistBody("waitlist_message_send", {area_key:area, request_id:key, preview_id:key, reason:"Send", uids:"1"}), null);
  assert.equal(waitlistBody("waitlist_area", {area_key:area, page:"0"}), null);
  assert.equal(normalizeWaitlistProxyBody("admin_me", {}), undefined);
  assert.ok(adminActionBodyLimit("waitlist_message_preview") >= 200000);
});

test("CSV has aggregate columns, escapes spreadsheet formulas and preserves Unicode and quotes", () => {
  const csv = waitlistCsv([{area_key:area,label:'=SUM(A1), "Szeged"',country:"Magyarország",country_code:"HU",signups:8,
    last_7_days:7,goal:25,reach:{push:1,sms:2,email:3},nearest:null,status:"waiting",revision:0,goal_override:null,
    label_override:null,first_joined_at:null,covered:false}]);
  assert.match(csv,/^\uFEFF/);
  assert.ok(csv.includes('=SUM(A1), ""Szeged""') && csv.includes("'=SUM(A1)"));
  assert.ok(!csv.includes(area) && !csv.includes("example.test"));
  assert.equal(csv.trimEnd().split("\r\n").length, 2);
});

test("every locale has the service-only push hint, the SMS window, audit and recovery copy", () => {
  for (const loc of ["en","hu"]) {
    const m = JSON.parse(readFileSync(new URL("../messages/" + loc + ".json", import.meta.url), "utf8"));
    assert.ok(m.nav.waitlist && m.adminHelp.pages.waitlist);
    assert.ok(Object.values(m.waitlist).some(v => typeof v === "string" && v.includes("PLUS")));
    for (const name of ["empty","failed","partial","pending","reason","researchConfirm","announceConfirm","retryCommand","on","off","enableConfirm","disableConfirm","unnamedMember"]) assert.ok(m.waitlist[name], name);
    for (const state of ["available","opted_out","channel_absent","banned","not_migrated","waiting_for_window","no_usable_zone"]) assert.ok(m.waitlist.state[state]);
    assert.ok(m.waitlist.researchConfirm.split("\n").length >= 6);
  }
  assert.equal(waitlistData("waitlist_area", {contract_version:1, members:[{phone:"1"}]}), null);
  const hu = JSON.parse(readFileSync(new URL("../messages/hu.json", import.meta.url), "utf8")).waitlist;
  assert.deepEqual([hu.announce, hu.state.opted_out, hu.card, hu.early_area], ["Bejelentés","Kikapcsolta","App-kártya","Korai jelzés"]);
});
