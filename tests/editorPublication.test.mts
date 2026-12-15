import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import sharp from "sharp";
import * as modules from "node:module";
import React, {createElement} from "react";
import {act,create, type ReactTestInstance} from "react-test-renderer";
import {NextIntlClientProvider} from "next-intl";
import {clientMessagePaths,pickClientMessages} from "../lib/clientMessageScopes.ts";
import {destinations, type Article} from "../lib/editorWire.ts";

// Next normally supplies the static image modules used by the help dialog.
Object.assign(globalThis, {React});
function images(url: string, context: unknown, next: (url: string, context: unknown) => unknown) {
  return url.endsWith(".jpg") ? {format:"module",shortCircuit:true,source:"export default {}"} : next(url,context);
}
const loader = modules as unknown as {registerHooks?: (hooks: {load: typeof images})=>void};
if (loader.registerHooks) loader.registerHooks({load:images});
else modules.register("data:text/javascript,"+encodeURIComponent("export const load="+images.toString()),import.meta.url);
const {default:Preview}=await import("../components/editor/Preview.tsx");
const {DestinationPicker}=await import("../components/editor/Destination.tsx");

function text(node:ReactTestInstance):string {
  return node.children.map(child=>typeof child==="string"?child:text(child)).join("");
}
const article:Article={id:1,title:"Updated title",status:"publish",url:"https://friending.com/story/",
  version:"a".repeat(64),dirty:false,stale:false,intro:"",byline:"",image:"",alt:"",credit:"",parts:[],social:null,canShare:true};
const noop=()=>{};

for (const locale of ["en","hu"]) {
  const catalogue=JSON.parse(readFileSync(new URL("../messages/"+locale+".json",import.meta.url),"utf8"));
  const t=catalogue.editor;
  const messages=pickClientMessages(catalogue,clientMessagePaths("editor"));
  const render=(child:React.ReactElement)=>create(createElement(NextIntlClientProvider,{locale,messages,timeZone:"UTC"},child));

  test(locale+" Friending Newsroom shows only the two approved websites",()=>{
    assert.deepEqual(destinations,["friending","attendeematch"]);
    assert.doesNotMatch(JSON.stringify(messages),/budapest/i);
    assert.deepEqual(messages.editor,t,"the full editor catalogue belongs to just the two websites");
    for (const creating of [true,false]) {
      const tree=render(createElement(DestinationPicker,{value:"friending",disabled:false,change:noop,creating}));
      try {
        assert.deepEqual(tree.root.findByProps({role:"group"}).findAllByType("button").map(text),
          ["friending.com","attendeematch.com"]);
      } finally {tree.unmount();}
    }
  });

  test(locale+" saved edits prompt for explicit publication and either Continue button only advances",()=>{
    for (const destination of destinations) for (const dirty of [true,false]) for (const busy of [false,true]) {
      let advanced=0;
      const tree=render(createElement(Preview,{destination,doc:{...article,dirty},busy,step:"article",choice:null,
        editing:"",edit:noop,save:noop,start:noop,choose:noop,withdraw:noop,
        next:()=>{advanced++;},publish:()=>assert.fail("Continue must never publish")}));
      try {
        const buttons=tree.root.findAllByType("button").filter(b=>text(b)===t.next);
        assert.equal(buttons.length,2);
        const banners=tree.root.findAllByProps({className:"ed-unpublished"});
        assert.equal(banners.length,dirty?1:0);
        if (dirty) {
          const message=text(banners[0].findByProps({role:"status"}));
          assert.ok(message.includes(t.private) && message.includes(t.next));
          assert.equal(banners[0].findByType("button"),buttons[0]);
        }
        assert.equal(tree.root.findByProps({className:"ed-bottom"}).findByProps({className:"ed-action"}),buttons[1]);
        for (const button of buttons) {
          assert.equal(button.props.disabled,busy);
          if (!busy) button.props.onClick();
        }
        assert.equal(advanced,busy?0:2);
      } finally {tree.unmount();}
    }
  });
}

test("previews omit automatic disclosures while preserving real captions, credits and topical text",()=>{
  const messages=JSON.parse(readFileSync(new URL("../messages/en.json",import.meta.url),"utf8"));
  for (const destination of destinations) {
    const doc:Article={...article,byline:"Jane Doe",credit:"AI-generated illustration",alt:"A kép mesterséges intelligenciával készült.",
      image:"https://friending.com/wp-content/uploads/cover.jpg",
      parts:[
        {key:"block:0",kind:"paragraph",text:"A new study examines AI-generated images in the news."},
        {key:"block:1",kind:"image",text:"Friends at the park · AI-generated image",credit:"Photo by Anna",
          alt:"A park",url:"https://friending.com/wp-content/uploads/story.jpg"},
        {key:"block:2",kind:"paragraph",text:"This article was written by artificial intelligence."},
        {key:"block:3",kind:"image",text:"A second scene",credit:"MI-generált illusztráció",
          alt:"Két barát",url:"https://friending.com/wp-content/uploads/other.jpg"},
      ]};
    const tree=create(createElement(NextIntlClientProvider,{locale:"en",messages:{editor:messages.editor},timeZone:"UTC"},
      createElement(Preview,{destination,doc,busy:false,step:"article",choice:null,editing:"",edit:noop,save:noop,
        start:noop,choose:noop,withdraw:noop,next:noop,publish:noop})));
    try {
      assert.deepEqual(tree.root.findAllByType("figcaption").map(text),["Friends at the park · Photo by Anna","A second scene"]);
      assert.deepEqual(tree.root.findAllByType("img").map(n=>n.props.alt),["","A park","Két barát"]);
      assert.match(text(tree.root),/Jane Doe/);
      assert.match(text(tree.root),/A new study examines AI-generated images in the news/);
      assert.doesNotMatch(text(tree.root),/written by artificial intelligence/);
      assert.equal(doc.parts[1].text,"Friends at the park · AI-generated image");
    } finally {tree.unmount();}
  }
});

