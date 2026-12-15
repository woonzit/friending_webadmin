import {allowedPhotoSize,photoFormat,photoInputLimit,photoTypes,photoWireLimit} from "@/lib/editorPhoto";

export type LocalPhoto = {data:string; optimized:boolean; width:number; height:number};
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

// Decode locally to verify a real photo and show the exact upload preview.
// Images that already fit pass through untouched. The private server removes
// metadata and applies orientation before storing any publishable photo.
export async function preparePhoto(file:File):Promise<LocalPhoto> {
  if (file.size>photoInputLimit) throw new PhotoError("large");
  const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const type=photoFormat(String.fromCharCode(...header));
  if (!type || (file.type && type!==file.type)) throw new PhotoError("invalid");
  const source=file.type ? file : file.slice(0,file.size,type);
  const image=await createImageBitmap(source);
  try {
    if (!allowedPhotoSize(image.width,image.height)) throw new PhotoError("dimensions");
    if (source.size<=photoWireLimit) {
      return {data:await dataUrl(source),width:image.width,height:image.height,optimized:false};
    }
    const canvas=document.createElement("canvas");
    const context=canvas.getContext("2d");
    if (!context) throw new PhotoError("compress");
    const longest=Math.max(image.width,image.height);
    const floor=64/Math.min(image.width,image.height);
    let output=type==="image/jpeg" ? type : "image/webp";
    for (const [edge,quality] of [[2560,.91],[2048,.86],[1600,.82],[1280,.77],[1024,.73],[800,.7],[640,.65],[512,.65],[384,.65],[336,.65]]) {
      const ratio=Math.max(floor,Math.min(1,edge/longest));
      canvas.width=Math.round(image.width*ratio);
      canvas.height=Math.round(image.height*ratio);
      context.drawImage(image,0,0,canvas.width,canvas.height);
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
  } finally {image.close();}
}
