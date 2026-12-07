import test from "node:test";
import assert from "node:assert/strict";
import {newsroomRequest, studioURL} from "../lib/newsroom.ts";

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

