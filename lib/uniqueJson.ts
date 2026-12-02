/** JSON.parse accepts duplicate object keys. Versioned boundaries must not. */
export function parseUniqueJson(raw: string): unknown {
  if (raw.length > 2_000_000) throw new Error("JSON too large");
  const parsed: unknown = JSON.parse(raw);
  let at = 0;
  const space = () => { while (/\s/.test(raw[at] ?? "") && at < raw.length) at++; };
  const string = (): string => {
    const start = at++;
    while (at < raw.length) {
      if (raw[at] === "\\") { at += 2; continue; }
      if (raw[at++] === '"') return JSON.parse(raw.slice(start, at)) as string;
    }
    throw new Error("Invalid JSON string");
  };
  const walk = (depth: number): void => {
    if (depth > 32) throw new Error("JSON too deep");
    space();
    if (raw[at] === "{") {
      at++; space(); const keys = new Set<string>();
      if (raw[at] === "}") { at++; return; }
      while (at < raw.length) {
        space(); const key = string();
        if (keys.has(key)) throw new Error("Duplicate JSON key");
        keys.add(key); space(); at++; walk(depth + 1); space();
        if (raw[at++] === "}") return;
      }
    } else if (raw[at] === "[") {
      at++; space();
      if (raw[at] === "]") { at++; return; }
      while (at < raw.length) { walk(depth + 1); space(); if (raw[at++] === "]") return; }
    } else if (raw[at] === '"') { string(); }
    else { while (at < raw.length && !/[\s,}\]]/.test(raw[at])) at++; }
  };
  walk(0); space();
  if (at !== raw.length) throw new Error("Invalid JSON boundary");
  return parsed;
}
