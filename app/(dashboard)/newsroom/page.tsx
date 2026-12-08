import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import AdminMembershipUnavailable from "@/components/AdminMembershipUnavailable";
import NewsroomFrame from "@/components/NewsroomFrame";
import { adminMe, AdminMembershipUnconfirmedError } from "@/lib/session";

export default async function NewsroomPage({searchParams}: {searchParams: Promise<{site?: string | string[]}>}) {
  let me;
  try { me = await adminMe(); } catch (error) {
    if (error instanceof AdminMembershipUnconfirmedError) return <AdminMembershipUnavailable checkId={crypto.randomUUID()} />;
    throw error;
  }
  if (!me?.newsroomReady) notFound();
  const t = await getTranslations("nav");
  const publication = (await searchParams).site === "attendeematch" ? "attendeematch" : "friending";
  return <NewsroomFrame publication={publication} locale={await getLocale()} title={t("newsroom")} />;
}

