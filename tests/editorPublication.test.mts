import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as modules from "node:module";
import React, {createElement} from "react";
import {create, type ReactTestInstance} from "react-test-renderer";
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
