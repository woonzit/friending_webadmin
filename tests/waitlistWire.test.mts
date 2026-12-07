import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { WAITLIST_ACTIONS, WAITLIST_REFUSALS, waitlistMemberName, normalizeWaitlistResponse, waitlistAction, waitlistAnnouncementRefusal, waitlistReply } from "../lib/waitlist.ts";

const dir = new URL("./fixtures/waitlist_admin_wire/", import.meta.url);
const bytes = (name: string) => readFileSync(new URL(name, dir));
const body = (name: string) => JSON.parse(bytes(name + ".json").toString("utf8"));
const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const pin = JSON.parse(readFileSync(new URL("./support/waitlistProviderPin.json", import.meta.url), "utf8"));

test("the pinned Core controller corpus binds every body, selector and route to the Webadmin decoder", () => {
  const manifest = body("manifest");
  assert.match(pin.provider, /^[a-f0-9]{40}$/);
  assert.match(pin.source, /^[a-f0-9]{40}$/);
  assert.deepEqual(manifest.selectors, { webadmin: {contract_version: 1} });
  assert.equal(sha(bytes("manifest.json")), pin.manifest);
  assert.equal(manifest.source_commit, pin.source);
  assert.equal(manifest.provenance.generator_sha256, pin.generator);
  assert.equal(manifest.contract, "waitlist_admin.v1");
  const digests: string[] = [];
  const files = ["manifest.json"];
  const actions = new Set<string>();
  for (const entry of manifest.fixtures) {
    const action = String(entry.route).replace(/^\/v1\/webadmin\//, "");
    assert.ok(waitlistAction(action), entry.route);
    files.push(entry.file);
    actions.add(action);
    assert.match(entry.file, /^[a-z0-9-]+\.json$/);
    assert.equal(entry.consumer, "webadmin");
    assert.equal(entry.http_status, 200);
    assert.equal(sha(bytes(entry.file)), entry.sha256);
    digests.push(entry.file + "\0" + entry.sha256);
    const captured = JSON.parse(bytes(entry.file).toString("utf8"));
    assert.equal(captured.status_code, entry.status_code);
    assert.equal(waitlistReply(action, captured, captured.status_code)?.success, captured.success, entry.file);
  }
  assert.deepEqual([...actions].sort(), [...WAITLIST_ACTIONS].sort());
  assert.deepEqual(files.sort(), readdirSync(dir).sort());
  assert.equal(sha(digests.join("\n")), pin.set);
  assert.equal(manifest.fixture_set_sha256, pin.set);
});

test("roster, receipts and recovery expose only the current role's closed projection", () => {
  const roster = body("area-members-viewer");
  const area_key = roster.data.area.area_key;
  assert.ok(normalizeWaitlistResponse("waitlist_area", roster, 200, {area_key, page:"1"}, true));
  assert.equal(normalizeWaitlistResponse("waitlist_area", roster, 200, {area_key:"other", page:"1"}, true), null);
  assert.equal(normalizeWaitlistResponse("waitlist_area", body("area-ready"), 200, {area_key,page:"1"}, true), null);
  roster.data.members[0].display_name = " A😀".repeat(200);
  assert.ok(waitlistReply("waitlist_area", roster, 200)?.success);
  assert.equal([...waitlistMemberName(roster.data.members[0].display_name, "Member")].length, 100);
  roster.data.members[0].display_name = {old: true};
  assert.ok(waitlistReply("waitlist_area", roster, 200)?.success);
  roster.data.members[0].phone = "private";
  assert.equal(waitlistReply("waitlist_area", roster, 200), null);
  assert.equal(normalizeWaitlistResponse("waitlist_areas", body("areas-owner"), 200, {page:"1"}, true), null);
  const owner = body("pending-owner");
  assert.ok(owner.data.rows[0].resume);
  assert.equal(normalizeWaitlistResponse("waitlist_campaigns", owner, 200, {page:"1"}, true), null);
  assert.equal(body("pending-other-admin").data.rows[0].resume, null);
  const viewerHistory = body("campaign-detail");
  const writerHistory = body("campaign-detail-admin");
  const detail = {area_key, campaign_id: viewerHistory.data.rows[0].campaign_id};
  assert.ok(normalizeWaitlistResponse("waitlist_campaigns", viewerHistory, 200, detail, true)?.success);
  assert.ok(normalizeWaitlistResponse("waitlist_campaigns", writerHistory, 200, detail, false)?.success);
  assert.equal(normalizeWaitlistResponse("waitlist_campaigns", writerHistory, 200, detail, true), null);
  const immediate = body("campaign-partial");
  assert.ok(normalizeWaitlistResponse("waitlist_message_send", immediate, 200, {area_key}, false)?.success);
  assert.equal(normalizeWaitlistResponse("waitlist_message_send", immediate, 200, {area_key}, true), null);
  const viewerSkip = viewerHistory.data.rows[0].results.find((r: {outcome: string}) => r.outcome === "skipped");
  assert.equal(viewerSkip.reason, "unavailable");
  viewerSkip.reason = "waiting_for_window";
  assert.equal(normalizeWaitlistResponse("waitlist_campaigns", viewerHistory, 200, detail, true), null);
  const partial = body("partial-failure-recovered");
  assert.deepEqual(partial.data.results.map((r: {display_name: string; outcome: string}) => [r.display_name, r.outcome]),
    [["Maya Reed", "failed"], ["Ravi Patel", "queued"]]);
  assert.ok(body("partial-failure-replay").data.replayed);
  partial.data.results[0].email = "private";
  assert.equal(waitlistReply("waitlist_message_send", partial, 200), null);
  assert.equal(body("send-denied").status_code, 403);
  assert.equal(body("pending-area-conflict").status_code, 409);
  assert.equal(body("area-before-announce").data.opening.refusal, "waitlist-area-covered");
  assert.equal(body("area-after-announce").data.area.status, "announced");
  assert.deepEqual(body("area-members").data.events, {live:0, upcoming:0, complete:true});
  const uncertain = body("area-unconfirmed").data.events;
  assert.deepEqual(body("announce-preview-unconfirmed").data.events, uncertain);
  assert.equal(uncertain.complete, false);
  assert.equal(waitlistAnnouncementRefusal(false, uncertain), body("announce-unconfirmed").error);
  assert.equal(waitlistAnnouncementRefusal(false, {...uncertain, upcoming:1}), null);
  assert.equal(waitlistAnnouncementRefusal(false, body("area-ready").data.events), null);
  const progress = body("area-progress-running");
  assert.equal(progress.data.announcement.delivery.reachable, 1);
  assert.equal("excluded" in progress.data.announcement.delivery, false);
  progress.data.announcement.delivery.excluded = 2;
  assert.equal(waitlistReply("waitlist_area", progress, 200), null);
});

test("every declared Core refusal has specific English and Hungarian copy", () => {
  const codes: string[] = body("manifest").refusal_codes;
  assert.deepEqual([...WAITLIST_REFUSALS].sort(), codes);
  for (const locale of ["en", "hu"]) {
    const catalogue = JSON.parse(readFileSync(new URL("../messages/" + locale + ".json", import.meta.url), "utf8"));
    for (const code of codes) assert.ok(catalogue.waitlist.refusal[code]?.trim(), locale + " " + code);
    if (locale === "hu") assert.doesNotMatch(JSON.stringify([catalogue.waitlist, catalogue.adminHelp.pages.waitlist]), /körzet/iu);
  }
});
