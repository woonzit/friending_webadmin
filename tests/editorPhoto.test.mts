import {strict as assert} from "node:assert";
import {randomUUID} from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import {editorReply,editorInput,destinationFields,destinations} from "../lib/editorWire.ts";
import {checkEditorPhoto} from "../lib/editorPhotoCheck.ts";
import {photoWireLimit,photoInputLimit} from "../lib/editorPhoto.ts";
import {recall,remember} from "../components/editor/client.ts";
import {openPhoto} from "../components/editor/preparePhoto.ts";
import {original,cropFrame,drawCrop,exportSize} from "../components/editor/photoFrame.ts";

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
  await assert.rejects(openPhoto(new File([new Uint8Array(photoInputLimit+1)],"large.png",{type:"image/png"})),/large/);
  await assert.rejects(openPhoto(new File(["<svg/>"],"fake.png",{type:"image/png"})),/invalid/);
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

test("the browser accepts large camera originals but never widens the server upload boundary",async()=>{
  assert.equal(photoInputLimit,20*1024*1024);
  assert.equal(photoWireLimit,500*1024);
  const old=Object.getOwnPropertyDescriptor(globalThis,"createImageBitmap");
  let decodes=0;
  Object.assign(globalThis,{createImageBitmap:async()=>{decodes++;return {width:6000,height:4000,close(){}};}});
  try {
    for (const format of ["png","jpeg","webp"] as const) {
      const file=Buffer.from((await photo(format,512,512)).split(",")[1],"base64");
      const source=await openPhoto(new File([new Uint8Array(file)],"test",{type:"image/"+format}));
      assert.equal(source.image.width,6000);
      assert.equal(source.image.height,4000);
    }
    const header=Buffer.from((await photo("png")).split(",")[1],"base64");
    header.writeUInt32BE(8064,16);
    header.writeUInt32BE(6048,20);
    const file=new File([new Uint8Array(header),new Uint8Array(16*1024*1024-header.length)],"camera.png",{type:"image/png"});
    assert.equal((await openPhoto(file)).file.size,16*1024*1024);
    header.writeUInt32BE(12000,16);
    await assert.rejects(openPhoto(new File([new Uint8Array(header)],"large.png",{type:"image/png"})),/dimensions/);
    assert.equal(decodes,4);
  } finally {
    if (old) Object.defineProperty(globalThis,"createImageBitmap",old);
    else Reflect.deleteProperty(globalThis,"createImageBitmap");
  }
});

test("photo framing preserves the full oriented original, never upscales and follows the selected ratio",()=>{
  const source={width:8064,height:6048};
  assert.deepEqual(exportSize(source,original),{width:2560,height:1920});
  assert.deepEqual(exportSize(source,{...original,rotation:90}),{width:1920,height:2560});
  assert.deepEqual(exportSize(source,{...original,aspect:"wide"}),{width:2560,height:1440});
  assert.deepEqual(exportSize(source,{...original,aspect:"free",ratio:.5}),{width:1280,height:2560});
  assert.deepEqual(exportSize({width:640,height:480},original),{width:640,height:480});
  assert.deepEqual(exportSize({width:640,height:480},{...original,zoom:2}),{width:320,height:240});
  assert.deepEqual(cropFrame(source,{...original,aspect:"square"}),{width:6048,height:6048});
});

test("preview and export share the same rotated and panned source rectangle",()=>{
  const image={width:1200,height:800} as ImageBitmap;
  const frame={...original,rotation:90,aspect:"square" as const,positionX:1,positionY:-1,zoom:2};
  for (const edge of [400,1100]) {
    const trace:number[][]=[];
    const log=(...args:number[])=>trace.push(args);
    const context={canvas:{width:edge,height:edge},save(){},restore(){},clearRect(){},
      rotate:log,translate:log,scale:log,drawImage:(_:unknown,...args:number[])=>log(...args)};
    drawCrop(context as unknown as CanvasRenderingContext2D,image,frame);
    assert.deepEqual(trace,[[edge/800,edge/800],[800,-400],[Math.PI/2],[-1200,-800,2400,1600]]);
  }
});
