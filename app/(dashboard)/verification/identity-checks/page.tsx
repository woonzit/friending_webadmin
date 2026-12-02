import { notFound } from "next/navigation";
import DiditAttemptsConsole from "@/components/DiditAttemptsConsole";
import AdminMembershipUnavailable from "@/components/AdminMembershipUnavailable";
import { adminMe, AdminMembershipUnconfirmedError } from "@/lib/session";

export default async function DiditAttemptsPage() {
  let me;
  try { me = await adminMe(); } catch (error) {
    if (error instanceof AdminMembershipUnconfirmedError) return <AdminMembershipUnavailable checkId={crypto.randomUUID()} />;
    throw error;
  }
  if (!me?.diditAttemptsReady) notFound();
  return <DiditAttemptsConsole />;
}
