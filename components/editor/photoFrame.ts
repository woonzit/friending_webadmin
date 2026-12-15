import {cropGeometry,INITIAL_CROP,type CropTransform} from "@/lib/imageEditorGeometry";

type Size={width:number;height:number};
export const aspects=["original","wide","standard","square","free"] as const;
export type Framing=CropTransform & {aspect:typeof aspects[number];ratio:number};
export const original:Framing={...INITIAL_CROP,aspect:"original",ratio:1};
export const maxPhotoEdge=2560;

// The frame uses oriented source pixels. Both the interactive preview and
// export map this same rectangle onto their own differently sized canvases.
export function cropFrame(source:Size,settings:Framing) {
  const turn=settings.rotation%180!==0;
  const w=turn?source.height:source.width, h=turn?source.width:source.height;
  const ratio={original:w/h,wide:16/9,standard:4/3,square:1,free:settings.ratio}[settings.aspect];
  return {width:Math.min(w,h*ratio),height:Math.min(h,w/ratio)};
}

export function exportSize(source:Size,settings:Framing,edge=maxPhotoEdge) {
  const frame=cropFrame(source,settings);
  const longest=Math.max(frame.width,frame.height), shortest=Math.min(frame.width,frame.height);
  const scale=Math.min(1/settings.zoom,maxPhotoEdge/longest,Math.max(64/shortest,edge/longest));
  return {width:Math.floor(frame.width*scale+1e-7),height:Math.floor(frame.height*scale+1e-7)};
}

export function drawCrop(ctx:CanvasRenderingContext2D,image:ImageBitmap,settings:Framing) {
  const frame=cropFrame(image,settings);
  const {scale,offsetX,offsetY}=cropGeometry(image,frame,settings);
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  ctx.save();
  ctx.imageSmoothingQuality="high";
  ctx.scale(ctx.canvas.width/frame.width,ctx.canvas.height/frame.height);
  ctx.translate(frame.width/2+offsetX,frame.height/2+offsetY);
  ctx.rotate(settings.rotation*Math.PI/180);
  ctx.drawImage(image,-image.width*scale/2,-image.height*scale/2,image.width*scale,image.height*scale);
  ctx.restore();
}
