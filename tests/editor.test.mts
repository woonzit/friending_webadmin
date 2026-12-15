import {strict as assert} from "node:assert";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {editorInput,editorResult,editorReply,youtubeSource,validSettings,editorHost} from "../lib/editorWire.ts";
import {isTrustedAdminRequest} from "../lib/requestGuard.ts";
import {newsroomRequest} from "../lib/newsroom.ts";
import {remember,recall} from "../components/editor/client.ts";

const grant={action:"grant",email:"writer@example.invalid",revision:0};
const photo={request_id:randomUUID(),action:"image",id:9,version:"e".repeat(64),key:"cover",instruction:"Keep the people.",use_current:true};
const create={request_id:randomUUID(),action:"create",type:"youtube",value:"https://youtu.be/abcdefghijk",instruction:"",min:500,max:2000,photos:2};
test("the two newsroom clients cannot ask for editor grants or set the actor, publication or model",()=>{
  assert.equal(editorInput("settings",grant),false);
  assert.equal(editorInput("models",{}),false);
  assert.equal(newsroomRequest({command:"editor-settings",input:grant}),null);
  for (const reserved of ["site","section","provider","image_provider","admin_email","editor_session","actor","secret"]) {
    assert.equal(editorInput("start",{...create,[reserved]:"x"}),false);
    assert.equal(validSettings({...grant,[reserved]:"x"}),false);
  }
  assert.equal(validSettings(grant),true);
  assert.equal(validSettings({...grant,revision:"0"}),false);
  assert.equal(validSettings({action:"model",model:"openai",revision:2}),true);
  assert.equal(validSettings({action:"model",model:"extra",revision:2}),false);
  assert.equal(editorResult("settings",{editors:[grant.email,grant.email],revision:0,model:"google"}),false);
  assert.equal(editorResult("models",{models:{google:"test-model",secret:"leak"}}),false);
});
test("source, range, dictation and reference contracts are bounded",()=>{
  assert.ok(editorInput("start",create));
  for (const delta of [{min:2001},{max:20001},{min:0},{photos:5},{photos:-1},{photos:0.5},
    {value:"https://youtube.com.invalid/watch?v=abcdefghijk"},{type:"podcast"},{instruction:"x".repeat(2501)}]) {
    assert.equal(editorInput("start",{...create,...delta}),false);
  }
  assert.ok(editorInput("start",{...create,type:"url",value:"https://example.org/article",photos:4}));
  assert.ok(editorInput("start",{...create,type:"podcast",value:"a".repeat(180000),photos:0}));
  assert.ok(editorInput("start",photo));
  assert.ok(editorInput("start",{...photo,key:"legacy:/12/elements/1/0",use_current:false}));
  assert.equal(editorInput("start",{...photo,current_url:"https://example.org"}),false);
  assert.equal(editorInput("start",{...photo,use_current:"1"}),false);
  assert.equal(editorInput("publish",{id:12,version:photo.version,request_id:randomUUID()}),false);
});
test("only published podcasts can appear on the separate featured list",()=>{
  const row={id:6,image:"",url:"https://friending.com/example",date:"2026-01-01",section:"podcasts",status:"publish",title:"Example"};
  const result={items:[row],pages:1,home:[6],news:[1,2,3,6]};
  assert.ok(editorResult("features",result));
  assert.equal(editorResult("list",result),false);
  assert.equal(editorResult("features",{...result,items:[{...row,status:"draft"}]}),false);
  assert.equal(editorResult("features",{...result,home:[6,6]}),false);
  assert.equal(editorResult("features",{...result,news:[1,2,3,4,5]}),false);
  assert.equal(editorResult("features",{...result,items:[{...row,url:"javascript:alert(1)"}]}),false);
  assert.equal(editorResult("features",{...result,items:[{...row,source:"private"}]}),false);
  assert.equal(editorResult("features",{...result,items:[row,row]}),false);
  assert.ok(editorInput("feature",{id:6,request_id:randomUUID(),checked:false,previous:result.news,placement:"news"}));
});
test("editor requests require the dedicated same-origin header and never project login state into an article",()=>{
  const headers=new Headers({host:editorHost,origin:"https://"+editorHost,"sec-fetch-site":"same-origin"});
  assert.equal(isTrustedAdminRequest(headers),false);
  headers.set("x-friending-admin-request","1");
  assert.ok(isTrustedAdminRequest(headers));
  headers.set("origin","https://friending.com");
  assert.equal(isTrustedAdminRequest(headers),false);
  assert.equal(editorResult("me",{email:grant.email,session:"unexpected"}),false);
  assert.equal(editorResult("read",{id:1,title:"missing fields"}),false);
  assert.equal(editorInput("request",{email:grant.email,lang:"hu"}),true);
  assert.equal(editorInput("verify",{email:grant.email,code:"invalid"}),false);
});
test("a reload preserves the exact mutation identity until its result is known",()=>{
  const store=new Map<string,string>();
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{
    setItem:(key:string,value:string)=>store.set(key,value),getItem:(key:string)=>store.get(key),removeItem:(key:string)=>store.delete(key)
  }});
  try {
    const task={command:"start" as const,input:photo};
    remember(grant.email,task);
    assert.deepEqual(recall(grant.email),task);
    assert.equal(recall("other@example.invalid"),null);
    remember(grant.email,null);
    assert.equal(recall(grant.email),null);
  } finally {Reflect.deleteProperty(globalThis,"sessionStorage");}
});

