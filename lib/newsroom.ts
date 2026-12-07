import { ADMIN_REQUEST_HEADER, ADMIN_REQUEST_HEADER_VALUE } from "./requestGuard";

export const studioURL = "https://friending.com/wp-content/plugins/friending-newsroom/studio.php";
export const newsroomCommands = new Set(["list", "read", "save", "feature", "assist", "media", "job"]);

export function newsroomRequest(value: unknown): {command: string; input: Record<string, unknown>} | null {
  if (!value || typeof value !== "object") return null;
  const {command, input} = value as Record<string, unknown>;
  return typeof command === "string" && newsroomCommands.has(command)
    && input && typeof input === "object" && !Array.isArray(input)
    ? {command, input: input as Record<string, unknown>} : null;
}


/** The frame sends commands through the console's same-origin admin boundary. */
export function newsroomPost(command: NonNullable<ReturnType<typeof newsroomRequest>>, signal: AbortSignal): RequestInit {
  return {method:"POST", headers:{"Content-Type":"application/json", [ADMIN_REQUEST_HEADER]:ADMIN_REQUEST_HEADER_VALUE},
    body:JSON.stringify(command), signal, cache:"no-store"};
}
