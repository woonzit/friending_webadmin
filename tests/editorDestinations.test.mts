import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {createTranslator} from "next-intl";
import {
  editorInput, editorResult, destinations, destinationFields, featureLimit, linkedinRemovalStates,
} from "../lib/editorWire.ts";
import {recall, recallDestination, recallSource, remember, rememberDestination, rememberSource} from "../components/editor/client.ts";
import {attendeePlacementLinks} from "../lib/editorHelp.ts";

const destination = "attendeematch" as const;
const version = "9".repeat(64);
const request_id = randomUUID();
const input = {id: 20, version, request_id};
const row = {id: 20, version, date: "2026-03-02", section: "news", status: "publish", title: "Test story",
  url: "https://attendeematch.com/news/test-story", image: "https://attendeematch.com/images/cover.jpg"};
const library = {items: [row], pages: 1, home: [20], news: [], destination};

test("destination is scoped to editorial commands and never grants identity or a publishing route", () => {
  assert.deepEqual(destinationFields("friending"), {});
  for (const [command, body] of Object.entries({
    list: {page: 1, search: "", status: ""}, read: {id: 20}, start: {action:"linkedin", ...input}, job: {id: request_id},
    save: {...input, key:"title", text:"Updated"}, publish: {...input, share:true}, withdraw: input, trash: input, restore: input,
    features: {page:1, search:"", status:"featured"}, feature: {id:20, request_id, placement:"news", previous:[], checked:true},
  })) {
    assert.ok(editorInput(command,body));
    assert.ok(editorInput(command,{...body,destination}));
    for (const bad of [null,"",false,[],{},"attendeematch.com","attendeematch/","other"]) {
      assert.equal(editorInput(command,{...body,destination:bad}),false);
    }
    for (const reserved of ["site","section","actor","image_provider","model","lifecycle"]) {
      assert.equal(editorInput(command,{...body,destination,[reserved]:"x"}),false);
    }
  }
  assert.equal(editorInput("request",{email:"test@example.invalid",lang:"en",destination}),false);
  assert.equal(editorInput("me",{destination}),false);
  assert.equal(editorResult("me",{email:"test@example.invalid",destination},destination),false);
  assert.ok(editorResult("save",{id:20,destination},destination));
  assert.equal(editorResult("save",{id:20},destination),false);
  assert.equal(editorResult("save",{id:20,destination}),false);
});

test("AttendeeMatch reads and placements reject mismatched sites, slugs, image hosts, podcasts and excess slots", () => {
  assert.ok(editorResult("list",library,destination));
  assert.equal(editorResult("list",library),false);
  assert.equal(editorResult("list",{...library,home:[20,21]},destination),false);
  assert.ok(editorResult("list",{...library,items:[{...row,image:"https://friending.com/wp-content/uploads/cover.jpg"}]},destination));
  for (const delta of [
    {url:"https://friending.com/news/story"}, {url:"https://attendeematch.com/other"}, {url:"https://attendeematch.com/news/"}, {url:""},
    {image:"https://attendeematch.com/api/file"},{image:"https://attendeematch.com.invalid/images/test"},{image:"https://friending.com/other"},
    {section:"podcasts"},{version:"bad"},{linkedin:"none"},{status:"draft"},
  ]) assert.equal(editorResult("list",{...library,items:[{...row,...delta}]},destination),false);
  const {version:_omit,...featureRow}=row;
  const features={...library,items:[featureRow]};
  assert.ok(editorResult("features",features,destination));
  assert.equal(editorResult("features",{...features,items:[{...featureRow,section:"podcasts"}]},destination),false);
  assert.equal(editorResult("features",library,destination),false);
  assert.equal(editorInput("feature",{request_id,id:20,placement:"home",previous:[20,21],checked:false,destination}),false);
  assert.equal(featureLimit("friending"),4);
  assert.equal(featureLimit(destination),1);
});

