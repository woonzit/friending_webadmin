import { redirect } from "next/navigation";
import WaitlistConsole from "@/components/WaitlistConsole";
import AdminMembershipUnavailable from "@/components/AdminMembershipUnavailable";
import { adminMe, AdminMembershipUnconfirmedError } from "@/lib/session";

export default async function WaitlistPage() {
  let membership;
  try { membership = await adminMe(); } catch (error) {
    if (error instanceof AdminMembershipUnconfirmedError) return <AdminMembershipUnavailable checkId={crypto.randomUUID()} />;
    throw error;
  }
  if (!membership) redirect("/login");
  return <WaitlistConsole operator={membership.email} />;
}
