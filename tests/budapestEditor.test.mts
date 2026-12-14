import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {budapestHost, deskAllows, deskCookie, destinationFields, destinations, editorDesk, editorHost, editorInput, editorResult} from "../lib/editorWire.ts";
import {taskDestination} from "../components/editor/client.ts";

const city=destinationFields("budapest");
const placement={...city,request_id:randomUUID(),id:3,placement:"home",previous:[4,3,2,1],checked:true,lead:true};

test("Budapest requires its own origin, session name and destination on all content operations",()=>{
  assert.equal(editorDesk(budapestHost),"budapest");
  assert.equal(editorDesk(editorHost),"friending");
  assert.equal(editorDesk(budapestHost+".invalid"),null);
  assert.notEqual(deskCookie("budapest"),deskCookie("friending"));
  assert.deepEqual(destinations,["friending","attendeematch"]);
  for(const cmd of ["list","read","save","feature","features","job","start","publish","withdraw","trash","restore"]) {
    assert.ok(deskAllows("budapest",cmd,city));
    assert.ok(!deskAllows("friending",cmd,city));
    for (const other of destinations) assert.ok(!deskAllows("budapest",cmd,destinationFields(other)));
  }
  assert.ok(!deskAllows("budapest","request",city));
  assert.equal(taskDestination({command:"feature",input:placement}),"budapest");
});

test("only an existing Budapest pick may be promoted and originals keep their limits",()=>{
  assert.ok(editorInput("feature",placement));
  for (const change of [{checked:false},{id:5},{previous:[4,3,2,1,7]},{previous:[3,3]},{destination:"friending"},{destination:"attendeematch"}]) {
    assert.ok(!editorInput("feature",{...placement,...change}));
  }
  assert.ok(editorResult("feature",{...city,id:3,home:[3,4,2,1],news:[]},"budapest"));
});

test("the public link must belong to a published city article",()=>{
  const item={id:3,title:"A local story",section:"news",image:"https://friending.com/wp-content/uploads/cover.jpg",
    date:"2026-01-02",url:"https://budapest.app/news/a-local-story-3",status:"publish"};
  const library={...city,pages:1,items:[item],home:[3],news:[]};
  assert.ok(editorResult("features",library,"budapest"));
  assert.ok(!editorResult("features",library,"friending"));
  assert.ok(!editorResult("features",{...library,destination:undefined},"budapest"));
  for (const delta of [{url:"https://friending.com/story"},{url:"https://budapest.app/explore"},{url:""},{image:"https://bad.invalid/x"},{section:"podcasts"},{status:"draft"}]) {
    assert.ok(!editorResult("features",{...library,items:[{...item,...delta}]},"budapest"));
  }
});
