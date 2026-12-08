import test from "node:test";
import assert from "node:assert/strict";
import {newsroomPost, newsroomRequest, studioURL} from "../lib/newsroom.ts";

import {isTrustedAdminRequest} from "../lib/requestGuard.ts";

test("the newsroom frame can request only editorial operations and cannot set the actor", () => {
  assert.equal(new URL(studioURL).origin, "https://friending.com");
  for (const command of ["list","read","save","feature","assist","media","job"]) {
    assert.deepEqual(newsroomRequest({command,input:{id:5},admin_email:"other",secret:"other"}),{command,input:{id:5}});
  }
  for (const command of ["update_admin","admin_me","access","/v1/webadmin/list_admins"]) {
    assert.equal(newsroomRequest({command,input:{}}),null);
  }
  assert.equal(newsroomRequest({command:"save",input:[]}),null);
});


test("the newsroom POST passes the same protected browser boundary as the admin console", () => {
  const command = {command:"list",input:{site:"attendeematch"}};
  const init = newsroomPost(command,new AbortController().signal);
  const headers = new Headers(init.headers);
  headers.set("origin","https://friendingapp.com"); headers.set("host","friendingapp.com"); headers.set("sec-fetch-site","same-origin");
  assert.equal(isTrustedAdminRequest(headers),true);
  assert.deepEqual(JSON.parse(String(init.body)),command);
  headers.set("origin","https://other.invalid"); assert.equal(isTrustedAdminRequest(headers),false);
});

test("only the newsroom delegates its microphone to the editorial frame", async () => {
  const {default:config} = await import("../next.config.mjs");
  const entries = await config.headers();
  const delegated = entries.filter((entry: {headers: Array<{key:string,value:string}>}) =>
    entry.headers.some(h=>h.key === "Permissions-Policy" && h.value.includes('microphone=(self "https://friending.com")')));
  assert.deepEqual(delegated.map((entry:{source:string})=>entry.source),["/newsroom"]);
});
