"use client";

import { useTranslations } from "next-intl";

export default function WaitlistPager({ page, more, onPage }: { page: number; more: boolean; onPage: (page: number) => void }) {
  const t = useTranslations("waitlist");
  return <div className="wl-pager">
    <button disabled={page === 1} onClick={() => onPage(page - 1)}>{t("prev")}</button>
    <span>{t("page", { page })}</span><button disabled={!more} onClick={() => onPage(page + 1)}>{t("next")}</button>
  </div>;
}
