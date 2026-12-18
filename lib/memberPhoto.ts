/**
 * A member photo as the console reads it: one rendition of one `images` row through the Webadmin's
 * own `/api/admin/member-photo` route (Core's `member_photo_file`). The public image host answers
 * only accepted public profile photos, so a pending or moderated photo is never rendered from its
 * public URL. The route validates with these rules and the pages build their references with them.
 */
export const MEMBER_PHOTO_VARIANTS = ["thumbnail", "original"] as const;
export type MemberPhotoVariant = (typeof MEMBER_PHOTO_VARIANTS)[number];

export function isMemberPhotoVariant(value: unknown): value is MemberPhotoVariant {
  return typeof value === "string" && (MEMBER_PHOTO_VARIANTS as readonly string[]).includes(value);
}

export function isMemberPhotoId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{24}$/i.test(value);
}

export function memberPhotoUrl(imageId: string, variant: MemberPhotoVariant): string {
  if (!isMemberPhotoId(imageId) || !isMemberPhotoVariant(variant)) return "";
  return `/api/admin/member-photo?image_id=${imageId}&variant=${variant}`;
}
