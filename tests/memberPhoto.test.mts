import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { isAdminActionAllowed } from "../lib/adminActions.ts";
import * as memberPhoto from "../lib/memberPhoto.ts";
import * as requestGuard from "../lib/requestGuard.ts";
import * as webadminEnvelope from "../lib/webadminEnvelope.ts";

const ID = "5f1e9a0b2c3d4e5f6a7b8c9d";
const ACTOR = "moderator@example.test";
const host = "webadmin.example.invalid";
const image = { host, "sec-fetch-site": "same-origin", "sec-fetch-dest": "image" };
const navigation = { ...image, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
const noStore = "private, no-store, max-age=0";
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const url = (variant: memberPhoto.MemberPhotoVariant = "thumbnail") => memberPhoto.memberPhotoUrl(ID, variant);

// Run the actual handler, stubbing only the identity and the server-to-server transport.
const source = readFileSync(new URL("../app/api/admin/member-photo/route.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function bridge(
  upstream: Response | null = new Response(jpeg, { headers: { "Content-Type": "image/jpeg", "Content-Length": "4" } }),
  actor: { role: string } | null | Error = { role: "admin" },
) {
  const calls: unknown[][] = [];
  let checks = 0;
  const signal = new AbortController().signal;
  const mocks: Record<string, unknown> = {
    "next/server": { NextResponse: Response },
    "@/lib/requestGuard": requestGuard,
    "@/lib/webadminEnvelope": webadminEnvelope,
    "@/lib/memberPhoto": memberPhoto,
    "@/lib/adminMembership": { ADMIN_MEMBERSHIP_UNCONFIRMED: "admin-membership-unconfirmed" },
    "@/lib/session": {
      adminMe: async (s: AbortSignal) => {
        checks++;
        assert.equal(s, signal);
        if (actor instanceof Error) throw actor;
        return actor && { email: ACTOR, role: actor.role };
      },
    },
    "@/lib/core": {
      coreBinaryCall: async (action: string, data: object, range: unknown, timeout: unknown, s: AbortSignal) => {
        calls.push([action, { ...data }, range, timeout, s]);
        return upstream;
      },
    },
  };
  const route: { GET?: (request: unknown) => Promise<Response> } = {};
  runInNewContext(compiled, { exports: route, Headers, require(name: string) {
    assert.ok(Object.hasOwn(mocks, name), name);
    return mocks[name];
  } });
  return {
    calls, signal, checks: () => checks,
    async get(path = url(), headers: Record<string, string> = image) {
      const result = await route.GET!({ headers: new Headers(headers), nextUrl: new URL(path, "https://" + host), signal });
      assert.equal(result.headers.get("cache-control"), noStore);
      return result;
    },
  };
}

test("only the two renditions and a single 24-hex image id can reach the private binary action", async () => {
  assert.equal(isAdminActionAllowed("member_photo_file"), false);
  assert.equal(url(), "/api/admin/member-photo?image_id=" + ID + "&variant=thumbnail");
  assert.equal(memberPhoto.memberPhotoUrl("../x", "original"), "");
  assert.equal(memberPhoto.memberPhotoUrl(ID, "large" as memberPhoto.MemberPhotoVariant), "");
  for (const path of ["?image_id=" + ID, "?variant=original", url().replace(ID, "../x"), url().replace("thumbnail", "large"),
    url() + "&image_id=" + ID, url() + "&variant=original"]) {
    const b = bridge();
    assert.equal((await b.get(path)).status, 422, path);
    assert.equal(b.calls.length, 0);
  }
});

test("any confirmed reader gets a complete private JPEG, using only the verified operator identity", async () => {
  for (const role of ["viewer", "admin", "owner"]) {
    for (const variant of memberPhoto.MEMBER_PHOTO_VARIANTS) {
      const b = bridge(undefined, { role });
      const result = await b.get(url(variant) + "&admin_email=other%40example.invalid", { ...image, range: "bytes=0-1" });
      assert.equal(result.status, 200);
      assert.deepEqual(new Uint8Array(await result.arrayBuffer()), jpeg);
      assert.equal(result.headers.get("content-type"), "image/jpeg");
      assert.equal(result.headers.get("content-length"), "4");
      assert.equal(result.headers.get("cross-origin-resource-policy"), "same-origin");
      assert.equal(result.headers.get("x-content-type-options"), "nosniff");
      assert.equal(result.headers.get("content-disposition"), "inline");
      assert.equal(result.headers.get("accept-ranges"), null);
      assert.equal(b.checks(), 1);
      assert.deepEqual(b.calls, [["member_photo_file", { admin_email: ACTOR, image_id: ID, variant }, null, undefined, b.signal]]);
    }
  }
});

test("no-referrer permits the console's full-size link but rejects untrusted and direct navigations", async () => {
  assert.equal((await bridge().get(url("original"), navigation)).status, 200);
  assert.equal((await bridge().get(url(), navigation)).status, 403);
  for (const headers of [{ ...navigation, "sec-fetch-site": "none" }, { ...navigation, "sec-fetch-site": "cross-site" },
    { ...navigation, "sec-fetch-mode": "cors" }, { ...navigation, origin: "https://other.invalid" },
    { ...navigation, host: "" }, { ...image, referer: "https://other.invalid" }, { ...image, "sec-fetch-site": "same-site" }]) {
    const b = bridge();
    assert.equal((await b.get(url("original"), headers)).status, 403);
    assert.equal(b.checks(), 0);
    assert.equal(b.calls.length, 0);
  }
});

test("a guest, revoked session or unconfirmed membership cannot request photo bytes", async () => {
  for (const actor of [null, new Error("membership unavailable")]) {
    const b = bridge(undefined, actor);
    assert.equal((await b.get()).status, actor ? 503 : 401);
    assert.equal(b.calls.length, 0);
  }
});

test("Core refusals stay private and malformed or partial responses never become pictures", async () => {
  for (const status of [403, 404, 503]) {
    const response = await bridge(Response.json({
      success: false, error: "image-not-found", status_code: status, status: 200, message: 200, can_send: 0, path: "hidden",
    })).get();
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { success: false, error: "member-photo-unavailable" });
  }
  for (const upstream of [null, Response.json({ success: true }), Response.json({ success: false, status_code: 404 }),
    new Response("broken", { headers: { "Content-Type": "application/json" } }),
    new Response("<html>"), new Response(jpeg, { headers: { "Content-Type": "image/jpeg-other" } }),
    new Response(jpeg, { status: 206, headers: { "Content-Type": "image/jpeg" } })]) {
    assert.equal((await bridge(upstream).get()).status, 502);
  }
});
