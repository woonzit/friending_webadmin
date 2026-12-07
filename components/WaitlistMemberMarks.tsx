import { useTranslations } from "next-intl";

/** The verification check and supporter medal shown together on the D-161 badge sheet. */
export default function WaitlistMemberMarks({ verified, supporter }: { verified: boolean; supporter: boolean }) {
  const t = useTranslations("waitlist");
  return <>
    {verified && <svg width="15" height="15" viewBox="0 0 16 16" role="img" aria-label={t("verified")}>
      <title>{t("verified")}</title>
      <circle cx="8" cy="8" r="7.5" fill="#007F91" />
      <path d="m4.6 8.2 2.3 2.3 4.5-4.9" stroke="#FFFFFF" strokeWidth="1.9" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>}
    {supporter && <svg width="17" height="19" viewBox="0 0 20 22" role="img" aria-label={t("supporter")}>
      <title>{t("supporter")}</title>
      <path d="M5.6 12.4 2.8 19.6l3.1-.7 1.5 2.7L10 14.6z" fill="#CC420C" />
      <path d="M14.4 12.4l2.8 7.2-3.1-.7-1.5 2.7L10 14.6z" fill="#CC420C" />
      <circle cx="10" cy="8" r="7.1" fill="#F5B301" stroke="#8A5A00" strokeWidth="1.4" />
      <path d="M10 3.8l1.03 2.78 2.96.12-2.33 1.84.81 2.86L10 9.75 7.53 11.4l.81-2.86L6.01 6.7l2.96-.12z" fill="#5C3A00" />
    </svg>}
  </>;
}
