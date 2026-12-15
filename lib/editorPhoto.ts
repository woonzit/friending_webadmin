// Keep the existing 900,000-byte editor bridge bound, including the JSON
// envelope and a full instruction. Larger files are optimized on this device.
export const photoInputLimit = 20 * 1024 * 1024;
export const photoWireLimit = 500 * 1024;
export const photoTypes = ["image/jpeg","image/png","image/webp"] as const;
export type PhotoMode = "reference" | "direct";
export type PhotoUpload = {mode:PhotoMode; data:string};

export function allowedPhotoSize(width:number,height:number) {
  return Math.min(width,height)>=64 && Math.max(width,height)<=4096;
}

export function photoFormat(header:string) {
  if (header.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (header.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (header.startsWith("RIFF") && header.slice(8,12)==="WEBP") return "image/webp";
  return null;
}

export function photoPayload(data:unknown) {
  if (typeof data!=="string" || data.length>4*Math.ceil(photoWireLimit/3)+24) return null;
  const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if (!match || match[2].length%4!==0) return null;
  const encoded=match[2];
  const bytes=encoded.length/4*3-(encoded.endsWith("==")?2:encoded.endsWith("=")?1:0);
  if (bytes<32 || bytes>photoWireLimit || photoFormat(atob(encoded.slice(0,16)))!==match[1]) return null;
  return {encoded,mime:match[1]};
}
