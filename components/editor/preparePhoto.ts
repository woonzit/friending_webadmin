import {allowedPhotoSize,photoFormat,photoInputLimit,photoTypes,photoWireLimit} from "@/lib/editorPhoto";
import {drawCrop,exportSize,maxPhotoEdge,type Framing} from "./photoFrame";

export type LocalPhoto = {data:string; optimized:boolean; width:number; height:number};
export type PhotoSource = {file:Blob; image:ImageBitmap};
export class PhotoError extends Error {
  constructor(public reason:"invalid"|"large"|"dimensions"|"compress") {super(reason);}
}

function dataUrl(blob:Blob):Promise<string> {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>typeof reader.result==="string" ? resolve(reader.result) : reject(new PhotoError("invalid"));
    reader.onerror=()=>reject(new PhotoError("invalid"));
    reader.readAsDataURL(blob);
  });
}

function encode(canvas:HTMLCanvasElement,type:string,quality:number) {
  return new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,type,quality));
}

// Reject oversized pixel counts from the header before allocating a bitmap.
// The independent decoder and the server still validate actual image contents.
function dimensions(bytes:DataView,type:string) {
  if (type==="image/png") return [bytes.getUint32(16),bytes.getUint32(20)];
  if (type==="image/webp") {
    const tag=bytes.getUint32(12);
    if (tag===0x56503858) return [24,27].map(i=>1+(bytes.getUint32(i-1,true)>>>8)); // VP8X
    if (tag===0x5650384c) return [0,14].map(i=>1+((bytes.getUint32(21,true)>>>i)&0x3fff)); // VP8L
    if (tag===0x56503820) return [26,28].map(i=>bytes.getUint16(i,true)&0x3fff); // VP8
  }
  if (type==="image/jpeg") {
    let i=2;
    while (i+9<=bytes.byteLength && bytes.getUint8(i)===0xff) {
      while (i<bytes.byteLength && bytes.getUint8(i)===0xff) i++;
      if (i+8>bytes.byteLength) break;
      const marker=bytes.getUint8(i++);
      if (marker===0xda || marker===0xd9) break;
      const length=bytes.getUint16(i);
      if (length<2 || i+length>bytes.byteLength) break;
      if (marker>=0xc0 && marker<=0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
        return [bytes.getUint16(i+5),bytes.getUint16(i+3)];
      }
      i+=length;
    }
  }
  throw new PhotoError("invalid");
}

function safeInput(width:number,height:number) {
  return Math.min(width,height)>=64 && Math.max(width,height)<=16384 && width*height<=64_000_000;
}

export async function openPhoto(file:File):Promise<PhotoSource> {
  if (file.size>photoInputLimit) throw new PhotoError("large");
  if (file.size<32) throw new PhotoError("invalid");
  const buffer=await file.arrayBuffer();
  const type=photoFormat(String.fromCharCode(...new Uint8Array(buffer,0,12)));
  if (!type || (file.type && type!==file.type)) throw new PhotoError("invalid");
  const [width,height]=dimensions(new DataView(buffer),type);
  if (!safeInput(width,height)) throw new PhotoError("dimensions");
  const source=file.type ? file : file.slice(0,file.size,type);
  const image=await createImageBitmap(source,{imageOrientation:"from-image"});
  if (!safeInput(image.width,image.height)) {
    image.close();
    throw new PhotoError("dimensions");
  }
  return {file:source,image};
}

// Only an explicit confirmation renders an upload. Always resample the
// original pixels, never the preview or an earlier compressed export.
export async function preparePhoto({file,image}:PhotoSource,settings:Framing):Promise<LocalPhoto> {
  const size=exportSize(image,settings);
  if (!allowedPhotoSize(size.width,size.height)) throw new PhotoError("dimensions");
  if (file.size<=photoWireLimit && settings.rotation===0 && settings.zoom===1 && settings.aspect==="original"
      && Math.max(image.width,image.height)<=maxPhotoEdge) {
    return {data:await dataUrl(file),width:image.width,height:image.height,optimized:false};
  }
  const canvas=document.createElement("canvas");
  const context=canvas.getContext("2d");
  if (!context) throw new PhotoError("compress");
  let output=file.type==="image/jpeg" ? file.type : "image/webp";
  try {
    for (const [edge,quality] of [[maxPhotoEdge,.91],[2048,.86],[1600,.82],[1280,.77],[1024,.73],[800,.7],[640,.65],[512,.65],[384,.65],[336,.65]]) {
      const target=exportSize(image,settings,edge);
      canvas.width=target.width;
      canvas.height=target.height;
      drawCrop(context,image,settings);
      // WebKit can return PNG when asked for WebP. Preserve transparent
      // pixels and use JPEG for fully opaque photos to avoid excess resizing.
      let blob=await encode(canvas,output,quality);
      if (output==="image/webp" && blob?.type==="image/png" && blob.size>photoWireLimit) {
        const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
        output="image/jpeg";
        for (let i=3;i<pixels.length;i+=4) if (pixels[i]!==255) {output="image/png";break;}
        if (output==="image/jpeg") blob=await encode(canvas,output,quality);
      }
      if (blob?.size && blob.size<=photoWireLimit && photoTypes.some(t=>t===blob.type)) {
        return {data:await dataUrl(blob),width:canvas.width,height:canvas.height,optimized:true};
      }
    }
    throw new PhotoError("compress");
  } finally {canvas.width=0;canvas.height=0;}
}
