import sharp from "sharp";
import {allowedPhotoSize,photoPayload} from "@/lib/editorPhoto";

// Reject mislabeled, oversized or animated files before the private bridge.
// The newsroom independently decodes and strips metadata before use.
export async function checkEditorPhoto(data:unknown) {
  const payload=photoPayload(data);
  if (!payload) return false;
  const bytes=Buffer.from(payload.encoded,"base64");
  if (bytes.toString("base64")!==payload.encoded) return false;
  try {
    const meta=await sharp(bytes,{failOn:"warning",limitInputPixels:4096*4096}).metadata();
    return "image/"+meta.format===payload.mime && (meta.pages??1)===1 && allowedPhotoSize(meta.width,meta.height);
  } catch {
    return false;
  }
}
