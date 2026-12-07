export const studioURL = "https://friending.com/wp-content/plugins/friending-newsroom/studio.php";
export const newsroomCommands = new Set(["list", "read", "save", "feature", "assist", "media", "job"]);

export function newsroomRequest(value: unknown): {command: string; input: Record<string, unknown>} | null {
  if (!value || typeof value !== "object") return null;
  const {command, input} = value as Record<string, unknown>;
  return typeof command === "string" && newsroomCommands.has(command)
    && input && typeof input === "object" && !Array.isArray(input)
    ? {command, input: input as Record<string, unknown>} : null;
}

