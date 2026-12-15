import {strict as assert} from "node:assert";
import {randomUUID} from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import {editorReply,editorInput,destinationFields,destinations} from "../lib/editorWire.ts";
import {checkEditorPhoto} from "../lib/editorPhotoCheck.ts";
import {photoWireLimit,photoInputLimit} from "../lib/editorPhoto.ts";
import {recall,remember} from "../components/editor/client.ts";
import {preparePhoto} from "../components/editor/preparePhoto.ts";

async function photo(format:"png"|"webp"|"jpeg",width=100,height=100) {
  const bytes=await sharp({create:{width,height,channels:4,background:"#8ff7c580"}}).toFormat(format).toBuffer();
  return "data:image/"+format+";base64,"+bytes.toString("base64");
}

const image={request_id:randomUUID(),action:"image",id:12,key:"cover",instruction:"",use_current:false,version:"e".repeat(64)};

test("direct and reference photos stay bound to the selected publication, slot, revision and original request",async()=>{
  for (const format of ["png","jpeg","webp"] as const) {
    const data=await photo(format);
    assert.ok(await checkEditorPhoto(data));
    for (const site of destinations) for (const key of ["cover","block:3","legacy:/12/elements/1/0","social.image"]) {
      const target=destinationFields(site);
      const direct={...image,...target,key,upload:{mode:"direct",data}};
      assert.ok(editorInput("start",direct));
      assert.ok(editorInput("start",{...direct,upload:{mode:"reference",data},instruction:"Preserve the layout."}));
      assert.ok(editorReply("start",{...target,id:image.request_id},direct));
      assert.equal(editorReply("start",{...target,id:randomUUID()},direct),false);
    }
  }
});

test("photo requests reject mixed modes, tampered files, non-picture slots and unsafe envelopes",async()=>{
  const data=await photo("png");
  const upload={mode:"direct",data};
  for (const delta of [{key:"social"},{key:"social.text"},{key:"intro"},{key:"title"},{use_current:true},{instruction:"prompt"},
    {upload:{mode:"reference",data},instruction:" "},{upload:{...upload,provider:"other"}},{upload:{...upload,mode:"unknown"}},
    {upload:{...upload,data:data.replace("png","jpeg")}},{upload:{...upload,data:data+"!"}},{upload:{...upload,data:"https://example.org/a.jpg"}},
    {upload:{...upload,data:"data:image/png;base64,"+"A".repeat(4*Math.ceil(photoWireLimit/3)+4)}},
    {action:"retry"},{action:"linkedin"},{provider:"other"},{image_provider:"other"},{actor:"other"},{destination:"unknown"}]) {
    assert.equal(editorInput("start",{...image,upload,...delta}),false);
  }
  assert.equal(await checkEditorPhoto(data.replace("png","webp")),false);
  assert.equal(await checkEditorPhoto("data:image/png;base64,"+Buffer.from("\x89PNG\r\n\x1a\n"+"X".repeat(64),"latin1").toString("base64")),false);
  assert.equal(await checkEditorPhoto(await photo("jpeg",63,80)),false);
  assert.equal(await checkEditorPhoto(await photo("webp",80,4097)),false);
  await assert.rejects(preparePhoto(new File([new Uint8Array(photoInputLimit+1)],"large.png",{type:"image/png"})),/large/);
  await assert.rejects(preparePhoto(new File(["<svg/>"],"fake.png",{type:"image/png"})),/invalid/);
});

test("an interrupted upload persists a read-only poll without bytes or instructions",async()=>{
  const store=new Map<string,string>();
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{
    setItem:(name:string,value:string)=>store.set(name,value),getItem:(name:string)=>store.get(name),removeItem:(name:string)=>store.delete(name),
  }});
  try {
    const email="author@example.invalid",data=await photo("jpeg");
    for (const site of destinations) {
      const target=destinationFields(site);
      const input={...image,...target,upload:{mode:"reference",data},instruction:"Keep the private garden."};
      remember(email,{command:"start",input});
      const saved=recall(email);
      assert.deepEqual(saved,{command:"job",input:{...target,id:image.request_id},key:image.key,version:image.version,article:image.id});
      assert.ok(!JSON.stringify([...store.values()]).includes(data));
      assert.ok(!JSON.stringify([...store.values()]).includes(input.instruction));
      assert.equal(recall("another@example.invalid"),null);
    }
  } finally {Reflect.deleteProperty(globalThis,"sessionStorage");}
});