test("Trash keeps status and LinkedIn outcomes explicit, with version checks and draft-only restoration", () => {
  for (const site of destinations) {
    const target=destinationFields(site);
    const query={...target,status:"trash",page:1,search:""};
    assert.ok(editorInput("list",query));
    assert.equal(editorInput("features",query),false);
    assert.equal(editorInput("restore",{...target,id:20,request_id}),false);
    assert.equal(editorInput("trash",{...input,...target,version:"invalid"}),false);
    assert.ok(editorResult("restore",{...target,id:20,status:"draft"},site));
    assert.equal(editorResult("restore",{...target,id:20,status:"publish"},site),false);
    const receipt={...target,id:20,status:"trash"};
    assert.equal(editorResult("trash",receipt,site),false);
    assert.equal(editorResult("trash",{...receipt,linkedin:"done"},site),false);
    for(const linkedin of linkedinRemovalStates) {
      const item={...row,linkedin,status:"trash",url:"",image:""};
      const list={...target,items:[item],pages:1,home:[],news:[]};
      assert.ok(editorResult("trash",{...receipt,linkedin},site));
      assert.ok(editorResult("list",list,site,"trash"));
      assert.equal(editorResult("list",list,site),false);
      for(const delta of [{url:row.url},{linkedin:"done"},{status:"draft"},{version:undefined}]) {
        assert.equal(editorResult("list",{...list,items:[{...item,...delta}]},site,"trash"),false);
      }
    }
  }
});

test("a pending native request overrides the current tab preference until it is reconciled", () => {
  const values = new Map<string,string>();
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{
    setItem:(key:string,value:string)=>values.set(key,value),getItem:(key:string)=>values.get(key)??null,
    removeItem:(key:string)=>values.delete(key),
  }});
  const email="writer@example.invalid";
  try {
    const draft={type:"youtube" as const,sources:{url:"",youtube:"https://youtu.be/example",podcast:""},
      min:"500",max:"2300",photos:1,instruction:"Keep the interview quotes."};
    rememberSource(email,draft);
    assert.deepEqual(recallSource(email),draft);
    assert.equal(recallSource("another@example.invalid"),null);
    rememberSource(email,{...draft,photos:12});
    assert.equal(recallSource(email),null);
    rememberSource(email,null);
    rememberDestination(email,destination);
    assert.equal(recallDestination(email,null),destination);
    assert.equal(recallDestination("another@example.invalid",null),"friending");
    remember(email,{command:"trash",input});
    assert.equal(recallDestination(email,recall(email)),"friending");
    rememberDestination(email,"friending");
    const task={command:"restore" as const,input:{...input,destination}};
    remember(email,task);
    assert.deepEqual(recall(email),task);
    assert.equal(recallDestination(email,recall(email)),destination);
    remember(email,null);rememberDestination(email,null);
    assert.equal(values.size,0);
  } finally {Reflect.deleteProperty(globalThis,"sessionStorage");}
});

test("both editor languages explain native placements and all six LinkedIn outcomes",()=>{
  assert.equal(attendeePlacementLinks.home,"https://attendeematch.com/#news");
  assert.equal(attendeePlacementLinks.news,"https://attendeematch.com/news");
  for (const locale of ["en","hu"]) {
    const messages=JSON.parse(readFileSync(new URL("../messages/"+locale+".json",import.meta.url),"utf8"));
    const t=createTranslator({locale,messages,namespace:"editor",onError:error=>{throw error;}});
    assert.equal(new Set(linkedinRemovalStates.map(state=>t("removal."+state))).size,6);
    for(const topic of ["home","news","featured","library"]) {
      for (const part of ["title","first","second","third"]) {
        assert.ok(t.rich("guide.attendee."+topic+"."+part,{b:words=>words}));
      }
    }
    const confirmation=t("trashConfirm",{domain:"attendeematch.com",title:row.title});
    assert.ok(confirmation.includes(row.title) && confirmation.includes("attendeematch.com") && confirmation.includes("LinkedIn"));
  }
});
