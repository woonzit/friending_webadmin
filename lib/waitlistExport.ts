import type { Area } from "./waitlist";
import { friendingGoCsvCell } from "./friendinggoExport";

export function waitlistCsv(areas: readonly Area[]): string {
  const rows = [["Area", "Country", "Sign-ups", "Last 7 days", "Goal", "Push", "SMS", "Email", "Nearest research area", "Miles", "Status"],
    ...areas.map(r => [r.label, r.country_code ?? r.country, r.signups, r.last_7_days, r.goal, r.reach.push,
      r.reach.sms, r.reach.email, r.nearest?.label ?? "", r.nearest?.miles ?? "", r.status])];
  return "\uFEFF" + rows.map(row => row.map(cell => friendingGoCsvCell(String(cell))).join(",")).join("\r\n") + "\r\n";
}
