"use client";

import { useTranslations } from "next-intl";
import type { LaunchDelivery } from "@/lib/waitlist";

export default function WaitlistDelivery({ counts, completed = false }: { counts: LaunchDelivery; completed?: boolean }) {
  const t = useTranslations("waitlist");
  return <section className="wl-delivery">
    <strong>{t(completed ? "launchTold" : "launchReachable", { n: counts.reachable })}</strong>
    <ul><li>{t("launchByPush", { n: counts.push })}</li><li>{t("launchByEmail", { n: counts.email })}</li>
      {(["none", "moderated", "deleted", "early_notice", "moved", "left"] as const).map(reason =>
        counts[reason] > 0 && <li key={reason}>{t("launchSkip." + reason, { n: counts[reason] })}</li>)}</ul>
  </section>;
}