test("YouTube links have one video ID and no embedded credentials",()=>{
  for (const value of ["https://youtu.be/ABC_123-xYz?si=share","https://m.youtube.com/watch?t=3&v=ABC_123-xYz",
    "https://youtube.com/shorts/ABC_123-xYz","https://youtube.com/embed/ABC_123-xYz","https://youtube.com/live/ABC_123-xYz"]) {
    assert.ok(youtubeSource(value));
    assert.ok(editorInput("start",{...create,value}));
    assert.ok(editorInput("start",{...create,value,type:"url",destination:"attendeematch"}));
  }
  for (const value of ["https://youtube.com/watch?v=ABC_123-xYz&v=abcdefghijk", "https://youtu.be/ABC_123-xYz/more",
    "https://youtube.com/channel/ABC_123-xYz", "https://user@youtu.be/ABC_123-xYz","https://youtu.be/short"]) {
    assert.equal(youtubeSource(value),false);
    assert.equal(editorInput("start",{...create,value,type:"url"}),false);
  }
  assert.ok(editorInput("start",{...create,type:"url",value:"https://story.example.org/post"}));
});

test("video progress is optional, destination scoped, and never carries transcript data",()=>{
  for (const fields of [{},{destination:"attendeematch"}]) {
    const id=randomUUID();
    const poll={...fields,id,offers:true,videoProgress:true};
    const job={...fields,id,article:0,error:"",state:"working",image:"",goal:2,count:0,written:false,resolved:false};
    const video={mode:"audio",part:2,total:7};
    assert.ok(editorInput("job",poll));
    assert.equal(editorInput("job",{...poll,videoProgress:"true"}),false);
    assert.ok(editorReply("job",job,poll));
    assert.ok(editorReply("job",{...job,video},poll));
    assert.ok(editorReply("job",{...job,video:{mode:"checking",part:0,total:0}},poll));
    assert.equal(editorReply("job",{...job,video},{...fields,id,offers:true}),false);
    assert.equal(editorReply("job",{...job,video},{...poll,id:randomUUID()}),false);
    for (const bad of [{mode:"unknown"},{part:8},{part:0},{total:73},{text:"private"},{value:"https://example.org"}]) {
      assert.equal(editorReply("job",{...job,video:{...video,...bad}},poll),false);
    }
    for (const bad of [{state:"accepted"},{article:4},{written:true},{resolved:true},{offer:{}},{count:1}]) {
      assert.equal(editorReply("job",{...job,video,...bad},poll),false);
    }
  }
});
