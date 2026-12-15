import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import test from "node:test";
import React, {createElement} from "react";
import {create, type ReactTestInstance} from "react-test-renderer";
import {NextIntlClientProvider} from "next-intl";
import {DraftChoice} from "../components/editor/DraftOffers.tsx";
import {destinations,destinationFields,editorInput,editorReply,type OfferedJob} from "../lib/editorWire.ts";

Object.assign(globalThis,{React});
const id=randomUUID(), token="b".repeat(64);
const shorter:OfferedJob={
  id,state:"failed",image:"",error:"newsroom-length-missed",resolved:true,written:false,article:0,count:0,goal:3,
  offer:{kind:"length",title:"A shorter story",length:3800,min:4000,max:4000,token},
};
const partial:OfferedJob={...shorter,error:"newsroom-image-failed",count:1,written:true,offer:{...shorter.offer,kind:"images"}};
const poll={id,offers:true};
const recovery={offers:true,recover:true};

test("a draft decision is bound to the exact offer and the originating job and publication",()=>{
  for (const site of destinations) {
    const target=destinationFields(site);
    for (const action of ["accept","retry"]) {
      const input={...target,action,request_id:randomUUID(),job:id,token};
      assert.ok(editorInput("start",input));
      assert.ok(editorReply("start",{...target,id},input));
      assert.equal(editorReply("start",{...target,id:randomUUID()},input),false);
      for (const delta of [{token:""},{token:"B".repeat(64)},{job:"bad"},{token:undefined},{copy:{}},{actor:"other"},{photos:0}]) {
        assert.equal(editorInput("start",{...input,...delta}),false);
      }
    }
    const withoutToken={...target,action:"accept",request_id:randomUUID(),job:id};
    assert.equal(editorInput("start",withoutToken),false);
    assert.ok(editorInput("start",{...withoutToken,action:"retry"}));
    assert.ok(editorInput("job",{...target,...recovery}));
    assert.ok(editorInput("job",{...target,...poll}));
    assert.ok(editorReply("job",{...target,...shorter},{...target,...poll}));
    assert.ok(editorReply("job",{...target,items:[shorter]},{...target,...recovery}));
    assert.equal(editorReply("job",{...target,...shorter},{...target,id}),false);
    assert.equal(editorReply("job",{...target,...shorter},{...target,...poll,id:randomUUID()}),false);
    assert.equal(editorReply("job",{...target,...shorter},{...target,...recovery}),false);
    assert.equal(editorReply("job",{...target,items:[]},{...target,...poll}),false);
    assert.equal(editorReply("job",{...target,items:[shorter]},{...destinationFields(site==="friending"?"attendeematch":"friending"),...recovery}),false);
  }
  for(const bad of [{offers:true},{recover:true},{id,offers:1},{id,...recovery},{...recovery,actor:"x"}]) {
    assert.equal(editorInput("job",bad),false);
  }
});

test("only complete, bounded choices cross the bridge",()=>{
  assert.ok(editorReply("job",partial,poll));
  assert.ok(editorReply("job",{...shorter,offer:{...shorter.offer,length:4200}},poll));
  for (const changed of [{state:"queued"},{article:4},{written:true},{error:"other"},{resolved:false},{count:1},{offer:null},
    ...[{min:0},{min:4001},{max:20001},{length:4000},{length:0},{kind:"other"},{title:" "},{token:"bad"},{material:"private"}]
      .map(delta=>({offer:{...shorter.offer,...delta}}))]) {
    assert.equal(editorReply("job",{...shorter,...changed},poll),false);
  }
  for (const delta of [{count:3},{written:false},{goal:0}]) assert.equal(editorReply("job",{...partial,...delta},poll),false);
  for (const items of [[shorter,shorter],[{...shorter,offer:undefined}],[{...shorter,destination:"attendeematch"}],
    Array.from({length:6},()=>({...shorter,id:randomUUID()}))]) {
    assert.equal(editorReply("job",{items},recovery),false);
  }
});

function text(node:ReactTestInstance):string {
  return node.children.map(child=>typeof child==="string"?child:text(child)).join("");
}
for (const locale of ["en","hu"]) test(locale+" shows actual and requested lengths, explicit acceptance and a targeted retry",()=>{
  const {editor}=JSON.parse(readFileSync(new URL("../messages/"+locale+".json",import.meta.url),"utf8"));
  for (const job of [shorter,partial,{...partial,count:0},{...shorter,goal:0,offer:{...shorter.offer,max:5000}}]) {
    const actions:string[]=[];
    const decide=(item:OfferedJob,action:string)=>{assert.equal(item,job);actions.push(action);};
    const tree=create(createElement(NextIntlClientProvider,{locale,messages:{editor},timeZone:"UTC"},
      createElement(DraftChoice,{job,disabled:false,decide,dismiss:()=>actions.push("later")})));
    try {
      const buttons=tree.root.findAllByType("button");
      assert.deepEqual(buttons.map(text),[job.offer.kind==="length"?editor.offer.accept:job.count?editor.offer.keepSome:editor.offer.keepText,
        job.offer.kind==="length"?editor.offer.adjust:editor.offer.retryImages,editor.offer.later]);
      const words=text(tree.root).replace(/[,\s]/g,"");
      assert.match(words,/3800/);
      assert.match(words,/4000/);
      if (job.offer.max===5000) assert.match(words,/5000/);
      assert.deepEqual(actions,[]);
      buttons.forEach(b=>b.props.onClick());
      assert.deepEqual(actions,["accept","retry","later"]);
    } finally {tree.unmount();}
  }
});

test("billing, quota and access failures keep the usable draft and never let editors set a provider",()=>{
  for (const error of ["newsroom-provider-billing","newsroom-provider-quota","newsroom-provider-unavailable"]) {
    for (const base of [shorter,partial]) {
      const job={...base,error};
      assert.ok(editorReply("job",job,poll));
      assert.ok(editorReply("job",{items:[job]},recovery));
      assert.equal(editorReply("job",{...job,offer:{...job.offer,provider:"custom"}},poll),false);
    }
  }
  assert.equal(editorReply("job",{...partial,error:"raw provider details"},poll),false);
  for (const action of ["accept","retry"]) for (const key of ["provider","image_provider","model"]) {
    assert.equal(editorInput("start",{request_id:randomUUID(),action,job:id,token,[key]:"other"}),false);
  }
});

for (const locale of ["en","hu"]) test(locale+" explains image billing issues without changing or restarting generation",()=>{
  const {editor}=JSON.parse(readFileSync(new URL("../messages/"+locale+".json",import.meta.url),"utf8"));
  const job={...partial,error:"newsroom-provider-billing"};
  const tree=create(createElement(NextIntlClientProvider,{locale,messages:{editor},timeZone:"UTC"},
    createElement(DraftChoice,{job,disabled:false,decide:()=>assert.fail("no automatic attempt")})));
  try {
    assert.ok(text(tree.root).includes(editor.generation.billing));
    assert.deepEqual(tree.root.findAllByType("button").map(text),[editor.offer.keepSome,editor.offer.retryImages]);
    assert.equal(tree.root.findAllByType("select").length,0);
    assert.doesNotMatch(JSON.stringify(editor),/ai[- ]generated|AI-generált|AI-szolgáltatás/i);
  } finally {tree.unmount();}
});