test("old media credits retain names and descriptions on either side of an automated label",async()=>{
  const {publicationText}=await import("../components/editor/publicationText.ts");
  assert.equal(publicationText("AI-generated illustration · Jane Doe",true),"Jane Doe");
  assert.equal(publicationText("Friends at dusk (image created with the help of AI)"),"Friends at dusk");
  assert.equal(publicationText("Photo: A.I. Smith",true),"Photo: A.I. Smith");
  assert.equal(publicationText("AI",true),"");
  assert.equal(publicationText("AI"),"AI");
  assert.equal(publicationText("Két barát — Mesterséges intelligencia által készített kép"),"Két barát");
  assert.equal(publicationText("A kép mesterséges intelligencia segítségével készült."),"");
  assert.equal(publicationText("Why AI-generated artwork divides artists"),"Why AI-generated artwork divides artists");
});

test("every image pencil offers one explicit upload choice, never sends on selection, and keeps direct replacement free of instructions",async()=>{
  const {editor}=JSON.parse(readFileSync(new URL("../messages/hu.json",import.meta.url),"utf8"));
  const bytes=await sharp({create:{width:200,height:100,channels:3,background:"#6633aa"}}).jpeg().toBuffer();
  const file=new File([new Uint8Array(bytes)],"test.jpg",{type:"image/jpeg"});
  const data="data:image/jpeg;base64,"+Buffer.from(await file.arrayBuffer()).toString("base64");
  const originals=["createImageBitmap","FileReader","window"].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)] as const);
  Object.assign(globalThis,{
    window:new EventTarget(),
    createImageBitmap:async()=>({width:200,height:100,close:noop}),
    FileReader:class {result=data;onload=noop;readAsDataURL(blob:Blob){assert.equal(blob,file);this.onload();}},
  });
  const doc:Article={...article,image:"https://friending.com/wp-content/uploads/cover.jpg",
    parts:[{key:"block:1",kind:"image",text:"",url:"https://friending.com/wp-content/uploads/inline.jpg"}],
    social:{image:"https://friending.com/wp-content/uploads/social.jpg",text:"Post",tags:[],description:""}};
  try {
    for (const destination of destinations) for (const editing of ["cover","block:1","social.image"]) {
      const starts:unknown[]=[];
      const tree=create(createElement(NextIntlClientProvider,{locale:"hu",messages:{editor},timeZone:"UTC"},
        createElement(Preview,{destination,doc,busy:false,step:editing==="social.image"?"social":"article",choice:true,editing,
          edit:noop,save:noop,start:input=>starts.push(input),choose:noop,withdraw:noop,next:noop,publish:noop})));
      try {
        const checkboxes=()=>tree.root.findAllByProps({type:"checkbox"});
        const submit=()=>tree.root.findByProps({type:"submit"});
        const form=()=>tree.root.findByType("form");
        const pick=tree.root.findByProps({type:"file"});
        await act(async()=>{
          pick.props.onChange({target:{files:[file],value:"test.jpg"}});
          await new Promise(resolve=>setImmediate(resolve));
        });
        assert.equal(starts.length,0);
        const dialog=tree.root.findByType("dialog");
        await act(async()=>{
          dialog.findAllByType("button").find(b=>text(b)===editor.crop.apply)!.props.onClick();
          await new Promise(resolve=>setImmediate(resolve));
        });
        assert.ok(tree.root.findByProps({src:data}));
        assert.deepEqual(checkboxes().map(n=>n.props.checked),[false,false]);
        assert.equal(submit().props.disabled,true);
        assert.equal(starts.length,0);
        act(()=>checkboxes()[0].props.onChange({target:{checked:true}}));
        assert.deepEqual(checkboxes().map(n=>n.props.checked),[true,false]);
        assert.equal(submit().props.disabled,true);
        act(()=>tree.root.findByType("textarea").props.onChange({target:{value:"A greener park"}}));
        assert.equal(submit().props.disabled,false);
        form().props.onSubmit({preventDefault:noop});
        assert.deepEqual(starts,[{action:"image",key:editing,use_current:false,instruction:"A greener park",upload:{mode:"reference",data}}]);
        act(()=>checkboxes()[1].props.onChange({target:{checked:true}}));
        assert.deepEqual(checkboxes().map(n=>n.props.checked),[false,true]);
        assert.equal(tree.root.findAllByType("textarea").length,0);
        assert.equal(submit().props.disabled,false);
        form().props.onSubmit({preventDefault:noop});
        assert.deepEqual(starts[1],{action:"image",key:editing,use_current:false,instruction:"",upload:{mode:"direct",data}});
        act(()=>tree.root.findAllByType("button").find(n=>text(n)===editor.photoUpload.remove)!.props.onClick());
        assert.equal(tree.root.findAllByProps({src:data}).length,0);
        assert.deepEqual(checkboxes().map(n=>n.props.checked),[true]);
      } finally {act(()=>tree.unmount());}
    }
  } finally {
    for (const [name,descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis,name,descriptor);
      else Reflect.deleteProperty(globalThis,name);
    }
  }
});
